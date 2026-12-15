// lib/agents/graph-retrieval.ts
// Mandatory first step for every output agent.
// Retrieves the thinker's graph context before any reasoning.
// Every agent calls retrieveGraphContext before producing output.
// An output that could have been produced without the graph has failed.

import type { SupabaseClient } from '@supabase/supabase-js'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'
import type { CognitiveMap, LinguisticProfile } from '@/lib/agents/cognitive-map-context'
import { isAssertedRelationship } from '@/lib/connections/asserted-edges'
import { getEntityCoMemberIdeaIds } from '@/lib/entities'
import { ENTITY_LINKED_RELATIONSHIP } from '@/lib/entities/types'
import { filterGraphContextForFinanceDecisionImpact } from '@/lib/agents/finance-domain/graph-context-filter'
import { compareGraphRelevance, isFamilyEdge } from '@/lib/agents/graph-rerank'
import { claimInsightForAgents, isRenderableClaim } from '@/lib/claims'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface RelevantIdea {
  id: string
  raw_content: string
  themes: string[]
  status: string
  idea_domain: string | null
  domain_field: string | null
  relevance_score: number // 0-1, based on edge strength or semantic similarity
  relationship_type: string | null
  hasInsight: boolean
}

export interface GraphEdge {
  source_idea_id: string
  target_idea_id: string
  source_content: string
  target_content: string
  strength_score: number
  insight: string | null
  insight_score: number | null
  contradiction: boolean
  contradiction_reason: string | null
  relationship_type: string | null
  user_pinned?: boolean
}

export interface ActiveContradiction {
  idea_a_id: string
  idea_a_content: string
  idea_b_id: string
  idea_b_content: string
  edge_insight: string | null
  contradiction_reason: string | null
}

export interface ProgressionStep {
  idea_id: string
  agent_type: string
  output_summary: string
  thinker_response: string | null
  created_at: string
}

export interface FeedbackSignal {
  agent_type: string
  accepted: boolean
  rejection_reason: string | null
  created_at: string
}

export interface GraphContext {
  // The focal idea being developed
  focal_idea: {
    id: string
    raw_content: string
    themes: string[]
    status: string
    idea_domain: string | null
    domain_field: string | null
  } | null

  // Most relevant ideas from the thinker's graph
  relevant_ideas: RelevantIdea[]

  // Strongest edges in the relevant cluster
  strong_edges: GraphEdge[]

  // Active contradictions touching the focal idea or its neighbours
  contradictions: ActiveContradiction[]

  // Cognitive map (confidence-gated, from user_profiles)
  cognitive_map: CognitiveMap | null

  // Linguistic profile (confidence-gated, from user_profiles)
  linguistic_profile: LinguisticProfile | null

  // Prior progression outputs for related ideas
  // Empty until idea_progressions table is populated
  progression_history: ProgressionStep[]

  // Feedback signals from this thinker in related territory
  feedback_history: FeedbackSignal[]

  // Child dimensions when the focal idea is a parent project
  children?: Array<{
    raw_content: string
    dimension_label: string | null
  }>

