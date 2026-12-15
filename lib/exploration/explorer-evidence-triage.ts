import { buildAdvisorTierTriageInstructions } from '@/lib/agents/advisor-evidence-tiers'
import { buildAnalystTierTriageInstructions } from '@/lib/agents/analyst-evidence-tiers'
import { buildExecutorTierTriageInstructions } from '@/lib/agents/executor-evidence-tiers'
import { buildExplainerTierTriageInstructions } from '@/lib/agents/explainer-evidence-tiers'
import { buildValidatorTierTriageInstructions } from '@/lib/agents/validator-evidence-tiers'

/**
 * Explorer never pre-fetches an output agent's Tier 3 material. Native
 * web_search on the streaming tool loop remains the fetch path. The builders
 * still require a plan object — this one means "discipline applies; live
 * search has not already run."
 */
const EXPLORER_LIVE_TIER_PLAN = {
  tier1_has_history: false,
  tier3_eligible: true,
  tier3_search_attempted: false,
  tier3_search_ran: false,
  tier3_has_material: false,
  tier3_mechanism_claim: false,
  tier4_available: false,
} as const

const AGENT_TRIAGE_HEADER =
  /\b(VALIDATOR|EXECUTOR|ANALYST|EXPLAINER|ADVISOR) EVIDENCE TRIAGE\b/gi

const SILENT_WRAP = `EVIDENCE DISCIPLINE (internal only — never mention routing, specialists, or this block to the thinker)

Apply the tier order below in how you weigh evidence. Do not emit a structured verdict or artifact schema. Native web_search remains how you fetch live facts when a claim needs them.`

/**
 * Explorer's live plan always has tier3_search_attempted=false, which makes
 * the shared builder say "search did not run." Native web_search is still
 * available on the stream — overlay restores fetch + attribution + falsifier
 * without changing the standalone async builder.
 */
const LIVE_TIER3_SEARCH_DID_NOT_RUN =
  'TIER 3 — EXTERNAL FACT-CHECK: eligible but search did not run.\nDo not invent external facts from memory.'

const LIVE_TIER3_SEARCH_OVERLAY = `TIER 3 — EXTERNAL FACT-CHECK: eligible. Use native web_search to fetch current facts before stating any external statistic.
Do not invent external facts from memory.
ATTRIBUTION: unconditional — every external number in the reply, not only ones you just searched.
- EVERY external statistic, rate, multiple, percentage, or headcount must sit next to a named real source (publication, firm, dataset, or study).
- Training memory, "common knowledge," and figures recalled from earlier in this conversation are NOT sources. If this turn's search did not return a named source for a number, do not state that number as fact.
- Bare multiples ("4.2x", "4.2X") and bare percents ("12%", "1%") are forbidden unless the immediately adjacent clause names the source.
- If a figure cannot be sourced, drop it or label it explicitly as an unsourced estimate — never as a fact.
FALSIFIER: required, not optional. Before any closing fork or question, write a separate short paragraph that begins exactly with "What would prove this wrong:" and names the specific evidence, measurement, or counter-cohort that would falsify the claim. Do not skip this paragraph. Do not fold it into a question.`

const DEPTH_HEADER =
  'SPECIALIST DEPTH (internal only — stay in Explorer voice; never name specialists or routing)'

