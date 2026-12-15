import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import crypto from 'crypto'
import { getAnthropic } from '@/lib/anthropic/client'
import { runSignal } from '@/app/agents/signal'
import { runAdvisor } from '@/app/agents/advisor'
import { runAnalyst } from '@/app/agents/analyst'
import { runExplainer } from '@/app/agents/explainer'
import { runExecutor } from '@/app/agents/executor'
import { runDeveloper } from '@/app/agents/developer'
import { runValidator } from '@/app/agents/validator'
import { resolveOutputAgentTarget } from '@/lib/ideas/output-agent-target'
import { isClaimVerificationRequest } from '@/lib/agents/claim-verification'
import { runSynthesiser } from '@/app/agents/synthesiser'
import {
  SYNTHESISER_STRONG_EDGE_THRESHOLD,
  type CaptureType,
  type IdeaIntent,
  type IdeaPosture,
} from '@/lib/agents/contracts'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'
import type { OutputAgentRunOptions } from '@/lib/agents/tier3-force'

export interface OrchestratorInput {
  ideaId: string
  userId: string
  ideaIntent: IdeaIntent
  posture: IdeaPosture
  ideaCount: number
  strengthScore: number
  activeEdgeCount: number
  themes: string[]
  contradictionFlag: boolean
  ideaContent?: string
  // New fields from capture classification
  captureType?: CaptureType
  requiresExternal?: boolean
  requiresValidation?: boolean
  requiresExecution?: boolean
  requiresRecommendation?: boolean
  requiresAnalysis?: boolean
  requiresExplanation?: boolean
  isSignal?: boolean
  intentOverride?: string | null
  activePersona?: string
  /** Explorer session transcript appended to agent context when present. */
  sessionContext?: string
  sessionId?: string
}

type RoutingDecision =
  | 'agent3'
  | 'agent3b_develop'
  | 'agent3b_explore'
  | 'held'
  | 'agent4'
  | 'validator'
  | 'executor'
  | 'advisor'
  | 'analyst'
  | 'explainer'
  | 'signal'

const ORCHESTRATOR_CLUSTER_MIN_SIZE = 5
const ORCHESTRATOR_CLUSTER_MIN_AVG_STRENGTH = 0.5
const SYNTHESIS_COOLDOWN_MS = 24 * 60 * 60 * 1000
const EDGE_RESCORE_SIGNAL_DELTA = 0.15

function clusterHash(ideaIds: string[]): string {
  const sorted = [...ideaIds].sort()
  return crypto.createHash('sha256').update(sorted.join(',')).digest('hex').slice(0, 32)
}

function buildStrongClusters(
  ideaIds: string[],
  edges: Array<{
    source_idea_id: string
    target_idea_id: string
    strength_score: number | null
  }>
): Array<{ ideaIds: string[]; avgStrength: number }> {
  const strongEdges = edges.filter(
    (e) => (e.strength_score ?? 0) >= SYNTHESISER_STRONG_EDGE_THRESHOLD
  )
  const adjacency = new Map<string, Set<string>>()
  for (const id of ideaIds) adjacency.set(id, new Set())
  for (const edge of strongEdges) {
    adjacency.get(edge.source_idea_id)?.add(edge.target_idea_id)
    adjacency.get(edge.target_idea_id)?.add(edge.source_idea_id)
  }

  const visited = new Set<string>()
  const clusters: Array<{ ideaIds: string[]; avgStrength: number }> = []

  for (const id of ideaIds) {
    if (visited.has(id)) continue
    const component: string[] = []
    const queue = [id]
    visited.add(id)
    while (queue.length > 0) {
      const current = queue.shift()!
      component.push(current)
      for (const neighbor of adjacency.get(current) ?? []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor)
          queue.push(neighbor)
        }
      }
    }
    if (component.length < ORCHESTRATOR_CLUSTER_MIN_SIZE) continue
    const clusterEdges = strongEdges.filter(
      (e) =>
        component.includes(e.source_idea_id) && component.includes(e.target_idea_id)
    )
    const avgStrength =
      clusterEdges.length > 0
        ? clusterEdges.reduce((sum, e) => sum + (e.strength_score ?? 0), 0) /
          clusterEdges.length
        : 0
    if (avgStrength >= ORCHESTRATOR_CLUSTER_MIN_AVG_STRENGTH) {
      clusters.push({ ideaIds: component, avgStrength })
    }
  }

  return clusters
}

function agentRunOptions(input: OrchestratorInput): OutputAgentRunOptions {
  return {
    activePersona: input.activePersona,
    requiresExternal: input.requiresExternal,
    sessionContext: input.sessionContext,
  }
}

