import { GRAPH_NARRATIVE_CONNECTION_FLOOR, type GraphContext } from '@/lib/agents/graph-retrieval'
import {
  EMPIRICAL_EXTERNAL_PATTERN,
  buildTier1SnippetBlock,
  hasGraphHistoryOnThread,
  type OutputAgentTierPlan,
} from '@/lib/agents/evidence-tiers-shared'
import { withFinanceSearchHardening } from '@/lib/agents/finance-domain'

export type ExecutorTierPlan = OutputAgentTierPlan

/**
 * Executor: Tier 1/2 shape what gets built (specifics from graph).
 * Tier 3 only when the artifact depends on checkable external facts
 * (benchmarks, channel rates, compensation ranges) — not generic best-practice dumps.
 */
export function isExecutorTier3Eligible(captureContent: string): boolean {
  if (EMPIRICAL_EXTERNAL_PATTERN.test(captureContent)) return true
  if (
    /\b(benchmark|response rate|channel|compensation|salary|sample size|retention metric|conversion rate)\b/i.test(
      captureContent
    )
  ) {
    return true
  }
  // Drill / play / coaching artifact with named people — graph grounding is enough
  if (
    /\b(drill|lineup|training session|game plan|for (rohan|arjun|priya)|session plan)\b/i.test(
      captureContent
    )
  ) {
    return false
  }
  // Default off for pure execution artifacts — prefer graph specifics
  return false
}

export function buildExecutorTierPlan(
  graphContext: GraphContext,
  captureContent: string,
  domainFrame: string | null | undefined,
  tier3: { attempted: boolean; hasMaterial: boolean }
): ExecutorTierPlan {
  return {
    tier1_has_history: hasGraphHistoryOnThread(graphContext, captureContent),
    tier3_eligible: isExecutorTier3Eligible(captureContent),
    tier3_search_attempted: tier3.attempted,
    tier3_has_material: tier3.hasMaterial,
    tier4_available: Boolean(domainFrame?.trim()),
  }
}

export function buildExecutorTier1StatusBlock(
  graphContext: GraphContext,
  captureContent: string
): string {
  return buildTier1SnippetBlock(graphContext, captureContent, {
    emptyMessage: `TIER 1 — OWN GRAPH HISTORY: none on this thread.
Build the artifact from the capture itself. Do not invent prior specifics. Avoid generic templates that could apply to anyone.`,
    presentHeader: `TIER 1 — OWN GRAPH HISTORY: present — ground the artifact in these specifics FIRST (names, notes, constraints).`,
  })
}

export function buildExecutorTierTriageInstructions(plan: ExecutorTierPlan): string {
  const tier3Block = !plan.tier3_eligible
    ? `TIER 3 — EXTERNAL VERIFIABLE DATA: not eligible.
Do not hunt for population benchmarks or generic "what works" frameworks.
Set external_sources_used=false. Leave external_grounding empty or state graph-only.
The artifact must be specific to this thinker's captures — not a template for any player/founder.`
    : plan.tier3_has_material
      ? `TIER 3 — EXTERNAL VERIFIABLE DATA: eligible; search returned material.
Use ONLY facts from EXTERNAL REFERENCES — never invent benchmarks from memory.
Set external_sources_used=true only if cited. Still ground the artifact in Tier 1 specifics first.`
      : plan.tier3_search_attempted
        ? `TIER 3 — EXTERNAL VERIFIABLE DATA: search attempted but thin.
Do not invent external figures. Set external_sources_used=false. Build from graph.`
        : `TIER 3 — EXTERNAL VERIFIABLE DATA: eligible but search did not run.
Do not invent external facts.`

  const tier4Block = plan.tier4_available
    ? `TIER 4 — DOMAIN FRAMEWORKS: gap-fill only after T1–3. Never as the artifact's primary content.`
    : `TIER 4 — DOMAIN FRAMEWORKS: domain_frame unset — use only Tiers 1–3.`

  return `EXECUTOR EVIDENCE TRIAGE — fixed order every time:

TIER 1 — OWN GRAPH HISTORY: shapes what gets built. A drill for Rohan needs his specific notes — not generic advice.
TIER 2 — INTERNAL LOGICAL REASONING: always. Sequence, constraints, and first action from what they wrote.
${tier3Block}
${tier4Block}

OUTPUT IS AN ARTIFACT, not analysis prose. Success = immediately usable with a first action today.
Set tiers_used and evidence_basis. external_sources_used must reflect actual use — never hardcode true.

GRAPH NEIGHBORS (≥${(GRAPH_NARRATIVE_CONNECTION_FLOOR * 100).toFixed(0)}% only):
- Only use connections at or above the narrative floor for graph_grounding.
- Weak peripheral ties are withheld — do not force them into the artifact.`
}

export function buildExecutorTier3SearchPrompt(
  captureContent: string,
  artifactType: string
): string {
  return withFinanceSearchHardening(
    `Find checkable external facts that would improve this execution artifact — not generic advice.

Capture: "${captureContent}"
Artifact type: ${artifactType}

Retrieve only verifiable facts that apply (benchmarks, rates, ranges, constraints, live company figures when the artifact depends on them).
Say if unavailable. Facts only — no recommendation. Do not invent.`,
    captureContent
  )
}
