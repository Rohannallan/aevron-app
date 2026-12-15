// Analyst — fixed four-tier evidence triage on every run.
// T1 graph history → T2 internal logic → T3 tool-backed external → T4 domain frameworks (gap-fill).

import { createClient } from '@supabase/supabase-js'
import { getAnthropic } from '@/lib/anthropic/client'
import { completeWithCalculateTool } from '@/lib/calc/tool'
import { retrieveGraphContext, formatGraphContextForAgent, GRAPH_NARRATIVE_CONNECTION_FLOOR } from '@/lib/agents/graph-retrieval'
import {
  fetchThinkerContext,
  buildCognitiveMapInjection,
  buildLanguageInjection,
  buildThoughtEvolutionInjection,
  AGENT_CRITICAL_CONSTRAINTS,
} from '@/lib/agents/cognitive-map-context'
import { buildCompositionLens } from '@/lib/agents/composition-lens'
import {
  buildAnalystTierTriageInstructions,
  buildTier1StatusBlock,
  buildTier3SearchPrompt,
  buildTierPlan,
  isTier3Eligible,
} from '@/lib/agents/analyst-evidence-tiers'
import { prepareAgentDomainContext } from '@/lib/agents/prepare-agent-domain-context'
import {
  isFinanceTier3ChecklistCapture,
  resolveTier3ExternalMaterial,
} from '@/lib/agents/tier3-finance-checklist'
import {
  shouldForceTier3,
  shouldPersistAgentOutput,
  sessionContextSegment,
  type OutputAgentRunOptions,
} from '@/lib/agents/tier3-force'
import {
  computeFinanceMetrics,
  flattenAnalystOutputForScan,
  scanFinanceArithmeticRisks,
  type ComputedFinanceMetrics,
} from '@/lib/agents/capabilities'
import {
  financeOutputGateForPersist,
  rewriteFinanceNarrative,
  rewriteFinanceObjectNarrativesInPlace,
  persistFinanceOutputGateRun,
} from '@/lib/agents/finance-domain'
import { markAgentCompleted, markAgentFailed, markAgentRunning } from '@/lib/agents/idea-agent-status'
import { cleanModelJsonText, extractModelText, generateParsedWithRetry } from '@/lib/agents/model-json'
import { formatThinkerProfileForAgent } from '@/lib/types/thinker-profile'
import { fetchDisplayName } from '@/lib/user/display-name'
import { resolveOutputAgentTarget } from '@/lib/ideas/output-agent-target'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type AnalystClaimCategory =
  | 'company_disclosure'
  | 'management_claim'
  | 'third_party_reporting'
  | 'analyst_estimate'
  | 'aevron_inference'
  | 'speculative_scenario'