async function shouldTriggerSynthesis(
  supabase: SupabaseClient,
  userId: string,
  ideaId: string,
  strengthScore: number
): Promise<{ trigger: boolean; reason: string }> {
  const { data: ideas, error: ideasError } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('id')
      .eq('user_id', userId)
      .not('status', 'eq', 'raw')
  )
  if (ideasError || !ideas?.length) {
    return { trigger: false, reason: 'Synthesis skipped — no eligible ideas in graph' }
  }

  const ideaIds = ideas.map((i) => i.id)
  const [{ data: sourceEdges }, { data: targetEdges }] = await Promise.all([
    supabase
      .from('knowledge_graph_edges')
      .select('source_idea_id, target_idea_id, strength_score')
      .in('source_idea_id', ideaIds)
      .is('archived_at', null),
    supabase
      .from('knowledge_graph_edges')
      .select('source_idea_id, target_idea_id, strength_score')
      .in('target_idea_id', ideaIds)
      .is('archived_at', null),
  ])

  const edges = [...(sourceEdges ?? []), ...(targetEdges ?? [])]
  const clusters = buildStrongClusters(ideaIds, edges)
  const clusterForIdea = clusters.find((c) => c.ideaIds.includes(ideaId))
  if (!clusterForIdea) {
    return {
      trigger: false,
      reason: `Synthesis skipped — no active cluster with ${ORCHESTRATOR_CLUSTER_MIN_SIZE}+ ideas and avg edge ≥ ${ORCHESTRATOR_CLUSTER_MIN_AVG_STRENGTH} containing this idea`,
    }
  }

  const hash = clusterHash(clusterForIdea.ideaIds)
  const { data: lastSynthesis } = await supabase
    .from('syntheses')
    .select('created_at, cluster_idea_ids')
    .eq('user_id', userId)
    .eq('cluster_hash', hash)
    .eq('status', 'complete')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (lastSynthesis?.created_at) {
    const elapsed = Date.now() - new Date(lastSynthesis.created_at).getTime()
    if (elapsed < SYNTHESIS_COOLDOWN_MS) {
      return {
        trigger: false,
        reason: `Synthesis skipped — cluster ${hash.slice(0, 8)} had a complete synthesis ${Math.round(elapsed / 3600000)}h ago (< 24h cooldown)`,
      }
    }
  }

  const previousIds = new Set(lastSynthesis?.cluster_idea_ids ?? [])
  const newIdeaJoined = !lastSynthesis || !previousIds.has(ideaId)

  const { data: lastDev } = await supabase
    .from('developments')
    .select('triggered_score')
    .eq('idea_id', ideaId)
    .eq('is_latest', true)
    .maybeSingle()

  const priorScore = lastDev?.triggered_score ?? 0
  const edgeRescored = strengthScore - priorScore >= EDGE_RESCORE_SIGNAL_DELTA

  if (!newIdeaJoined && !edgeRescored) {
    return {
      trigger: false,
      reason: `Synthesis skipped — no new signal for cluster ${hash.slice(0, 8)} (idea already in last synthesis cluster and focal strength delta ${(strengthScore - priorScore).toFixed(2)} < ${EDGE_RESCORE_SIGNAL_DELTA})`,
    }
  }

  const signalParts: string[] = []
  if (newIdeaJoined) signalParts.push('new idea joined cluster')
  if (edgeRescored) {
    signalParts.push(
      `focal strength ${strengthScore.toFixed(2)} vs prior ${priorScore.toFixed(2)} (delta ≥ ${EDGE_RESCORE_SIGNAL_DELTA})`
    )
  }

  return {
    trigger: true,
    reason: `Synthesis triggered — cluster ${hash.slice(0, 8)} (${clusterForIdea.ideaIds.length} ideas, avg ${clusterForIdea.avgStrength.toFixed(2)}): ${signalParts.join('; ')}`,
  }
}

async function isDistressCapture(ideaContent: string): Promise<boolean> {
  if (!ideaContent?.trim()) return false
  try {
    const msg = await getAnthropic().messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 10,
      messages: [{
        role: 'user',
        content: `Does this capture express personal emotional distress, mental health struggle, life confusion, hopelessness, or a cry for support? Answer only YES or NO.

Capture: "${ideaContent.slice(0, 500)}"`
      }]
    })
    const answer = msg.content
      .find(b => b.type === 'text')
      ?.text?.trim()
      .toUpperCase()
    return answer === 'YES'
  } catch (err) {
    // Fail safe — if classification fails, do not route to held
    console.error('[orchestrator] isDistressCapture classification failed:', err)
    return false
  }
}

