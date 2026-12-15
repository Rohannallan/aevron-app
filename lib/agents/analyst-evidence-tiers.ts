import {
  GRAPH_NARRATIVE_CONNECTION_FLOOR,
  type GraphContext,
} from '@/lib/agents/graph-retrieval'
import { withFinanceSearchHardening } from '@/lib/agents/finance-domain'

/**
 * Analyst evidence triage — fixed order every run:
 * T1 own graph history (always check)
 * T2 internal logical reasoning (always)
 * T3 external verifiable data (only if empirical + tool returned material)
 * T4 domain-standard frameworks (only if T1–3 leave a gap)
 */

export type AnalystTierPlan = {
  /** Tier 1: prior captures on the same thread exist in graph */
  tier1_has_history: boolean
  /** Tier 3: capture makes checkable claim about external world → run web search */
  tier3_eligible: boolean
  /** Tier 3 search was run this turn (may still return thin results) */
  tier3_search_ran: boolean
  /** Tier 4: domain_frame available as framework fallback */
  tier4_available: boolean
}

const MARKET_METRIC_PATTERN =
  /\b(stock\s*market|equit(y|ies)|nifty|sensex|bse|nse|index|indices|fpi|fii|dii|valuation|p\/e|pe\s*ratio|market\s*crash|bond|crypto|forex|gdp|inflation|rbi|earnings|ipo|mutual\s*fund|portfolio|asian\s*market|hang\s*seng|nikkei|kospi|s&p|nasdaq|mrr|arr|churn|cac|ltv|burn\s*rate|runway|saas|retention|conversion\s*rate|compare\s+.+\s+(vs|versus|to)\s+)\b/i

/** Capture asks for judgment / selection — Tier 3 should stay quiet unless also empirical. */
const JUDGMENT_PRIMARY_PATTERN =
  /\b(should i|should we|who should|pick|bench|lineup|start rohan|start him|worth pursuing|worth it\?|good idea to)\b/i

/** Checkable claim about the external world — markets, metrics, comparative facts. */
const EMPIRICAL_EXTERNAL_PATTERN =
  /\b(why is|why are|how much|what is the|what are the|compare|versus|vs\.?|crash|crashing|down \d|up \d|percent|%|rate|rates|benchmark|index|market|gdp|inflation|earnings|retention|churn|valuation|flow|fpi|fii)\b/i

function narrativeEligibleIdeas(graphContext: GraphContext) {
  return graphContext.relevant_ideas.filter(
    (i) => i.relevance_score >= GRAPH_NARRATIVE_CONNECTION_FLOOR
  )
}

export function hasTier1GraphHistory(
  graphContext: GraphContext,
  captureContent: string
): boolean {
  const focal = graphContext.focal_idea
  const marketish = MARKET_METRIC_PATTERN.test(captureContent)

  for (const idea of narrativeEligibleIdeas(graphContext)) {
    if (idea.id === focal?.id) continue

    if (marketish) {
      if (MARKET_METRIC_PATTERN.test(idea.raw_content)) return true
      continue
    }

    const focalThemes = new Set(focal?.themes ?? [])
    const sharedThemes = idea.themes.filter((t) => focalThemes.has(t))
    if (sharedThemes.length >= 1) return true
  }

  return false
}

/** Tier 3: empirical external claim, not primarily a judgment call. */
export function isTier3Eligible(captureContent: string): boolean {
  const judgmentPrimary =
    JUDGMENT_PRIMARY_PATTERN.test(captureContent) &&
    !MARKET_METRIC_PATTERN.test(captureContent)

  if (judgmentPrimary) return false

  return (
    MARKET_METRIC_PATTERN.test(captureContent) ||
    EMPIRICAL_EXTERNAL_PATTERN.test(captureContent)
  )
}

export function buildTierPlan(
  graphContext: GraphContext,
  captureContent: string,
  domainFrame: string | null | undefined,
  tier3SearchRan: boolean
): AnalystTierPlan {
  return {
    tier1_has_history: hasTier1GraphHistory(graphContext, captureContent),
    tier3_eligible: isTier3Eligible(captureContent),
    tier3_search_ran: tier3SearchRan,
    tier4_available: Boolean(domainFrame?.trim()),
  }
}

