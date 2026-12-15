import { GRAPH_NARRATIVE_CONNECTION_FLOOR, type GraphContext } from '@/lib/agents/graph-retrieval'
import {
  EMPIRICAL_EXTERNAL_PATTERN,
  JUDGMENT_PRIMARY_PATTERN,
  buildTier1SnippetBlock,
  hasGraphHistoryOnThread,
  type OutputAgentTierPlan,
} from '@/lib/agents/evidence-tiers-shared'
import { withFinanceSearchHardening } from '@/lib/agents/finance-domain'

export type ValidatorTierPlan = OutputAgentTierPlan

/** Market / competitor / willingness-to-pay fact hinges — Tier 3 on. */
const VALIDATION_FACT_PATTERN =
  /\b(market|competitor|competitors|tam|sam|pricing|price|willingness to pay|existing solutions?|has (this|it) been tried|failed|revenue|customers? paying|who has this (pain|problem))\b/i

export function isValidatorTier3Eligible(captureContent: string): boolean {
  if (VALIDATION_FACT_PATTERN.test(captureContent)) return true
  if (EMPIRICAL_EXTERNAL_PATTERN.test(captureContent)) return true
  // Pure judgment with no market/fact hinge — stay on T1+T2
  if (JUDGMENT_PRIMARY_PATTERN.test(captureContent) && !EMPIRICAL_EXTERNAL_PATTERN.test(captureContent)) {
    return false
  }
  // Default for validation captures: market reality often matters — allow Tier 3
  return true
}

export function buildValidatorTierPlan(
  graphContext: GraphContext,
  captureContent: string,
  domainFrame: string | null | undefined,
  tier3: { attempted: boolean; hasMaterial: boolean }
): ValidatorTierPlan {
  return {
    tier1_has_history: hasGraphHistoryOnThread(graphContext, captureContent),
    tier3_eligible: isValidatorTier3Eligible(captureContent),
    tier3_search_attempted: tier3.attempted,
    tier3_has_material: tier3.hasMaterial,
    tier4_available: Boolean(domainFrame?.trim()),
  }
}

export function buildValidatorTier1StatusBlock(
  graphContext: GraphContext,
  captureContent: string
): string {
  return buildTier1SnippetBlock(graphContext, captureContent, {
    emptyMessage: `TIER 1 — OWN GRAPH HISTORY: none on this thread.
Stress-test still starts here — report that the graph has no prior captures on this concept. Do not invent history. Proceed to Tier 2 (and Tier 3 only if eligible).`,
    presentHeader: `TIER 1 — OWN GRAPH HISTORY: present — MANDATORY first. Stress-test against these captures before any external material.`,
  })
}

export function buildValidatorTierTriageInstructions(plan: ValidatorTierPlan): string {
  const tier3Block = !plan.tier3_eligible
    ? `TIER 3 — EXTERNAL FACT-CHECK: not eligible for this capture.
Do not import general best-practice frameworks or population benchmarks from memory.
Set external_sources_used=false. Leave external_grounding empty on dimensions when no Tier 3 material applies.
Tier 1 + 2 (+ Tier 4 gap-fill) carry the verdict.`
    : plan.tier3_has_material
      ? `TIER 3 — EXTERNAL FACT-CHECK: eligible; search returned material.
Use ONLY facts from EXTERNAL REFERENCES below — never from training memory.
Check specific external facts the plan depends on (market evidence, competitors, willingness to pay) — never import a general best-practice framework as the primary check.
Set external_sources_used=true only if you actually used retrieved material.
Populate external_grounding from retrieved facts only.`
      : plan.tier3_search_attempted
        ? `TIER 3 — EXTERNAL FACT-CHECK: eligible; search attempted but thin/no usable material.
Do not invent market figures or competitors from memory. Say retrieval was thin in evidence_basis.
Set external_sources_used=false.`
        : `TIER 3 — EXTERNAL FACT-CHECK: eligible but search did not run.
Do not invent external facts from memory.`

  const tier4Block = plan.tier4_available
    ? `TIER 4 — DOMAIN FRAMEWORKS: available via domain_frame — ONLY after exhausting Tier 1.
Never lean on Tier 4 before Tier 1. Never open with frameworks as authority.`
    : `TIER 4 — DOMAIN FRAMEWORKS: domain_frame unset — use only Tiers 1–3.`

  return `VALIDATOR EVIDENCE TRIAGE — fixed order every time:

TIER 1 — OWN GRAPH HISTORY: structurally mandatory and closest to absolute. Stress-test against the thinker's own captures FIRST (status below).
TIER 2 — INTERNAL LOGICAL REASONING: always. Weigh contradictions, weak signals, and implications in what they wrote.
${tier3Block}
${tier4Block}

CONFIDENCE / DISCLOSURE:
- Set tiers_used and evidence_basis to reflect which tiers had real material.
- If Tier 4 would fire before Tier 1 was exhausted — that is a failure. Never do it.
- Hedge when only T1+T2 fired on market claims that would benefit from verification.

GRAPH NEIGHBORS (≥${(GRAPH_NARRATIVE_CONNECTION_FLOOR * 100).toFixed(0)}% only):
- Only cite connections at or above the narrative floor in graph_grounding / graph_references.
- Weak peripheral ties are withheld — do not force them into the verdict.`
}

export function buildValidatorTier3SearchPrompt(captureContent: string): string {
  return withFinanceSearchHardening(
    `Research this idea for fact-check validation — specific verifiable evidence only.

Idea: "${captureContent}"

Retrieve:
1. Evidence the pain/problem is real and currently experienced
2. Existing solutions/competitors — what exists, what failed, what gaps remain
3. Market size indicators — who has this problem and rough scale
4. Revenue evidence — are people paying for similar solutions, at what price points
5. If company financials are the hinge: filings, press releases, PTI/wire figures with period tags

Facts only with caveats. No opinion. No recommendation. Say if unavailable.`,
    captureContent
  )
}