  // Graph metrics
  metrics: {
    total_ideas: number
    total_active_edges: number
    focal_idea_edge_count: number
    focal_idea_avg_strength: number
  }
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const GRAPH_RETRIEVAL_EDGE_THRESHOLD = 0.25 // below this edges are archived
const GRAPH_RETRIEVAL_STRONG_THRESHOLD = 0.5 // above this edges are "strong"
const GRAPH_RETRIEVAL_MAX_RELEVANT_IDEAS = 15 // max ideas to surface per retrieval
const GRAPH_RETRIEVAL_MAX_EDGES = 15 // max edges to surface per retrieval
const GRAPH_RETRIEVAL_MAX_PROGRESSIONS = 5 // max prior progressions to include

/** Min edge strength before a connection may appear in agent narrative (graph_connection, synthesis). Aligns with connector strong-insight gate (0.55). */
export const GRAPH_NARRATIVE_CONNECTION_FLOOR = 0.55

export type GraphContextFormatOptions = {
  /** When set, only ideas/edges at or above this strength are shown as narrative-grounding material. */
  narrativeConnectionFloor?: number
  /** Output agents use stricter instructions — no forced weak-bridge synthesis. */
  agent?: 'analyst' | 'advisor' | 'validator' | 'explainer' | 'executor' | 'developer' | 'explorer' | 'default'
  /**
   * Finance domain: hard decision-impact filter (max ~2 ideas/edges).
   * Suppresses decorative Dixon/Tesla-style load without pack relevance.
   */
  financeDecisionImpact?: boolean
  financeMessage?: string
  financeEvidenceSnippet?: string | null
  financeEntity?: string | null
}

// ---------------------------------------------------------------------------
// Main retrieval function
// ---------------------------------------------------------------------------

/**
 * Retrieves full graph context for a given idea and user.
 * Called as the mandatory first step by every output agent.
 *
 * The focal idea's connected ideas, edges, contradictions, cognitive map,
 * and prior progression history are all retrieved in parallel.
 *
 * Fails gracefully — returns partial context rather than throwing.
 * An agent with partial graph context is still better than a stateless agent.
 */
export async function retrieveGraphContext(
  supabase: SupabaseClient,
  userId: string,
  ideaId: string
): Promise<GraphContext> {
  const t0 = performance.now()

  // Fetch everything in parallel
  const [focalIdeaResult, allIdeasResult, userProfileResult] = await Promise.all([
    // Focal idea
    excludePendingDeleteIdeas(
      supabase
        .from('ideas')
        .select('id, raw_content, themes, status, idea_domain, domain_field, is_parent')
        .eq('id', ideaId)
    ).maybeSingle(),

    // All user ideas for graph context
    excludePendingDeleteIdeas(
      supabase
        .from('ideas')
        .select('id, raw_content, themes, status, idea_domain, domain_field')
        .eq('user_id', userId)
    ),

    // Cognitive map + linguistic profile
    supabase
      .from('user_profiles')
      .select('cognitive_map, linguistic_profile')
      .eq('user_id', userId)
      .maybeSingle(),
  ])

  const focalIdea = focalIdeaResult.data ?? null
  const allIdeas = allIdeasResult.data ?? []
  const userProfile = userProfileResult.data

  if (!focalIdea) {
    console.warn('[graph-retrieval] focal idea not found: idea=%s', ideaId)
  }

  // Fetch edges scoped to the focal idea only — not the entire user graph
  const [sourceEdgesResult, targetEdgesResult] = await Promise.all([
    supabase
      .from('knowledge_graph_edges')
      .select(
        'id, source_idea_id, target_idea_id, strength_score, insight, insight_score, contradiction, contradiction_reason, archived_at, relationship_type, user_pinned, exclude_from_agents'
      )
      .eq('source_idea_id', ideaId)
      .is('archived_at', null)
      .order('strength_score', { ascending: false })
      .limit(50),
    supabase
      .from('knowledge_graph_edges')
      .select(
        'id, source_idea_id, target_idea_id, strength_score, insight, insight_score, contradiction, contradiction_reason, archived_at, relationship_type, user_pinned, exclude_from_agents'
      )
      .eq('target_idea_id', ideaId)
      .is('archived_at', null)
      .order('strength_score', { ascending: false })
      .limit(50),
  ])

  const focalEdges = [
    ...new Map(
      [...(sourceEdgesResult.data ?? []), ...(targetEdgesResult.data ?? [])].map((edge) => [
        edge.id,
        edge,
      ])
    ).values(),
  ].filter((e) => !e.exclude_from_agents)

  // Build idea map for quick lookup
  const ideaMap = new Map(allIdeas.map((i) => [i.id, i]))

  // ---------------------------------------------------------------------------
  // Find relevant ideas — connected to focal idea, sorted by edge strength
  // ---------------------------------------------------------------------------

  const relevantIdeaIds = new Set<string>()
  const metaByIdeaId = new Map<
    string,
    { strength: number; relationship_type: string | null; hasInsight: boolean }
  >()

  for (const edge of focalEdges) {
    const peerId =
      edge.source_idea_id === ideaId ? edge.target_idea_id : edge.source_idea_id
    const strength = edge.strength_score ?? 0
    const asserted = isAssertedRelationship(edge.relationship_type)
    if (strength >= GRAPH_RETRIEVAL_EDGE_THRESHOLD || asserted || Boolean(edge.user_pinned)) {
      relevantIdeaIds.add(peerId)
      const hasInsight = isRenderableClaim({
        relationship_type: edge.relationship_type,
        insight: edge.insight,
        contradiction: edge.contradiction,
      })
      const relationship_type = edge.relationship_type ?? null
      const current = metaByIdeaId.get(peerId)
      const effectiveStrength = asserted ? Math.max(strength, 1) : strength
      if (!current || effectiveStrength > current.strength) {
        metaByIdeaId.set(peerId, {
          strength: effectiveStrength,
          relationship_type,
          hasInsight,
        })
      }
    }
  }

  // Union entity co-members even if pairwise entity_linked edges were capped
  try {
    const coMemberIds = await getEntityCoMemberIdeaIds(supabase, userId, ideaId)
    for (const peerId of coMemberIds) {
      if (relevantIdeaIds.has(peerId)) continue
      if (!ideaMap.has(peerId)) continue
      relevantIdeaIds.add(peerId)
      metaByIdeaId.set(peerId, {
        strength: 1,
        relationship_type: ENTITY_LINKED_RELATIONSHIP,
        hasInsight: false,
      })
    }
  } catch (err) {
    console.error('[graph-retrieval] entity co-member union failed:', err)
  }

  const relevant_ideas: RelevantIdea[] = [...relevantIdeaIds]
    .map((id) => {
      const idea = ideaMap.get(id)
      const meta = metaByIdeaId.get(id)
      if (!idea || !meta) return null
      return {
        id: idea.id,
        raw_content: idea.raw_content,
        themes: idea.themes ?? [],
        status: idea.status,
        idea_domain: idea.idea_domain ?? null,
        domain_field: idea.domain_field ?? null,
        relevance_score: meta.strength,
        relationship_type: meta.relationship_type,
        hasInsight: meta.hasInsight,
      }
    })
    .filter((i): i is RelevantIdea => i !== null)
    .sort(compareGraphRelevance)
    .slice(0, GRAPH_RETRIEVAL_MAX_RELEVANT_IDEAS)

  // ---------------------------------------------------------------------------
  // Strong edges — between focal idea and its neighbours
  // ---------------------------------------------------------------------------

  const strong_edges: GraphEdge[] = focalEdges
    .filter(
      (e) =>
        ((e.strength_score ?? 0) >= GRAPH_RETRIEVAL_STRONG_THRESHOLD ||
          Boolean(e.user_pinned) ||
          isAssertedRelationship(e.relationship_type)) &&
        !isFamilyEdge(e.relationship_type ?? null)
    )
    .sort((a, b) => (b.strength_score ?? 0) - (a.strength_score ?? 0))
    .slice(0, GRAPH_RETRIEVAL_MAX_EDGES)
    .map((e) => {
      const sourceIdea = ideaMap.get(e.source_idea_id)
      const targetIdea = ideaMap.get(e.target_idea_id)
      return {
        source_idea_id: e.source_idea_id,
        target_idea_id: e.target_idea_id,
        source_content: sourceIdea?.raw_content ?? '',
        target_content: targetIdea?.raw_content ?? '',
        strength_score: e.strength_score ?? 0,
        insight: claimInsightForAgents(e),
        insight_score: e.insight_score ?? null,
        contradiction: e.contradiction ?? false,
        contradiction_reason:
          ((e as { contradiction_reason?: string | null }).contradiction_reason ?? null),
        relationship_type: e.relationship_type ?? null,
        user_pinned: Boolean(e.user_pinned),
      }
    })
    .filter((e) => e.source_content && e.target_content)

  // ---------------------------------------------------------------------------
  // Active contradictions — edges flagged as contradictions
  // ---------------------------------------------------------------------------

  const contradictionEdges = focalEdges.filter((e) => e.contradiction === true)

  const contradictions: ActiveContradiction[] = contradictionEdges
    .map((e) => {
      const aIdea = ideaMap.get(e.source_idea_id)
      const bIdea = ideaMap.get(e.target_idea_id)
      if (!aIdea || !bIdea) return null
      return {
        idea_a_id: e.source_idea_id,
        idea_a_content: aIdea.raw_content,
        idea_b_id: e.target_idea_id,
        idea_b_content: bIdea.raw_content,
        edge_insight: claimInsightForAgents(e),
        contradiction_reason:
          ((e as { contradiction_reason?: string | null }).contradiction_reason ?? null),
      }
    })
    .filter((c): c is ActiveContradiction => c !== null)

  // ---------------------------------------------------------------------------
  // Prior progression history — from idea_progressions table
  // Gracefully skips if table is empty or doesn't exist yet
  // ---------------------------------------------------------------------------

  let progression_history: ProgressionStep[] = []
  try {
    const relevantIdeaIdsForProgressions = [ideaId, ...relevant_ideas.map((i) => i.id)]
    const { data: progressions } = await supabase
      .from('idea_progressions')
      .select('idea_id, agent_type, output, thinker_response, created_at')
      .eq('user_id', userId)
      .in('idea_id', relevantIdeaIdsForProgressions)
      .order('created_at', { ascending: false })
      .limit(GRAPH_RETRIEVAL_MAX_PROGRESSIONS)

    if (progressions?.length) {
      progression_history = progressions.map((p) => ({
        idea_id: p.idea_id,
        agent_type: p.agent_type,
        output_summary: extractOutputSummary(p.output),
        thinker_response: p.thinker_response ?? null,
        created_at: p.created_at,
      }))
    }
  } catch {
    // Table may not exist yet — fail silently
  }

  // ---------------------------------------------------------------------------
  // Feedback history — from developments.feedback column
  // ---------------------------------------------------------------------------

  let feedback_history: FeedbackSignal[] = []
  try {
    const { data: developments } = await supabase
      .from('developments')
      .select('feedback, development_mode, created_at')
      .in('idea_id', [ideaId, ...relevant_ideas.map((i) => i.id)])
      .not('feedback', 'is', null)
      .order('created_at', { ascending: false })
      .limit(10)

    if (developments?.length) {
      feedback_history = developments
        .filter((d) => d.feedback != null)
        .map((d) => {
          const fb = d.feedback as Record<string, unknown>
          return {
            agent_type: 'developer',
            accepted: fb.accepted === true,
            rejection_reason: typeof fb.reason === 'string' ? fb.reason : null,
            created_at: d.created_at,
          }
        })
    }
  } catch {
    // Fail silently
  }

  // ---------------------------------------------------------------------------
  // Cognitive map and linguistic profile
  // ---------------------------------------------------------------------------

  const cognitive_map =
    userProfile?.cognitive_map != null && typeof userProfile.cognitive_map === 'object'
      ? (userProfile.cognitive_map as CognitiveMap)
      : null

  const linguistic_profile =
    userProfile?.linguistic_profile != null &&
    typeof userProfile.linguistic_profile === 'object'
      ? (userProfile.linguistic_profile as LinguisticProfile)
      : null

  // ---------------------------------------------------------------------------
  // Graph metrics
  // ---------------------------------------------------------------------------

  const focalActiveEdges = focalEdges.filter(
    (e) => (e.strength_score ?? 0) >= GRAPH_RETRIEVAL_EDGE_THRESHOLD
  )

  const metrics = {
    total_ideas: allIdeas.length,
    total_active_edges: focalActiveEdges.length,
    focal_idea_edge_count: focalActiveEdges.length,
    focal_idea_avg_strength:
      focalActiveEdges.length > 0
        ? focalActiveEdges.reduce((sum, e) => sum + (e.strength_score ?? 0), 0) /
          focalActiveEdges.length
        : 0,
  }

  let children: GraphContext['children']
  if (focalIdea?.is_parent) {
    const { data: childRows } = await excludePendingDeleteIdeas(
      supabase
        .from('ideas')
        .select('raw_content, dimension_label')
        .eq('parent_idea_id', ideaId)
        .eq('is_child', true)
        .order('decomposition_order', { ascending: true })
    )
    if (childRows?.length) {
      children = childRows.map((row) => ({
        raw_content: row.raw_content,
        dimension_label: row.dimension_label ?? null,
      }))
    }
  }

  console.log(
    '[graph-retrieval] completed idea=%s relevant_ideas=%d strong_edges=%d contradictions=%d duration_ms=%d',
    ideaId,
    relevant_ideas.length,
    strong_edges.length,
    contradictions.length,
    Math.round(performance.now() - t0)
  )

  return {
    focal_idea: focalIdea
      ? {
          id: focalIdea.id,
          raw_content: focalIdea.raw_content,
          themes: focalIdea.themes ?? [],
          status: focalIdea.status,
          idea_domain: focalIdea.idea_domain ?? null,
          domain_field: focalIdea.domain_field ?? null,
        }
      : null,
    relevant_ideas,
    strong_edges,
    contradictions,
    cognitive_map,
    linguistic_profile,
    progression_history,
    feedback_history,
    children,
    metrics,
  }
}

// ---------------------------------------------------------------------------
// Helper — format graph context for agent prompt injection
// ---------------------------------------------------------------------------

/**
 * Formats the graph context into a prompt block for injection into any agent.
 * Called after retrieveGraphContext — this is what agents actually see.
 *
 * Every output must be grounded in this context.
 * An output that ignores the graph references has failed.
 */
export function formatGraphContextForAgent(
  ctx: GraphContext,
  options?: GraphContextFormatOptions
): string {
  let working = ctx
  if (options?.financeDecisionImpact && (options.financeMessage ?? '').trim()) {
    working = filterGraphContextForFinanceDecisionImpact(ctx, {
      message: options.financeMessage!,
      evidenceSnippet: options.financeEvidenceSnippet,
      maxIdeas: 2,
      maxEdges: 2,
    })
  }

  const parts: string[] = []
  const floor = options?.narrativeConnectionFloor
  const narrativeIdeas =
    floor != null
      ? working.relevant_ideas.filter(
          (i) =>
            i.relevance_score >= floor || isAssertedRelationship(i.relationship_type)
        )
      : working.relevant_ideas
  const omittedWeakCount =
    floor != null ? working.relevant_ideas.length - narrativeIdeas.length : 0

  parts.push("THINKER'S GRAPH CONTEXT — ground every output in this:")
  if (options?.financeDecisionImpact) {
    parts.push(
      '(Finance: connections limited to decision-impact only — decorative mega-cap / unrelated sector analogies withheld.)'
    )
  }

  // Focal idea
  if (ctx.focal_idea) {
    parts.push(`\nFocal idea: "${ctx.focal_idea.raw_content}"`)
    if (ctx.focal_idea.themes?.length) {
      parts.push(`Themes: ${ctx.focal_idea.themes.join(', ')}`)
    }
    if (ctx.focal_idea.idea_domain) {
      parts.push(`Domain: ${ctx.focal_idea.idea_domain}`)
    }
  }

  // Connected ideas — narrative-eligible only when floor is set
  if (narrativeIdeas.length > 0) {
    const floorLabel =
      floor != null ? ` ≥${(floor * 100).toFixed(0)}% strength` : ''
    parts.push(
      `\nConnected ideas for narrative grounding (${narrativeIdeas.length}${floorLabel} — ordered by connection strength):`
    )
    narrativeIdeas.forEach((idea, i) => {
      parts.push(
        `${i + 1}. "${idea.raw_content}" (strength: ${(idea.relevance_score * 100).toFixed(0)}%)`
      )
    })
  } else if (working.relevant_ideas.length > 0 && floor != null) {
    parts.push(
      `\nNo connected ideas meet the ${(floor * 100).toFixed(0)}% narrative floor — do not invent graph_connection bridges from weak peripheral ties.`
    )
  } else if (
    options?.financeDecisionImpact &&
    ctx.relevant_ideas.length > 0 &&
    working.relevant_ideas.length === 0
  ) {
    parts.push(
      '\nNo decision-impact graph connections for this finance ask — do not load decorative sector/peer analogies; stay on pack ledgers.'
    )
  } else {
    parts.push('\nNo connected ideas yet — this is an early idea in the graph.')
  }

  if (omittedWeakCount > 0) {
    parts.push(
      `\n(${omittedWeakCount} peripheral connection(s) below ${(floor! * 100).toFixed(0)}% withheld — excluded from graph_connection; do not manufacture cross-domain insight from weak adjacency.)`
    )
  }

  if (ctx.children && ctx.children.length > 0) {
    parts.push(`\nProject dimensions (${ctx.children.length} — these are the components of this idea):`)
    ctx.children.forEach((child, i) => {
      parts.push(
        `${i + 1}. "${child.raw_content}"${child.dimension_label ? ` [${child.dimension_label}]` : ''}`
      )
    })
  }

  // Strong edges with insights — respect narrative floor when set
  const narrativeStrongEdges =
    floor != null
      ? working.strong_edges.filter(
          (e) =>
            e.strength_score >= floor ||
            Boolean(e.user_pinned) ||
            isAssertedRelationship(e.relationship_type)
        )
      : working.strong_edges
  const edgesWithInsights = narrativeStrongEdges.filter((e) => e.insight)
  if (edgesWithInsights.length > 0) {
    parts.push(`\nTyped connections:`)
    edgesWithInsights.forEach((edge) => {
      const peerContent =
        edge.source_idea_id === ctx.focal_idea?.id
          ? edge.target_content
          : edge.source_content
      parts.push(
        `- When combined with "${peerContent.slice(0, 80)}${peerContent.length > 80 ? '...' : ''}": ${edge.insight}`
      )
      if (edge.contradiction) {
        parts.push(
          edge.contradiction_reason
            ? `  ⚠ CONTRADICTION: ${edge.contradiction_reason}`
            : `  ⚠ CONTRADICTION: these ideas make mutually exclusive claims`
        )
      }
    })
  }

  // Contradictions
  if (ctx.contradictions.length > 0) {
    parts.push(`\nActive contradictions (${ctx.contradictions.length}):`)
    ctx.contradictions.forEach((c) => {
      parts.push(
        `- "${c.idea_a_content.slice(0, 60)}..." ↔ "${c.idea_b_content.slice(0, 60)}..."`
      )
      if (c.contradiction_reason) parts.push(`  Why + impact: ${c.contradiction_reason}`)
      else if (c.edge_insight) parts.push(`  Tension: ${c.edge_insight}`)
    })
    parts.push(
      "Contradictions are not errors — they are the thinker's most generative territory. Engage with them directly. Help the thinker understand both why the claims conflict and what resolving them unlocks in the rest of their graph."
    )
  }

  // Prior progression history
  if (ctx.progression_history.length > 0) {
    parts.push(`\nPrior development history on related ideas:`)
    ctx.progression_history.forEach((p) => {
      parts.push(`- [${p.agent_type}] ${p.output_summary}`)
      if (p.thinker_response) {
        parts.push(`  Thinker response: "${p.thinker_response}"`)
      }
    })
  }

  // Feedback signals
  const rejections = ctx.feedback_history.filter((f) => !f.accepted && f.rejection_reason)
  if (rejections.length > 0) {
    parts.push(`\nWhat this thinker has rejected in this territory:`)
    rejections.forEach((f) => {
      parts.push(`- Rejected because: "${f.rejection_reason}"`)
    })
    parts.push(
      'Rejection reasons are the highest-priority signal. Do not repeat directions this thinker has already dismissed.'
    )
  }

  // Graph metrics
  parts.push(
    `\nGraph scale: ${ctx.metrics.total_ideas} ideas, ${ctx.metrics.total_active_edges} active connections`
  )

  const floorPct =
    floor != null
      ? `${(floor * 100).toFixed(0)}%`
      : `${(GRAPH_NARRATIVE_CONNECTION_FLOOR * 100).toFixed(0)}%`

  if (options?.agent === 'analyst') {
    parts.push(
      `\nGRAPH CONNECTION RULE: only cite connections at or above ${floorPct} strength in graph_connection confirms/contradicts/changes. If none qualify, leave confirms and contradicts empty and changes null — never force a weak tie into prose.`
    )
  } else if (options?.agent === 'advisor') {
    parts.push(
      `\nGROUNDING RULE: only use connections at or above ${floorPct} strength in context_from_thinking.relevant_captures. Weak peripheral ties are withheld — do not force them into the recommendation.`
    )
  } else if (options?.agent === 'validator') {
    parts.push(
      `\nGROUNDING RULE: only cite connections at or above ${floorPct} strength in graph_grounding / graph_references. Weak peripheral ties are withheld — do not force them into the verdict.`
    )
  } else if (options?.agent === 'explainer') {
    parts.push(
      `\nGROUNDING RULE: only cite connections at or above ${floorPct} strength in existing_knowledge_bridge / graph_connections. Weak peripheral ties are withheld.`
    )
  } else if (options?.agent === 'executor') {
    parts.push(
      `\nGROUNDING RULE: only use connections at or above ${floorPct} strength for graph_grounding. The artifact must reflect specific graph material — not a generic template.`
    )
  } else if (options?.agent === 'developer') {
    parts.push(
      `\nGROUNDING RULE: only build angles from connections at or above ${floorPct} strength. Weak peripheral ties are withheld — do not force them into suggested_angles.`
    )
  } else if (options?.agent === 'explorer') {
    parts.push(
      `\nGROUNDING RULE: only reference connections at or above ${floorPct} strength as connected ideas in conversation. Weak peripheral ties are withheld — do not force them into the discussion.`
    )
  } else {
    parts.push(
      '\nEVERY output you produce must explicitly reference what in this graph grounded it. Generic output that ignores the graph has failed.'
    )
  }

  return parts.join('\n')
}

// ---------------------------------------------------------------------------
// Helper — extract a readable summary from a progression output JSON blob
// ---------------------------------------------------------------------------

function extractOutputSummary(output: unknown): string {
  if (!output || typeof output !== 'object') return 'No summary available'
  const o = output as Record<string, unknown>

  // Try common output fields in priority order
  if (typeof o.verdict === 'string')
    return `Verdict: ${o.verdict} — ${String(o.verdict_reasoning ?? '').slice(0, 100)}`
  if (typeof o.recommendation === 'string')
    return `Recommendation: ${o.recommendation} — ${String(o.recommendation_reasoning ?? '').slice(0, 100)}`
  if (typeof o.interpretation === 'string') return o.interpretation.slice(0, 120)
  if (typeof o.opening_paragraph === 'string') return o.opening_paragraph.slice(0, 120)
  if (typeof o.lead === 'string') return o.lead.slice(0, 120)
  if (Array.isArray(o.suggested_angles) && o.suggested_angles.length > 0) {
    return String(o.suggested_angles[0]).slice(0, 120)
  }

  return 'Prior development output'
}