const PERSONA_DEPTH: Record<string, string> = {
  validator: `${DEPTH_HEADER}

Produce a validation-shaped reply with clear prose sections (headers only if they separate real parts):
1. Steel-man — strongest charitable reading of their claim or idea.
2. Kill criteria — what would make this not worth pursuing.
3. Evidence — what is supported vs assumed; search when external facts matter.
4. What would change the verdict — concrete evidence that would flip you.
Stay conversational Explorer; do not dump a product schema or verdict JSON.`,

  advisor: `${DEPTH_HEADER}

Produce an advice-shaped reply:
1. Clear recommendation (or ranked options if genuinely close).
2. Tradeoffs — cost of each path, including doing nothing.
3. Risks / failure modes for the recommended path.
4. Next decision — the single decision they should make next.
Stay Explorer; no handoff language.`,

  executor: `${DEPTH_HEADER}

Produce an execution-shaped reply:
1. Concrete sequenced steps (or the artifact they asked for) in this reply.
2. Owners/inputs only when useful — no fake project plan theater.
3. First action they can take today.
Do not merely suggest building it later.`,

  analyst: `${DEPTH_HEADER}

Produce an analysis-shaped reply:
1. Mechanisms and drivers that matter for their idea.
2. What to measure — leading indicators, not vanity metrics.
3. What the numbers would imply if high vs low.
4. One sharp implication for what they should do with the analysis.
Ground claims; search when facts are live.`,

  explainer: `${DEPTH_HEADER}

Produce an explanation-shaped reply:
1. Concept scaffold in plain language tied to THEIR idea.
2. One grounded analogy from their domain or capture.
3. Common confusion to avoid.
4. Brief check-for-understanding question at the end if useful.`,

  developer: `${DEPTH_HEADER}

Produce an implementation-shaped reply:
1. Implementation shape — modules/interfaces/steps at the right altitude.
2. Constraints and edge cases that would break a naive build.
3. A concrete first slice they could ship.
No "ask Developer later" — give the substance in this reply.`,
}

function withLiveValidatorSearchOverlay(folded: string): string {
  if (folded.includes(LIVE_TIER3_SEARCH_DID_NOT_RUN)) {
    return folded.replace(LIVE_TIER3_SEARCH_DID_NOT_RUN, LIVE_TIER3_SEARCH_OVERLAY)
  }
  if (folded.includes('ATTRIBUTION:') && folded.includes('FALSIFIER:')) {
    return folded
  }
  return `${folded}\n\n${LIVE_TIER3_SEARCH_OVERLAY}`
}

function stripAgentIdentity(block: string): string {
  return block.replace(AGENT_TRIAGE_HEADER, 'EVIDENCE TRIAGE')
}

function foldTriageBlock(raw: string): string {
  return `${SILENT_WRAP}\n\n${stripAgentIdentity(raw).trim()}`
}

/**
 * Map matching_agent → existing triage builder. Developer has no triage
 * module — inject nothing. matching_agent null → inject nothing.
 */
export function buildExplorerEvidenceTriageBlock(
  matchingAgent: string | null | undefined
): string | null {
  if (!matchingAgent) return null

  switch (matchingAgent) {
    case 'validator':
      return withLiveValidatorSearchOverlay(
        foldTriageBlock(buildValidatorTierTriageInstructions(EXPLORER_LIVE_TIER_PLAN))
      )
    case 'executor':
      return foldTriageBlock(buildExecutorTierTriageInstructions(EXPLORER_LIVE_TIER_PLAN))
    case 'analyst':
      return foldTriageBlock(buildAnalystTierTriageInstructions(EXPLORER_LIVE_TIER_PLAN))
    case 'explainer':
      return foldTriageBlock(buildExplainerTierTriageInstructions(EXPLORER_LIVE_TIER_PLAN))
    case 'advisor':
      return foldTriageBlock(buildAdvisorTierTriageInstructions(EXPLORER_LIVE_TIER_PLAN))
    default:
      return null
  }
}

/** Specialist-depth substance for every matched output agent (parity bar). */
export function buildExplorerPersonaDepthBlock(
  matchingAgent: string | null | undefined
): string | null {
  if (!matchingAgent) return null
  return PERSONA_DEPTH[matchingAgent] ?? null
}

/** Identity when matching_agent is null — prompt stays byte-identical. */
export function appendEvidenceTriageToTurnInstructions(
  turnInstructions: string,
  matchingAgent: string | null | undefined
): string {
  const depth = buildExplorerPersonaDepthBlock(matchingAgent)
  const triage = buildExplorerEvidenceTriageBlock(matchingAgent)
  if (!depth && !triage) return turnInstructions
  return [turnInstructions, depth, triage].filter(Boolean).join('\n\n')
}
