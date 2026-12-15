import { GRAPH_NARRATIVE_CONNECTION_FLOOR, type GraphContext } from '@/lib/agents/graph-retrieval'
import {
  EMPIRICAL_EXTERNAL_PATTERN,
  EXPLANATION_CONCEPT_PATTERN,
  buildTier1SnippetBlock,
  hasGraphHistoryOnThread,
  type OutputAgentTierPlan,
} from '@/lib/agents/evidence-tiers-shared'
import { withFinanceSearchHardening } from '@/lib/agents/finance-domain'

export type ExplainerTierPlan = OutputAgentTierPlan

/**
 * Explainer: Tier 3 is more central than for other agents —
 * explaining a concept correctly often needs verifiable external grounding.
 * Still: only cite what was verified this turn.
 */
export function isExplainerTier3Eligible(captureContent: string): boolean {
  if (EXPLANATION_CONCEPT_PATTERN.test(captureContent)) return true
  if (EMPIRICAL_EXTERNAL_PATTERN.test(captureContent)) return true
  // Default on for Explainer — concepts often need a correct mechanism/fact
  return true
}

export function buildExplainerTierPlan(
  graphContext: GraphContext,
  captureContent: string,
  domainFrame: string | null | undefined,
  tier3: { attempted: boolean; hasMaterial: boolean }
): ExplainerTierPlan {
  return {
    tier1_has_history: hasGraphHistoryOnThread(graphContext, captureContent),
    tier3_eligible: isExplainerTier3Eligible(captureContent),
    tier3_search_attempted: tier3.attempted,
    tier3_has_material: tier3.hasMaterial,
    tier4_available: Boolean(domainFrame?.trim()),
  }
}

export function buildExplainerTier1StatusBlock(
  graphContext: GraphContext,
  captureContent: string
): string {
  return buildTier1SnippetBlock(graphContext, captureContent, {
    emptyMessage: `TIER 1 — OWN GRAPH HISTORY: none bridging this concept.
Infer starting point from domain_frame / persona. Do not invent prior captures. Proceed to Tier 2 and Tier 3 (if eligible).`,
    presentHeader: `TIER 1 — OWN GRAPH HISTORY: present — use as the bridge in existing_knowledge_bridge FIRST.`,
  })
}

export function buildExplainerTierTriageInstructions(plan: ExplainerTierPlan): string {
  const tier3Block = !plan.tier3_eligible
    ? `TIER 3 — EXTERNAL VERIFIABLE GROUNDING: not eligible.
Explain from graph + reasoning only. Never invent rules, mechanisms, or facts from memory as if sourced.`
    : plan.tier3_has_material
      ? `TIER 3 — EXTERNAL VERIFIABLE GROUNDING: eligible; search returned material.
Use ONLY facts/mechanisms from EXTERNAL REFERENCES below — never reconstruct a fact from memory and present it as sourced.
Cite verified material when the explanation depends on a rule, mechanism, or definition.
Set external_sources_used=true only if you actually used retrieved material.`
      : plan.tier3_search_attempted
        ? `TIER 3 — EXTERNAL VERIFIABLE GROUNDING: search attempted but thin.
Do not invent definitions, rules, or mechanisms from memory. Hedge and say retrieval was thin in evidence_basis.
Set external_sources_used=false.`
        : `TIER 3 — EXTERNAL VERIFIABLE GROUNDING: eligible but search did not run.
Do not invent external facts. Explain from graph + reasoning with honest uncertainty.`

  const tier4Block = plan.tier4_available
    ? `TIER 4 — DOMAIN FRAMEWORKS: gap-fill only after T1–3. Never as opening authority.`
    : `TIER 4 — DOMAIN FRAMEWORKS: domain_frame unset — use only Tiers 1–3.`

  return `EXPLAINER EVIDENCE TRIAGE — fixed order every time:

TIER 1 — OWN GRAPH HISTORY: check first (status below). Bridge from what they already captured when present.
TIER 2 — INTERNAL LOGICAL REASONING: always. Calibrate level and analogies to their starting point.
${tier3Block}
${tier4Block}

HARD RULE: never invent a fact, rule, or mechanism from parametric memory and present it as verified.
Set tiers_used and evidence_basis to reflect which tiers had real material.

GRAPH NEIGHBORS (≥${(GRAPH_NARRATIVE_CONNECTION_FLOOR * 100).toFixed(0)}% only):
- Only cite connections at or above the narrative floor in existing_knowledge_bridge / graph_connections.
- Weak peripheral ties are withheld.`
}

export function buildExplainerTier3SearchPrompt(captureContent: string): string {
  return withFinanceSearchHardening(
    `Find accurate, verifiable grounding for this concept the thinker wants to understand.

Concept / question: "${captureContent}"

Retrieve:
1. Correct definition / mechanism (authoritative, plain language)
2. Key distinctions that commonly get confused
3. One concrete real-world application or example if available
4. If the concept is a live company/earnings figure: prefer press/IR numbers with period tags

Facts and mechanisms only. No advice. Say if unavailable. Do not invent.`,
    captureContent
  )
}