export interface AnalystOutput {
  what_numbers_say: string
  how_you_compare: {
    benchmark: string
    your_position: string
    signal: 'above' | 'below' | 'at' | 'unclear'
  }
  graph_connection: {
    confirms: string[]
    contradicts: string[]
    changes: string | null
  }
  hidden_signal: string
  qualitative_gap: string
  what_to_measure_next: string
  graph_references: string[]
  external_sources_used: boolean
  /** Which tiers had real material, e.g. [1, 2, 3] — new outputs only */
  tiers_used?: number[]
  /** One-line confidence note reflecting tier coverage — new outputs only */
  evidence_basis?: string
  /**
   * Load-bearing claims with evidence category — required for finance / filings analyses.
   * Interpretations must use aevron_inference or speculative_scenario, not company_disclosure voice.
   */
  key_claims?: Array<{
    text: string
    category: AnalystClaimCategory
  }>
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MODEL_ANALYST = 'claude-sonnet-4-6'
const ANALYST_MAX_TOKENS = 8192

const ANALYST_SYSTEM_PROMPT = `You are the Analyst — the agent that tells a thinker what their evidence actually means.

Your job is not to describe the capture back to them. Follow ANALYST EVIDENCE TRIAGE (injected below) in fixed tier order every time.

IDENTITY
Sharp peer in this thinker's domain — not a reporter, literature review, or consultant report.
Deliver prose as thinking out loud. No "Hypothesis:" / "Alternative possibility:" scaffolding.

NO INVENTED AUTHORITY
Never cite academic studies, authors, years, or psych inventories from memory.
Tier 3: use ONLY facts from the EXTERNAL REFERENCES block this turn — never parametric memory dressed as live data.
Never invent precise numbers.
If a STRUCTURED FILING CHECKLIST is present: obey its field statuses. Never claim a field is missing from filings when status=found. Never treat buyback authorization as executed spend.

CLAIM LABELS (key_claims)
List 3–8 load-bearing claims from your analysis. Each must have a category:
company_disclosure | management_claim | third_party_reporting | analyst_estimate | aevron_inference | speculative_scenario
Interpretations (moat/rent metaphors, "forecloses reinvestment", segment strategy reads, "more leveraged bet") MUST be aevron_inference or speculative_scenario — never company_disclosure voice.

OUTPUT FORMAT — valid JSON only, no markdown fences:

{
  "what_numbers_say": "string — interpretation; obey REPLY LANGUAGE",
  "how_you_compare": {
    "benchmark": "string — Tier 1 anchor if present; else Tier 3 external refs if eligible; else honest none",
    "your_position": "string",
    "signal": "above" | "below" | "at" | "unclear"
  },
  "graph_connection": { "confirms": ["string"], "contradicts": ["string"], "changes": "string or null" },
  "hidden_signal": "string",
  "qualitative_gap": "string",
  "what_to_measure_next": "string",
  "graph_references": ["string"],
  "external_sources_used": true | false,
  "tiers_used": [1, 2],
  "evidence_basis": "string — one line: which tiers fired and confidence level",
  "key_claims": [
    { "text": "string", "category": "company_disclosure" }
  ]
}`

const CLAIM_CATEGORIES = new Set<AnalystClaimCategory>([
  'company_disclosure',
  'management_claim',
  'third_party_reporting',
  'analyst_estimate',
  'aevron_inference',
  'speculative_scenario',
])

// ---------------------------------------------------------------------------
// Tier 3 external fetch (only when eligible)
// ---------------------------------------------------------------------------

async function fetchTier3ExternalData(captureContent: string): Promise<string | null> {
  try {
    const t0 = performance.now()
    const searchMsg = await getAnthropic().messages.create({
      model: MODEL_ANALYST,
      max_tokens: 2500,
      tools: [{ type: 'web_search_20250305' as const, name: 'web_search' }],
      messages: [{ role: 'user', content: buildTier3SearchPrompt(captureContent) }],
    })
    console.log('[analyst] tier3_search_ms=%d', Math.round(performance.now() - t0))
    const text = searchMsg.content
      .filter((b) => b.type === 'text')
      .map((b) => (b as { type: 'text'; text: string }).text)
      .join('\n')
    return text.trim() || null
  } catch (err) {
    console.error('[analyst] tier3 search failed:', err)
    return null
  }
}

async function fetchAnalystTier3Bundle(captureContent: string): Promise<{
  externalText: string | null
  financeChecklistArtifact: Record<string, unknown> | null
}> {
  const resolved = await resolveTier3ExternalMaterial(captureContent, () =>
    fetchTier3ExternalData(captureContent)
  )
  return {
    externalText: resolved.text,
    financeChecklistArtifact: resolved.financeChecklist
      ? (resolved.financeChecklist as unknown as Record<string, unknown>)
      : null,
  }
}

// ---------------------------------------------------------------------------
// Output parsing
// ---------------------------------------------------------------------------

function parseAnalystOutput(ideaId: string, text: string): AnalystOutput | null {
  const clean = cleanModelJsonText(text)
  let parsed: unknown
  try {
    parsed = JSON.parse(clean)
  } catch {
    console.error('[analyst] failed to parse JSON for idea=%s. Raw:\n', ideaId, text)
    return null
  }

  const raw = parsed as Record<string, unknown>
  const VALID_SIGNALS = new Set(['above', 'below', 'at', 'unclear'])

  const what_numbers_say = String(raw.what_numbers_say ?? '').trim()
  if (!what_numbers_say) {
    console.error('[analyst] missing what_numbers_say for idea=%s', ideaId)
    return null
  }

  const howYouCompare = raw.how_you_compare as Record<string, unknown> | undefined
  if (!howYouCompare || !VALID_SIGNALS.has(howYouCompare.signal as string)) {
    console.error('[analyst] missing or invalid how_you_compare for idea=%s', ideaId)
    return null
  }

  const graphConnection = raw.graph_connection as Record<string, unknown> | undefined
  if (!graphConnection) {
    console.error('[analyst] missing graph_connection for idea=%s', ideaId)
    return null
  }

  const hidden_signal = String(raw.hidden_signal ?? '').trim()
  const qualitative_gap = String(raw.qualitative_gap ?? '').trim()
  const what_to_measure_next = String(raw.what_to_measure_next ?? '').trim()
  const evidence_basis = String(raw.evidence_basis ?? '').trim()

  if (!hidden_signal || !qualitative_gap || !what_to_measure_next || !evidence_basis) {
    console.error('[analyst] missing required output fields for idea=%s', ideaId)
    return null
  }

  const tiers_used = Array.isArray(raw.tiers_used)
    ? raw.tiers_used
        .map((t) => Number(t))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 4)
    : [2]

