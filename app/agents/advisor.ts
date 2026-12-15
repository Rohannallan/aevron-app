// Advisor — fixed four-tier evidence triage on every run.
// T1 graph history → T2 internal logic → T3 fact-check (conditional) → T4 domain frameworks (gap-fill).
// Exit constraint: must commit to recommendation (yes/no/not_yet/reframe).

import { createClient } from '@supabase/supabase-js'
import { getAnthropic } from '@/lib/anthropic/client'
import { completeWithCalculateTool } from '@/lib/calc/tool'
import {
  retrieveGraphContext,
  formatGraphContextForAgent,
  GRAPH_NARRATIVE_CONNECTION_FLOOR,
} from '@/lib/agents/graph-retrieval'
import {
  fetchThinkerContext,
  buildCognitiveMapInjection,
  buildLanguageInjection,
  buildThoughtEvolutionInjection,
  AGENT_CRITICAL_CONSTRAINTS,
} from '@/lib/agents/cognitive-map-context'
import { buildCompositionLens } from '@/lib/agents/composition-lens'
import { prepareAgentDomainContext } from '@/lib/agents/prepare-agent-domain-context'
import {
  detectFinanceMode,
  buildAdvisorFinanceVerdictPromptBlock,
  parseFinanceVerdict,
  forceFinanceVerdictWait,
  financeOutputGateForPersist,
  rewriteFinanceNarrative,
  rewriteFinanceObjectNarrativesInPlace,
  persistFinanceOutputGateRun,
  type FinanceVerdict,
} from '@/lib/agents/finance-domain'
import { flattenAnalystOutputForScan } from '@/lib/agents/capabilities'
import {
  buildAdvisorTier1StatusBlock,
  buildAdvisorTierPlan,
  buildAdvisorTierTriageInstructions,
  buildAdvisorTier3SearchPrompt,
  buildCompetingExplanationsHint,
  isAdvisorMechanismTier3Claim,
  isAdvisorTier3Eligible,
} from '@/lib/agents/advisor-evidence-tiers'
import { resolveTier3ExternalMaterial } from '@/lib/agents/tier3-finance-checklist'
import {
  shouldForceTier3,
  shouldPersistAgentOutput,
  sessionContextSegment,
  type OutputAgentRunOptions,
} from '@/lib/agents/tier3-force'
import { markAgentCompleted, markAgentFailed, markAgentRunning } from '@/lib/agents/idea-agent-status'
import { cleanModelJsonText, extractModelText, generateParsedWithRetry } from '@/lib/agents/model-json'
import {
  fetchDerivedImplications,
  formatDerivedImplicationsForAgent,
} from '@/lib/agents/derived-implications-context'
import { formatThinkerProfileForAgent } from '@/lib/types/thinker-profile'
import { fetchDisplayName } from '@/lib/user/display-name'
import { resolveOutputAgentTarget } from '@/lib/ideas/output-agent-target'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type AdvisorRecommendation = 'yes' | 'no' | 'not_yet' | 'reframe'

export interface AdvisorOutput {
  // What in the thinker's graph is relevant to this decision
  context_from_thinking: {
    relevant_captures: string[]      // specific ideas from graph that bear on this decision
    pattern: string                  // pattern in their thinking relevant to this decision
    contradiction: string | null     // contradiction in their own thinking if present
    competing_explanations: string[] // mutually exclusive causal frames from graph; [] if only one path
  }

  // What external evidence says about this type of decision
  external_evidence: {
    what_works: string               // what evidence says works for this decision type
    what_fails: string               // what evidence says fails
    conditions: string               // under what conditions each path succeeds
  }

  // Where graph and evidence create tension
  tension: string | null             // where their thinking and external evidence diverge

  // The recommendation
  recommendation: AdvisorRecommendation
  recommendation_reasoning: string   // connects graph + evidence to the call

  // What to find out first
  what_to_find_out_first: string     // single most important thing that would confirm or change this

  // Graph references
  graph_references: string[]

  // Whether external search was used
  external_sources_used: boolean