export function buildTier1StatusBlock(
  graphContext: GraphContext,
  captureContent: string
): string {
  const hasHistory = hasTier1GraphHistory(graphContext, captureContent)
  const focal = graphContext.focal_idea

  if (!hasHistory) {
    return `TIER 1 — OWN GRAPH HISTORY: none on this thread.
Report plainly in how_you_compare that there is no prior capture on this same person/metric/market thread to anchor against. Then proceed to Tier 2 (and Tier 3 if eligible). Do not invent history.`
  }

  const snippets = narrativeEligibleIdeas(graphContext)
    .filter((i) => i.id !== focal?.id)
    .slice(0, 5)
    .map((i) => `- "${i.raw_content.slice(0, 120)}${i.raw_content.length > 120 ? '…' : ''}"`)
    .join('\n')

  return `TIER 1 — OWN GRAPH HISTORY: present — use as anchor for how_you_compare when same thread.
Relevant prior captures:
${snippets || '(see graph context above)'}
Anchor interpretation to these before external data.`
}

export function buildAnalystTierTriageInstructions(plan: AnalystTierPlan): string {
  const tier3Block = plan.tier3_eligible
    ? plan.tier3_search_ran
      ? `TIER 3 — EXTERNAL VERIFIABLE DATA: eligible; search ran this turn.
Use ONLY numbers and facts from the EXTERNAL REFERENCES block below — never from training memory.
If retrieval is thin or failed, say so explicitly; do not invent figures or cite academic papers.
For market/metric captures with no Tier 1 history: Tier 3 fills how_you_compare (peer indices, returns, flows).
Set external_sources_used=true only if you actually used retrieved material.`
      : `TIER 3 — EXTERNAL VERIFIABLE DATA: eligible but search did not run or failed.
Do not present specific external figures from memory. State that live data was unavailable this turn.`
    : `TIER 3 — EXTERNAL VERIFIABLE DATA: not eligible for this capture (judgment/qualitative call, not checkable external fact).
Stay quiet — do not hunt for population benchmarks, studies, or market data. Tier 1 + 2 (+ Tier 4 if needed) carry the answer.`

  const tier4Block = plan.tier4_available
    ? `TIER 4 — DOMAIN FRAMEWORKS: available via domain_frame — invoke ONLY if Tiers 1–3 leave a real gap.
Use as fallback reasoning (unit economics, risk/reward on selection, capital rotation narrative) — never as opening authority, never with fake citations.`
    : `TIER 4 — DOMAIN FRAMEWORKS: domain_frame unset — use only Tiers 1–3.`

  return `ANALYST EVIDENCE TRIAGE — run in this fixed order every time:

TIER 1 — OWN GRAPH HISTORY: always check first (status below). If present, anchor how_you_compare and graph_connection here.
TIER 2 — INTERNAL LOGICAL REASONING: always run. Notice structure, sequence, contradictions, and implications in what the user already wrote and in graph connections — no citation needed. Most qualitative insight lives here.
${tier3Block}
${tier4Block}

CONFIDENCE / VOICE:
- Reflect how many tiers had real material. Tier 2 only → more hedged ("from what you captured… unconfirmed externally"). T1+T2+T3 with retrieval → data can lead where appropriate.
- Peer voice in their domain — no "Hypothesis:" report scaffolding.
- Never cite academic study names or invent author/year citations.

GRAPH CONNECTION (≥${(GRAPH_NARRATIVE_CONNECTION_FLOOR * 100).toFixed(0)}% strength only):
- Only populate graph_connection from connections at or above ${(GRAPH_NARRATIVE_CONNECTION_FLOOR * 100).toFixed(0)}% strength (see graph context — weak edges are withheld).
- Do not mention peripheral ties below the floor. Do not invent cross-domain bridges (e.g. consumer brand ↔ equity market) from weak adjacency.
- If no connection meets the floor: confirms=[], contradicts=[], changes=null.`
}

export function buildTier3SearchPrompt(captureContent: string): string {
  return withFinanceSearchHardening(
    `Find current, reliable data for this checkable empirical question.

Question / evidence: "${captureContent}"

Retrieve only what applies:
1. Latest index levels and recent returns (YTD, 12-month) for indices mentioned or implied
2. Regional peer comparison if comparing markets (e.g. India vs other Asian indices)
3. Recent flows (FPI/FII/DII), valuation multiples, earnings trends if relevant
4. Recent macro or policy events if relevant
5. If a company filing / earnings / buyback / concentration question: prefer 10-Q/10-K/IR — separate buyback AUTHORIZATION from EXECUTED spend; pull customer concentration % if disclosed
6. Company figures: search IR/press/wire under the legal name. Do not assume "private/unlisted ⇒ no numbers." If LISTING FACT / registry says listed, retrieve exchange ticker + quote/mcap; never invent unlisted from memory.

Provide specific numbers with timeframes. Say explicitly if data is unavailable AFTER searching media/press — not merely because the firm might be private.
Do not invent figures, studies, or author names. Return facts only — no advice.`,
    captureContent
  )
}