async function resolveAgent3Routing(input: OrchestratorInput): Promise<{
  routingDecision: RoutingDecision
  reason: string
  agentToRun: 'developer' | 'validator' | 'advisor' | 'analyst' | 'explainer' | 'executor' | 'signal' | 'none'
  setHeld: boolean
}> {
  const { ideaIntent, posture } = input

  // Explicit thinker intent takes highest priority
  if (input.intentOverride) {
    const intentMap: Record<
      string,
      {
        routingDecision: RoutingDecision
        agentToRun: 'developer' | 'validator' | 'advisor' | 'analyst' | 'explainer' | 'executor'
      }
    > = {
      develop: { routingDecision: 'agent3', agentToRun: 'developer' },
      validate: { routingDecision: 'validator', agentToRun: 'validator' },
      execute: { routingDecision: 'executor', agentToRun: 'executor' },
      advise: { routingDecision: 'advisor', agentToRun: 'advisor' },
      analyse: { routingDecision: 'analyst', agentToRun: 'analyst' },
      explain: { routingDecision: 'explainer', agentToRun: 'explainer' },
    }
    const mapped = intentMap[input.intentOverride]
    if (mapped) {
      return {
        routingDecision: mapped.routingDecision,
        reason: `intent_override=${input.intentOverride} — thinker selected explicitly`,
        agentToRun: mapped.agentToRun,
        setHeld: false,
      }
    }
  }

  // Safety gate — distress signals never go to Developer
  const hasDistressSignal = await isDistressCapture(input.ideaContent ?? '')

  if (hasDistressSignal) {
    return {
      routingDecision: 'held',
      reason: 'Distress signal detected — requires human support, not agent development',
      agentToRun: 'none',
      setHeld: true,
    }
  }

  // Priority order: Executor → Validator (incl. claim-check) → Analyst → Advisor → Explainer → Developer
  // Executor before Validator because a thinker with a specific plan needs
  // execution support, not viability assessment.
  // Claim-check phrasing is hoisted above Analyst so a statistic inside a
  // fact-check request does not steal the route.

  if (input.requiresExecution) {
    return {
      routingDecision: 'executor',
      reason: `capture_type=${input.captureType} requiresExecution=true — routing to Executor`,
      agentToRun: 'executor',
      setHeld: false,
    }
  }

  const claimVerification = isClaimVerificationRequest(input.ideaContent ?? '')
  if (input.requiresValidation || claimVerification) {
    return {
      routingDecision: 'validator',
      reason: input.requiresValidation
        ? `capture_type=${input.captureType} requiresValidation=true — routing to Validator`
        : `capture_type=${input.captureType} claim-verification heuristic — routing to Validator`,
      agentToRun: 'validator',
      setHeld: false,
    }
  }

  if (input.requiresAnalysis) {
    return {
      routingDecision: 'analyst',
      reason: `capture_type=${input.captureType} requiresAnalysis=true — routing to Analyst`,
      agentToRun: 'analyst',
      setHeld: false,
    }
  }

  if (input.requiresRecommendation) {
    return {
      routingDecision: 'advisor',
      reason: `capture_type=${input.captureType} requiresRecommendation=true — routing to Advisor`,
      agentToRun: 'advisor',
      setHeld: false,
    }
  }

  if (input.requiresExplanation) {
    return {
      routingDecision: 'explainer',
      reason: `capture_type=${input.captureType} requiresExplanation=true — routing to Explainer`,
      agentToRun: 'explainer',
      setHeld: false,
    }
  }

  if (input.isSignal) {
    return {
      routingDecision: 'signal',
      reason: `capture_type=${input.captureType} isSignal=true — routing to Signal agent`,
      agentToRun: 'signal',
      setHeld: false,
    }
  }

  // Existing intent/posture routing — unchanged
  if (ideaIntent === 'generative' || ideaIntent === 'observational') {
    return {
      routingDecision: 'agent3',
      reason: `Intent is ${ideaIntent}, capture_type=${input.captureType ?? 'idea'} — routing to Developer`,
      agentToRun: 'developer',
      setHeld: false,
    }
  }

  if (ideaIntent === 'reflective' && posture === 'open') {
    return {
      routingDecision: 'agent3',
      reason: 'Reflective open — Developer handles with reflective prompt path',
      agentToRun: 'developer',
      setHeld: false,
    }
  }

  if (ideaIntent === 'reflective' && (posture === 'closed' || posture === 'seeking')) {
    return {
      routingDecision: 'held',
      reason: `Reflective ${posture} — awaiting thinker choice`,
      agentToRun: 'none',
      setHeld: true,
    }
  }

  return {
    routingDecision: 'agent3',
    reason: `Intent ${ideaIntent} with posture ${posture}, capture_type=${input.captureType ?? 'idea'} — default routing to Developer`,
    agentToRun: 'developer',
    setHeld: false,
  }
}