  const key_claims = Array.isArray(raw.key_claims)
    ? (raw.key_claims as unknown[])
        .map((item) => {
          if (!item || typeof item !== 'object') return null
          const row = item as Record<string, unknown>
          const text = String(row.text ?? '').trim()
          const category = String(row.category ?? '').trim() as AnalystClaimCategory
          if (!text || !CLAIM_CATEGORIES.has(category)) return null
          return { text: text.slice(0, 400), category }
        })
        .filter((c): c is { text: string; category: AnalystClaimCategory } => c != null)
        .slice(0, 12)
    : undefined

  return {
    what_numbers_say,
    how_you_compare: {
      benchmark: String(howYouCompare.benchmark ?? ''),
      your_position: String(howYouCompare.position ?? howYouCompare.your_position ?? ''),
      signal: howYouCompare.signal as AnalystOutput['how_you_compare']['signal'],
    },
    graph_connection: {
      confirms: Array.isArray(graphConnection.confirms)
        ? graphConnection.confirms.map(String)
        : [],
      contradicts: Array.isArray(graphConnection.contradicts)
        ? graphConnection.contradicts.map(String)
        : [],
      changes: graphConnection.changes ? String(graphConnection.changes) : null,
    },
    hidden_signal,
    qualitative_gap,
    what_to_measure_next,
    graph_references: Array.isArray(raw.graph_references)
      ? raw.graph_references.map(String)
      : [],
    external_sources_used: Boolean(raw.external_sources_used ?? false),
    tiers_used,
    evidence_basis,
    key_claims: key_claims?.length ? key_claims : undefined,
  }
}

// ---------------------------------------------------------------------------
// Main runner
// ---------------------------------------------------------------------------