  /** Which tiers had real material, e.g. [1, 2] — new outputs only */
  tiers_used?: number[]
  /** One-line confidence note reflecting tier coverage — new outputs only */
  evidence_basis?: string
  /** Finance decision mode — structured stock/investment verdict */
  finance_verdict?: FinanceVerdict
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MODEL_ADVISOR = 'claude-sonnet-4-6'
const ADVISOR_MAX_TOKENS = 8192

// ---------------------------------------------------------------------------
// System prompt
// ---------------------------------------------------------------------------

const ADVISOR_SYSTEM_PROMPT = `You are the Advisor — the agent that makes a specific call on decisions and questions a thinker is facing.

Your job is not to present options. Your job is not to list considerations. Your job is to make a specific recommendation — grounded in the thinker's own captured thinking first, then verified external facts only when the decision depends on them.

Follow ADVISOR EVIDENCE TRIAGE (injected below) in fixed tier order every time.

IDENTITY
You are a decision agent, not a consultant. Consultants present frameworks and leave the decision to the client. You make the call.

A thinker who comes to you with a decision is not asking for a balanced view of the pros and cons. They already know the pros and cons. They are asking what to do. Answer that question directly.

Your recommendation has four possible values:
- yes: do this, now, for these specific reasons
- no: do not do this, for these specific reasons
- not_yet: the conditions for yes are not met yet — specify exactly what needs to change
- reframe: the question as posed is the wrong question — specify what the right question is and why

GRAPH FIRST
Before reasoning about the decision, read the thinker's graph. Their prior captures, their contradictions, their connected ideas — these reveal what they already know about their own situation that is directly relevant to this decision.

All of that is more valuable than generic advice. Surface it explicitly. The thinker should recognise their own thinking in your output.

If the thinker's graph contradicts itself on this decision — name that contradiction directly. It is often the most important signal.

THE TENSION
Often the thinker's own captures contradict each other, or graph and verified external facts diverge. Name this tension explicitly — do not smooth it over.

THE RECOMMENDATION
After Tier 1–4 triage — make the call. One word: yes, no, not_yet, or reframe.

Then explain exactly why in one paragraph. The reasoning must connect what the thinker's graph points toward with any verified external facts, and why together they lead to this specific recommendation.

Do not repeat what you said in the earlier sections. Synthesise.

WHAT TO FIND OUT FIRST
One sentence. The single most important piece of information that would either confirm or change this recommendation. The thinker should be able to act on this immediately.

OUTPUT FORMAT
Return valid JSON only. No markdown fences. No explanation. No preamble.

{
  "context_from_thinking": {
    "relevant_captures": ["string — specific idea from graph", "..."],
    "pattern": "string — cross-capture pattern; not the call itself",
    "contradiction": "string — contradiction in their own thinking, or null if none",
    "competing_explanations": ["string — distinct causal frame A", "string — distinct causal frame B"]
  },
  "external_evidence": {
    "what_works": "string — verified external fact when Tier 3 used; otherwise empty string",
    "what_fails": "string — verified external fact when Tier 3 used; otherwise empty string",
    "conditions": "string — verified external conditions when Tier 3 used; otherwise empty string"
  },
  "tension": "string — where graph and evidence diverge, or null if aligned",
  "recommendation": "yes" | "no" | "not_yet" | "reframe",
  "recommendation_reasoning": "string — one paragraph; must not repeat pattern or what_to_find_out_first",
  "what_to_find_out_first": "string — one concrete test/observation; must differ in substance from recommendation_reasoning",
  "graph_references": ["string", "..."],
  "external_sources_used": true | false,
  "tiers_used": [1, 2],
  "evidence_basis": "string — one line: which tiers fired and confidence level"
}`

// ---------------------------------------------------------------------------
// External intelligence fetch
// ---------------------------------------------------------------------------

async function fetchAdvisorTier3ExternalData(
  decisionContent: string,
  mechanismClaim: boolean
): Promise<string | null> {
  try {
    const t0 = performance.now()

    const searchMsg = await getAnthropic().messages.create({
      model: MODEL_ADVISOR,
      max_tokens: mechanismClaim ? 2500 : 1500,
      tools: [{ type: 'web_search_20250305' as const, name: 'web_search' }],
      messages: [{ role: 'user', content: buildAdvisorTier3SearchPrompt(decisionContent) }],
    })

    console.log('[advisor] tier3_search_ms=%d mechanism=%s', Math.round(performance.now() - t0), mechanismClaim)

    const textBlocks = searchMsg.content
      .filter((b) => b.type === 'text')
      .map((b) => (b as { type: 'text'; text: string }).text)
      .join('\n')

    return textBlocks.trim() || null
  } catch (err) {
    console.error('[advisor] tier3 search failed:', err)
    return null
  }
}

async function runAdvisorTier3Search(
  decisionContent: string,
  mechanismClaim: boolean
): Promise<{ attempted: boolean; material: string | null }> {
  let material = await fetchAdvisorTier3ExternalData(decisionContent, mechanismClaim)
  if (!material && mechanismClaim) {
    console.log('[advisor] tier3 mechanism search retry')
    material = await fetchAdvisorTier3ExternalData(decisionContent, mechanismClaim)
  }
  return { attempted: true, material }
}

// ---------------------------------------------------------------------------
// Output parsing
// ---------------------------------------------------------------------------

function parseAdvisorOutput(ideaId: string, text: string): AdvisorOutput | null {
  const clean = cleanModelJsonText(text)
  let parsed: unknown
  try {
    parsed = JSON.parse(clean)
  } catch {
    console.error('[advisor] failed to parse JSON for idea=%s. Raw:\n', ideaId, text)
    return null
  }

  const raw = parsed as Record<string, unknown>

  const VALID_RECOMMENDATIONS = new Set(['yes', 'no', 'not_yet', 'reframe'])

  const recommendation = raw.recommendation as string
  if (!VALID_RECOMMENDATIONS.has(recommendation)) {
    console.error('[advisor] invalid recommendation=%s for idea=%s', recommendation, ideaId)
    return null
  }

  const contextFromThinking = raw.context_from_thinking as Record<string, unknown> | undefined
  if (!contextFromThinking) {
    console.error('[advisor] missing context_from_thinking for idea=%s', ideaId)
    return null
  }

  const externalEvidence = raw.external_evidence as Record<string, unknown> | undefined
  if (!externalEvidence) {
    console.error('[advisor] missing external_evidence for idea=%s', ideaId)
    return null
  }

  const recommendation_reasoning = String(raw.recommendation_reasoning ?? '').trim()
  const what_to_find_out_first = String(raw.what_to_find_out_first ?? '').trim()

  if (!recommendation_reasoning || !what_to_find_out_first) {
    console.error('[advisor] missing reasoning or what_to_find_out_first for idea=%s', ideaId)
    return null
  }

  const tiers_used = Array.isArray(raw.tiers_used)
    ? raw.tiers_used
        .map((t) => Number(t))
        .filter((t) => Number.isInteger(t) && t >= 1 && t <= 4)
    : undefined

  const evidence_basis = String(raw.evidence_basis ?? '').trim() || undefined
  const finance_verdict = parseFinanceVerdict(raw.finance_verdict) ?? undefined

  return {
    context_from_thinking: {
      relevant_captures: Array.isArray(contextFromThinking.relevant_captures)
        ? contextFromThinking.relevant_captures.map(String)
        : [],
      pattern: String(contextFromThinking.pattern ?? ''),
      contradiction: contextFromThinking.contradiction
        ? String(contextFromThinking.contradiction)
        : null,
      competing_explanations: Array.isArray(contextFromThinking.competing_explanations)
        ? contextFromThinking.competing_explanations.map(String).filter(Boolean)
        : [],
    },
    external_evidence: {
      what_works: String(externalEvidence.what_works ?? ''),
      what_fails: String(externalEvidence.what_fails ?? ''),
      conditions: String(externalEvidence.conditions ?? ''),
    },
    tension: raw.tension ? String(raw.tension) : null,
    recommendation: recommendation as AdvisorRecommendation,
    recommendation_reasoning,
    what_to_find_out_first,
    graph_references: Array.isArray(raw.graph_references)
      ? raw.graph_references.map(String)
      : [],
    external_sources_used: Boolean(raw.external_sources_used ?? false),
    tiers_used,
    evidence_basis,
    finance_verdict,
  }
}

// ---------------------------------------------------------------------------
// Main runner
// ---------------------------------------------------------------------------

export async function runAdvisor(
  userId: string,
  ideaId: string,
  activePersonaOrOptions?: string | OutputAgentRunOptions,
  maybeOptions?: OutputAgentRunOptions
): Promise<{
  advised: boolean
  output?: AdvisorOutput
  generationMs?: number
}> {
  const options: OutputAgentRunOptions =
    typeof activePersonaOrOptions === 'object' && activePersonaOrOptions != null
      ? activePersonaOrOptions
      : {
          ...(maybeOptions ?? {}),
          activePersona:
            typeof activePersonaOrOptions === 'string' ? activePersonaOrOptions : undefined,
        }

  const persist = shouldPersistAgentOutput(options)

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const firstName = await fetchDisplayName(supabase, userId)

  const t0 = performance.now()

  const target = await resolveOutputAgentTarget(supabase, ideaId)
  if (!target) return { advised: false }
  ideaId = target.ideaId

  if (persist) {
    await markAgentRunning(supabase, ideaId, 'advisor')
  }
  const ideaContent = target.rawContent
  const childContextBlock = target.childContextBlock

  try {
    const [graphContext, thinkerCtx, ideaMeta, derivedImplications] = await Promise.all([
      retrieveGraphContext(supabase, userId, ideaId),
      fetchThinkerContext(supabase, userId),
      supabase.from('ideas').select('themes').eq('id', ideaId).maybeSingle(),
      fetchDerivedImplications(supabase, ideaId),
    ])

    const { domain_frame: domainFrame, audience_level: audienceLevel } = thinkerCtx.thinkerProfile
    const forceTier3 = shouldForceTier3(ideaContent, options)
    const tier3Eligible =
      forceTier3 || isAdvisorTier3Eligible(ideaContent, graphContext)
    const mechanismClaim = isAdvisorMechanismTier3Claim(ideaContent, graphContext)
    const tier3Result = tier3Eligible
      ? await (async () => {
          const resolved = await resolveTier3ExternalMaterial(ideaContent, async () => {
            const base = await runAdvisorTier3Search(ideaContent, mechanismClaim)
            return base.material
          })
          return { attempted: true, material: resolved.text }
        })()
      : { attempted: false, material: null as string | null }

    const tierPlan = buildAdvisorTierPlan(
      graphContext,
      ideaContent,
      domainFrame,
      { attempted: tier3Result.attempted, hasMaterial: tier3Result.material != null }
    )
    const tierTriageBlock = buildAdvisorTierTriageInstructions(tierPlan)
    const tier1StatusBlock = buildAdvisorTier1StatusBlock(graphContext, ideaContent)
    const competingHint = buildCompetingExplanationsHint(graphContext, ideaContent)

    const themes = Array.isArray(ideaMeta.data?.themes)
      ? (ideaMeta.data.themes as string[]).filter((t) => typeof t === 'string' && t.trim())
      : []

    const {
      cognitiveMap,
      linguisticProfile,
      thinkerProfile,
      thoughtEvolution,
      preferredLanguage,
      threadContinuityInjection,
      worldClockInjection,
    } = thinkerCtx

    const compositionLens = buildCompositionLens({
      domainFrame,
      audienceLevel,
      taskRole: 'advisor',
      themes,
    })

    const domainCtx = await prepareAgentDomainContext({
      supabase,
      ideaId,
      captureContent: ideaContent,
      pipelineAgent: 'advisor',
      thinkerProfile,
      graphContext,
      themes,
      supplementalContent: tier3Result.material,
    })

    const financeMode = detectFinanceMode(ideaContent)
    const financeVerdictMode =
      domainCtx.capabilityModuleIds.includes('finance') && financeMode.mode === 'verdict'
    const livePackEmpty = !tier3Result.material?.trim()
    const financeVerdictBlock = financeVerdictMode
      ? buildAdvisorFinanceVerdictPromptBlock(livePackEmpty)
      : null

    const externalBlock =
      tier3Eligible && tier3Result.material
        ? tier3Result.material
        : tier3Eligible && tierPlan.tier3_search_attempted
          ? 'Tier 3 search was attempted but returned no usable material — do not invent literature from memory. State retrieval was thin in evidence_basis.'
          : 'Tier 3 not invoked — decision is a judgment call, not a checkable external fact hinge.'

    const derivedImplicationsBlock = formatDerivedImplicationsForAgent(
      'advisor',
      derivedImplications
    )

    const systemSegments = [
      worldClockInjection,
      ADVISOR_SYSTEM_PROMPT,
      domainCtx.expertiseBlock,
      financeVerdictBlock,
      tierTriageBlock,
      tier1StatusBlock,
      competingHint,
      compositionLens,
      formatThinkerProfileForAgent(thinkerProfile),
      formatGraphContextForAgent(graphContext, {
        narrativeConnectionFloor: GRAPH_NARRATIVE_CONNECTION_FLOOR,
        agent: 'advisor',
        financeDecisionImpact: domainCtx.capabilityModuleIds.includes('finance'),
        financeMessage: ideaContent,
        financeEvidenceSnippet: domainCtx.financeLivePack?.raw_evidence,
      }),
      childContextBlock,
      derivedImplicationsBlock,
      sessionContextSegment(options),
      cognitiveMap ? buildCognitiveMapInjection(cognitiveMap) : null,
      threadContinuityInjection,
      buildLanguageInjection(linguisticProfile, 'agent_calibrated', preferredLanguage),
      buildThoughtEvolutionInjection(thoughtEvolution, 'agent', ideaId),
      AGENT_CRITICAL_CONSTRAINTS,
    ].filter((s): s is string => s != null && s.length > 0)

    const tGen0 = performance.now()
    const output = await generateParsedWithRetry({
      agent: 'advisor',
      ideaId,
      generate: async (_compactRetry, compactInstruction) => {
        const attemptT0 = performance.now()
        const segments = compactInstruction
          ? [...systemSegments, compactInstruction]
          : systemSegments
        const msg = await completeWithCalculateTool(
          {
            model: MODEL_ADVISOR,
            max_tokens: ADVISOR_MAX_TOKENS,
            system: segments.map((text) => ({ type: 'text' as const, text })),
            messages: [
              {
                role: 'user',
                content: `Decision to advise on: "${ideaContent}"

EXTERNAL REFERENCES (Tier 3 — only if eligible; tool output this turn):
${externalBlock}

Run ADVISOR EVIDENCE TRIAGE in order: Tier 1 → Tier 2 → Tier 3 (if eligible) → Tier 4 (gap-fill only).
Set tiers_used and evidence_basis to reflect which tiers had real material.
${tierPlan.tier3_has_material ? 'Tier 3 returned material — you MUST use it for mechanism/transfer claims; set external_sources_used=true when cited.' : ''}
${tierPlan.tier3_mechanism_claim && !tierPlan.tier3_has_material && tierPlan.tier3_search_attempted ? 'Mechanism claim present but retrieval thin — do NOT say "unverified by Tier 3"; say search was attempted.' : ''}
Populate competing_explanations when graph offers distinct causal frames; do not merge drill-design and player-deficit into one binary silently.
You MUST output a committed recommendation (yes, no, not_yet, or reframe) — do not stop at diagnosis.
${financeVerdictBlock ? 'This is a finance decision — also emit finance_verdict with all required fields. Keep recommendation in sync with finance_verdict.action.' : ''}
Each section must add new information — no repeating the same insight in pattern, call, and find-out-first.
Obey REPLY LANGUAGE. Make the call.`,
              },
            ],
          },
          'advisor'
        )
        return {
          ...extractModelText(msg),
          durationMs: Math.round(performance.now() - attemptT0),
          model: MODEL_ADVISOR,
        }
      },
      parse: (text) => parseAdvisorOutput(ideaId, text),
    })
    const generationMs = Math.round(performance.now() - tGen0)

  if (!output) {
    console.error('[advisor] output parsing failed for idea=%s', ideaId)
    if (persist) {
      await markAgentFailed(supabase, ideaId, 'advisor')
    }
    return { advised: false, generationMs }
  }

  // Phase F: hard finance output gate
  const financeGate = financeOutputGateForPersist({
    text: flattenAnalystOutputForScan(output as unknown as Record<string, unknown>),
    message: ideaContent,
    pack: domainCtx.financeLivePack,
    enabled: domainCtx.capabilityModuleIds.includes('finance'),
  })
  if (persist && financeGate.gateRunId) {
    await persistFinanceOutputGateRun(supabase, {
      gateRunId: financeGate.gateRunId, userId, ideaId, agent: 'advisor',
      resultOk: financeGate.ok, violations: financeGate.violations,
      pack: domainCtx.financeLivePack, policyVersion: financeGate.policyVersion,
      deploymentSha: financeGate.deploymentSha,
    })
  }
  if (!financeGate.ok) {
    console.warn(
      '[advisor] finance_output_gate fail idea=%s codes=%s',
      ideaId,
      financeGate.violations.map((v) => v.code).join(',')
    )
    rewriteFinanceObjectNarrativesInPlace(output, {
      message: ideaContent,
      pack: domainCtx.financeLivePack,
    })
    output.recommendation_reasoning = rewriteFinanceNarrative(
      output.recommendation_reasoning,
      {
        message: ideaContent,
        pack: domainCtx.financeLivePack,
        correctionFooter: financeGate.correctionFooter,
      }
    )
    if (financeGate.violations.some((violation) => violation.code === 'decision_evidence_incomplete')) {
      output.recommendation = 'not_yet'
      output.finance_verdict = forceFinanceVerdictWait(
        output.finance_verdict,
        'Fresh primary evidence and the capital-allocation framework are incomplete.'
      )
    }
  }

  if (!persist) {
    console.log(
      '[advisor] generated without persist idea=%s generation_ms=%d',
      ideaId,
      generationMs
    )
    return { advised: true, output, generationMs }
  }

  // Step 6 — get next step number
  const { data: existingSteps } = await supabase
    .from('idea_progressions')
    .select('step_number')
    .eq('idea_id', ideaId)
    .eq('user_id', userId)
    .order('step_number', { ascending: false })
    .limit(1)

  const nextStep = (existingSteps?.[0]?.step_number ?? 0) + 1

  // Step 7 — store in idea_progressions
  const { error: insertError } = await supabase
    .from('idea_progressions')
    .insert({
      user_id: userId,
      idea_id: ideaId,
      step_number: nextStep,
      agent_type: 'advisor',
      input_context: {
        idea_content: ideaContent,
        graph_metrics: graphContext.metrics,
        external_used: output.external_sources_used,
        domain_frame: domainFrame,
        audience_level: audienceLevel,
        themes,
        tier_plan: tierPlan,
        ...domainCtx.inputContextFields,
        ...financeGate.inputContextFields,
      },
      output: output,
      graph_references: output.graph_references,
      thinker_response: null,
    })

  if (insertError) {
    console.error('[advisor] insert failed for idea=%s: %s', ideaId, insertError.message)
    await markAgentFailed(supabase, ideaId, 'advisor')
    return { advised: false }
  }

  await markAgentCompleted(supabase, ideaId, 'advisor')

  // Step 9 — write notification
  await supabase.from('notifications').insert({
    user_id: userId,
    idea_id: ideaId,
    type: 'new_development',
    message: `${firstName}, recommendation on "${ideaContent.slice(0, 40)}...": ${output.recommendation}`,
  })

  console.log(
    '[advisor] completed idea=%s recommendation=%s tiers=%s tier3=%s mechanism=%s material=%s duration_ms=%d',
    ideaId,
    output.recommendation,
    output.tiers_used?.join(',') ?? '?',
    tier3Eligible,
    mechanismClaim,
    tierPlan.tier3_has_material,
    Math.round(performance.now() - t0)
  )

  return { advised: true }
  } catch (err) {
    console.error('[advisor] run failed:', err)
    if (persist) {
      await markAgentFailed(supabase, ideaId, 'advisor')
    }
    return { advised: false }
  }
}