async function logRoutingDecision(
  supabase: SupabaseClient,
  input: OrchestratorInput,
  routingDecision: RoutingDecision,
  synthesisTriggered: boolean,
  reason: string
): Promise<void> {
  const { error } = await supabase.from('orchestrator_logs').insert({
    idea_id: input.ideaId,
    user_id: input.userId,
    idea_intent: input.ideaIntent,
    posture: input.posture,
    idea_count: input.ideaCount,
    strength_score: input.strengthScore,
    active_edge_count: input.activeEdgeCount,
    routing_decision: routingDecision,
    synthesis_triggered: synthesisTriggered,
    reason,
  })
  if (error) {
    console.error('[orchestrator] log insert failed:', error.message)
  }
}

export async function orchestrate(input: OrchestratorInput): Promise<void> {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const target = await resolveOutputAgentTarget(supabase, input.ideaId)
  if (!target) {
    console.error('[orchestrator] focal idea not found: idea=%s', input.ideaId)
    return
  }

  const resolvedInput =
    target.ideaId === input.ideaId
      ? input
      : {
          ...input,
          ideaId: target.ideaId,
          ideaContent: target.rawContent,
        }

  const agent3 = await resolveAgent3Routing(resolvedInput)

  if (agent3.setHeld) {
    await supabase.from('ideas').update({ status: 'held' }).eq('id', resolvedInput.ideaId)
  } else if (agent3.agentToRun === 'validator') {
    try {
      await runValidator(resolvedInput.userId, resolvedInput.ideaId, agentRunOptions(resolvedInput))
    } catch (err) {
      console.error('[orchestrator] runValidator failed:', err)
    }
  } else if (agent3.agentToRun === 'advisor') {
    try {
      await runAdvisor(resolvedInput.userId, resolvedInput.ideaId, agentRunOptions(resolvedInput))
    } catch (err) {
      console.error('[orchestrator] runAdvisor failed:', err)
    }
  } else if (agent3.agentToRun === 'analyst') {
    try {
      await runAnalyst(resolvedInput.userId, resolvedInput.ideaId, agentRunOptions(resolvedInput))
    } catch (err) {
      console.error('[orchestrator] runAnalyst failed:', err)
    }
  } else if (agent3.agentToRun === 'explainer') {
    try {
      await runExplainer(
        resolvedInput.userId,
        resolvedInput.ideaId,
        undefined,
        agentRunOptions(resolvedInput)
      )
    } catch (err) {
      console.error('[orchestrator] runExplainer failed:', err)
    }
  } else if (agent3.agentToRun === 'executor') {
    try {
      await runExecutor(resolvedInput.userId, resolvedInput.ideaId, agentRunOptions(resolvedInput))
    } catch (err) {
      console.error('[orchestrator] runExecutor failed:', err)
    }
  } else if (agent3.agentToRun === 'signal') {
    try {
      await runSignal(resolvedInput.userId, resolvedInput.ideaId, resolvedInput.activePersona)
    } catch (err) {
      console.error('[orchestrator] runSignal failed:', err)
    }
  } else if (agent3.agentToRun === 'developer') {
    try {
      const sessionContext = resolvedInput.sessionContext?.trim()
      await runDeveloper(
        resolvedInput.userId,
        resolvedInput.ideaId,
        undefined,
        resolvedInput.ideaCount,
        resolvedInput.activePersona,
        undefined,
        sessionContext ? { extraContext: sessionContext } : undefined
      )
    } catch (err) {
      console.error('[orchestrator] runDeveloper failed:', err)
    }
  }

  // Synthesis check runs after the agent has already executed, so awaiting it
  // never delays the developer — and the log row records the real outcome
  const synthesis = await shouldTriggerSynthesis(
    supabase,
    resolvedInput.userId,
    resolvedInput.ideaId,
    resolvedInput.strengthScore
  ).catch((err) => {
    console.error('[orchestrator] shouldTriggerSynthesis failed:', err)
    return { trigger: false, reason: 'Synthesis check failed' }
  })

  await logRoutingDecision(
    supabase,
    resolvedInput,
    agent3.routingDecision,
    synthesis.trigger,
    agent3.reason
  )

  if (synthesis.trigger) {
    runSynthesiser(resolvedInput.userId).catch((err) => {
      console.error('[orchestrator] runSynthesiser failed:', err)
    })
  }
}