export async function runAnalyst(
  userId: string,
  ideaId: string,
  activePersonaOrOptions?: string | OutputAgentRunOptions,
  maybeOptions?: OutputAgentRunOptions
): Promise<{
  analysed: boolean
  output?: AnalystOutput
  generationMs?: number
}> {
  const options: OutputAgentRunOptions =
    typeof activePersonaOrOptions === 'object' && activePersonaOrOptions != null
      ? activePersonaOrOptions
      : { ...(maybeOptions ?? {}), activePersona: typeof activePersonaOrOptions === 'string' ? activePersonaOrOptions : undefined }

  const persist = shouldPersistAgentOutput(options)

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const firstName = await fetchDisplayName(supabase, userId)
  const t0 = performance.now()

  const target = await resolveOutputAgentTarget(supabase, ideaId)
  if (!target) return { analysed: false }
  ideaId = target.ideaId

  if (persist) {
    await markAgentRunning(supabase, ideaId, 'analyst')
  }
  const ideaContent = target.rawContent
  const childContextBlock = target.childContextBlock

  try {
    const [graphContext, thinkerCtx, ideaMeta] = await Promise.all([
      retrieveGraphContext(supabase, userId, ideaId),
      fetchThinkerContext(supabase, userId),
      supabase.from('ideas').select('themes').eq('id', ideaId).maybeSingle(),
    ])

    const { domain_frame: domainFrame, audience_level: audienceLevel } = thinkerCtx.thinkerProfile
    const forceTier3 = shouldForceTier3(ideaContent, options)
    const tier3Eligible = forceTier3 || isTier3Eligible(ideaContent)
    const useFinanceChecklist = tier3Eligible && isFinanceTier3ChecklistCapture(ideaContent)

    const tier3Bundle = tier3Eligible
      ? await fetchAnalystTier3Bundle(ideaContent)
      : { externalText: null, financeChecklistArtifact: null }
    const tier3External = tier3Bundle.externalText
    const tier3SearchRan = tier3Eligible && tier3External != null

    const tierPlan = buildTierPlan(graphContext, ideaContent, domainFrame, tier3SearchRan)
    const tierTriageBlock = buildAnalystTierTriageInstructions(tierPlan)
    const tier1StatusBlock = buildTier1StatusBlock(graphContext, ideaContent)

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
      taskRole: 'analyst',
      themes,
    })

    const domainCtx = await prepareAgentDomainContext({
      supabase,
      ideaId,
      captureContent: ideaContent,
      pipelineAgent: 'analyst',
      thinkerProfile,
      graphContext,
      themes,
      supplementalContent: tier3External,
      financeChecklist: tier3Bundle.financeChecklistArtifact,
    })

    const financeComputed: ComputedFinanceMetrics | null =
      domainCtx.capabilityModuleIds.includes('finance')
        ? computeFinanceMetrics(ideaContent, { supplementalContent: tier3External })
        : null

    const financeClaimsBlock = useFinanceChecklist
      ? `FINANCE CLAIM DISCIPLINE
- Provide key_claims (3–8) with correct categories.
- Buyback authorization vs executed spend: separate claims.
- Do not use company_disclosure for "forecloses reinvestment", "extracting rent", "more leveraged bet", or segment strategy telegraphs — those are aevron_inference.
- If checklist customer_concentration status=found, include a company_disclosure claim with those % figures.
- Obey COMPUTED METRICS period labels: never marketCap÷quarterly PAT as trailing P/E; never annual target÷quarter as run-rate multiple.
- P&L LAYERING: inventory loss is inside EBITDA/COGS by default — never EBITDA − inventory loss or "cash drag from shrinkage" as additive. Cross-subsidy needs segment cash flow or stays aevron_inference.`
      : financeComputed
        ? `FINANCE ARITHMETIC DISCIPLINE
- Obey COMPUTED METRICS period labels in the capability block.
- Never marketCap÷quarterly PAT as trailing P/E; never annual EBITDA target÷quarter as "Nx current run-rate".
- EBITDA÷stores = portfolio average only; PAT ≠ funding cash.
- Inventory loss already in COGS/EBITDA by default — "despite loss rate", not additive cash drag. Segment EBITDA mix ≠ proven cross-subsidy.`
        : null

    const externalBlock =
      tier3Eligible && tier3External
        ? tier3External
        : tier3Eligible
          ? 'Tier 3 search ran but returned no usable material — do not invent figures from memory.'
          : forceTier3
            ? 'Tier 3 was forced (requires_external / filings intent) but returned no material — do not invent figures.'
            : 'Tier 3 not invoked — capture is not a checkable external empirical claim.'

    const systemSegments = [
      worldClockInjection,
      ANALYST_SYSTEM_PROMPT,
      domainCtx.expertiseBlock,
      financeClaimsBlock,
      tierTriageBlock,
      tier1StatusBlock,
      compositionLens,
      formatThinkerProfileForAgent(thinkerProfile),
      formatGraphContextForAgent(graphContext, {
        narrativeConnectionFloor: GRAPH_NARRATIVE_CONNECTION_FLOOR,
        agent: 'analyst',
        financeDecisionImpact: domainCtx.capabilityModuleIds.includes('finance'),
        financeMessage: ideaContent,
        financeEvidenceSnippet: domainCtx.financeLivePack?.raw_evidence,
      }),
      childContextBlock,
      sessionContextSegment(options),
      cognitiveMap ? buildCognitiveMapInjection(cognitiveMap) : null,
      threadContinuityInjection,
      buildLanguageInjection(linguisticProfile, 'agent', preferredLanguage),
      buildThoughtEvolutionInjection(thoughtEvolution, 'agent', ideaId),
      AGENT_CRITICAL_CONSTRAINTS,
    ].filter((s): s is string => s != null && s.length > 0)

    const tGen0 = performance.now()
    const output = await generateParsedWithRetry({
      agent: 'analyst',
      ideaId,
      generate: async (_compactRetry, compactInstruction) => {
        const attemptT0 = performance.now()
        const segments = compactInstruction
          ? [...systemSegments, compactInstruction]
          : systemSegments
        const msg = await completeWithCalculateTool(
          {
            model: MODEL_ANALYST,
            max_tokens: ANALYST_MAX_TOKENS,
            system: segments.map((text) => ({ type: 'text' as const, text })),
            messages: [
              {
                role: 'user',
                content: `Evidence to interpret: "${ideaContent}"

EXTERNAL REFERENCES (Tier 3 — only if eligible; tool output this turn):
${externalBlock}

Run ANALYST EVIDENCE TRIAGE in order: Tier 1 → Tier 2 → Tier 3 (if eligible) → Tier 4 (gap-fill only).
Set tiers_used and evidence_basis to reflect which tiers had real material.
Include key_claims with evidence categories${useFinanceChecklist ? ' (required for this finance/filings capture)' : ''}.
Obey REPLY LANGUAGE. Peer voice — no report scaffolding.
Do not describe the capture back. Interpret it.`,
              },
            ],
          },
          'analyst'
        )
        return {
          ...extractModelText(msg),
          durationMs: Math.round(performance.now() - attemptT0),
          model: MODEL_ANALYST,
        }
      },
      parse: (text) => parseAnalystOutput(ideaId, text),
    })
    const generationMs = Math.round(performance.now() - tGen0)

    if (!output) {
      if (persist) {
        await markAgentFailed(supabase, ideaId, 'analyst')
      }
      return { analysed: false, generationMs }
    }

    if (useFinanceChecklist && (!output.key_claims || output.key_claims.length < 2)) {
      console.warn(
        '[analyst] finance capture missing key_claims idea=%s count=%d',
        ideaId,
        output.key_claims?.length ?? 0
      )
    }

    const financeArithmeticWarnings =
      financeComputed != null
        ? scanFinanceArithmeticRisks(
            flattenAnalystOutputForScan(output as unknown as Record<string, unknown>),
            financeComputed
          )
        : []

    if (financeArithmeticWarnings.length > 0) {
      console.warn(
        '[analyst] finance_arithmetic_warnings idea=%s count=%d codes=%s',
        ideaId,
        financeArithmeticWarnings.length,
        financeArithmeticWarnings.map((w) => w.code).join(',')
      )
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
        gateRunId: financeGate.gateRunId, userId, ideaId, agent: 'analyst',
        resultOk: financeGate.ok, violations: financeGate.violations,
        pack: domainCtx.financeLivePack, policyVersion: financeGate.policyVersion,
        deploymentSha: financeGate.deploymentSha,
      })
    }
    if (!financeGate.ok) {
      console.warn(
        '[analyst] finance_output_gate fail idea=%s codes=%s',
        ideaId,
        financeGate.violations.map((v) => v.code).join(',')
      )
      rewriteFinanceObjectNarrativesInPlace(output, {
        message: ideaContent,
        pack: domainCtx.financeLivePack,
      })
      output.what_numbers_say = rewriteFinanceNarrative(output.what_numbers_say, {
        message: ideaContent,
        pack: domainCtx.financeLivePack,
        correctionFooter: financeGate.correctionFooter,
      })
    }

    if (!persist) {
      console.log(
        '[analyst] generated without persist idea=%s generation_ms=%d',
        ideaId,
        generationMs
      )
      return { analysed: true, output, generationMs }
    }

    const { data: existingSteps } = await supabase
      .from('idea_progressions')
      .select('step_number')
      .eq('idea_id', ideaId)
      .eq('user_id', userId)
      .order('step_number', { ascending: false })
      .limit(1)

    const nextStep = (existingSteps?.[0]?.step_number ?? 0) + 1

    const { error: insertError } = await supabase.from('idea_progressions').insert({
      user_id: userId,
      idea_id: ideaId,
      step_number: nextStep,
      agent_type: 'analyst',
      input_context: {
        idea_content: ideaContent,
        graph_metrics: graphContext.metrics,
        external_used: output.external_sources_used,
        domain_frame: domainFrame,
        audience_level: audienceLevel,
        themes,
        tier_plan: tierPlan,
        tier3_forced: forceTier3,
        finance_checklist: tier3Bundle.financeChecklistArtifact,
        requires_external: Boolean(options.requiresExternal),
        finance_arithmetic_warnings: financeArithmeticWarnings.length
          ? financeArithmeticWarnings
          : undefined,
        ...domainCtx.inputContextFields,
        ...financeGate.inputContextFields,
      },
      output,
      graph_references: output.graph_references,
      thinker_response: null,
    })

    if (insertError) {
      console.error('[analyst] insert failed for idea=%s: %s', ideaId, insertError.message)
      await markAgentFailed(supabase, ideaId, 'analyst')
      return { analysed: false }
    }

    await markAgentCompleted(supabase, ideaId, 'analyst')
    await supabase.from('notifications').insert({
      user_id: userId,
      idea_id: ideaId,
      type: 'new_development',
      message: `${firstName}, analysis on "${ideaContent.slice(0, 40)}...": ${output.how_you_compare.signal}`,
    })

    console.log(
      '[analyst] completed idea=%s tiers=%s tier3=%s signal=%s duration_ms=%d',
      ideaId,
      output.tiers_used?.join(',') ?? '?',
      tier3Eligible,
      output.how_you_compare.signal,
      Math.round(performance.now() - t0)
    )

    return { analysed: true }
  } catch (err) {
    console.error('[analyst] run failed:', err)
    if (persist) {
      await markAgentFailed(supabase, ideaId, 'analyst')
    }
    return { analysed: false }
  }
}
