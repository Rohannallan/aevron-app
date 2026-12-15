/**
 * Concept modules loaded by finance mode — inject as prompt block.
 */

import type { FinanceMode } from './types'

export type FinanceConceptId =
  | 'claim_labels'
  | 'period_tags'
  | 'graph_delta'
  | 'fail_closed'
  | 'accounting_quality'
  | 'cash_capital'
  | 'valuation'
  | 'unit_cohort'
  | 'capital_allocation'
  | 'competitive'
  | 'peers'
  | 'cycle'
  | 'price_structure'
  | 'invalidation'
  | 'scenario_falsifier'
  | 'decision'
  | 'listing_norms'
  | 'portfolio_context'
  | 'risk_preference'
  | 'macro_overlay'
  | 'compliance'
  | 'working_capital_horizon'

const ALWAYS: FinanceConceptId[] = [
  'claim_labels',
  'period_tags',
  'graph_delta',
  'fail_closed',
  'scenario_falsifier',
  'compliance',
  'listing_norms',
]

const MODE_CONCEPTS: Record<FinanceMode, FinanceConceptId[]> = {
  fundamental: [
    ...ALWAYS,
    'accounting_quality',
    'cash_capital',
    'working_capital_horizon',
    'valuation',
    'capital_allocation',
    'portfolio_context',
    'risk_preference',
    'macro_overlay',
  ],
  company: [
    ...ALWAYS,
    'accounting_quality',
    'cash_capital',
    'working_capital_horizon',
    'valuation',
    'unit_cohort',
    'capital_allocation',
    'competitive',
    'peers',
    'portfolio_context',
    'risk_preference',
    'macro_overlay',
  ],
  sector: [
    ...ALWAYS,
    'competitive',
    'peers',
    'cycle',
    'macro_overlay',
    'portfolio_context',
    'risk_preference',
  ],
  technical: [...ALWAYS, 'price_structure', 'invalidation', 'risk_preference', 'portfolio_context'],
  verdict: [
    ...ALWAYS,
    'decision',
    'invalidation',
    'valuation',
    'cash_capital',
    'working_capital_horizon',
    'portfolio_context',
    'risk_preference',
    'macro_overlay',
  ],
}

const CONCEPT_TEXT: Record<FinanceConceptId, string> = {
  claim_labels:
    'CLAIM LABELS: Separate company_disclosure / management_claim / third_party / aevron_inference / speculative_scenario.',
  period_tags:
    'PERIOD TAGS: Label every multiple and earnings figure quarterly / annualised / TTM / forward. Never marketCap÷one quarter as trailing P/E; never annual target÷quarter as run-rate.',
  graph_delta:
    'GRAPH DELTA: Prefer what changed vs prior captures on this name — do not re-essay known facts.',
  fail_closed:
    'FAIL CLOSED: Figures missing after multi-pass search = not_retrieved / search was thin — never parametric memory as live data; not_retrieved ≠ not_disclosed (if evidence has cash-flow/expense language, quote it or say parse gap — never "unavailable"). Private/unlisted ≠ no public numbers; unknown ≠ unlisted. FINANCE HEADER / LISTING FACT / VALUATION COMPUTE are authoritative — narrate below them.',
  accounting_quality:
    'ACCOUNTING QUALITY: Strip one-offs (tax refunds, impairments, unrealized gains, SBC spikes). Inventory/shrinkage sits in COGS→EBITDA by default — never EBITDA−loss as additive cash drag. Quote expense levels with period tags; never invent absolute OpEx from YoY % alone; never mix Q vs FY expense lines.',
  cash_capital:
    'CASH & CAPITAL: Separate P&L bridge from cash bridge. PAT ≠ funding capacity. Prefer OCF (cash from operations) and FCF with period tags. If OCF appears in filings/press under synonyms ("cash from operating activities"), use it — never claim OCF unavailable when disclosed.',
  working_capital_horizon:
    'WORKING CAPITAL HORIZON: ΔNWC, inventory build, receivables/payables swings are period cash use unless 3+ periods or management explicitly labels structural. Forbidden: one-quarter WC movement → "structural cash problem / structural funding gap" without multi-period OCF.',
  valuation:
    'VALUATION: FINANCE HEADER + VALUATION COMPUTE own listing/mark/EV — copy them, never restate differently. REFUSED means no EV/EBITDA, no "priced at Nx", no invented peer bands. Q1×4 = labeled run-rate only; FY targets = labeled forward scenario only. A user-stated mark (₹/$) is the working mark — never re-ask. Margins must match pack arithmetic (EBITDA/revenue) — no invented pp compression.',
  unit_cohort:
    'UNIT / COHORT: EBITDA÷stores = portfolio average only. Guided capex/store applies to new cohort unless disclosed. ROCE needs matching numerator/denominator/cohort — refuse fake portfolio ROCE.',
  capital_allocation:
    'CAPITAL ALLOCATION: Buyback AUTHORIZATION ≠ executed spend. Do not claim auth forecloses investment without evidence. No "leveraged bet" without debt funding.',
  competitive:
    'COMPETITIVE: Name the margin mechanism (scale, switching costs, density, brand, regulation). Metaphors without mechanism are weak.',
  peers:
    'PEERS: When comparing, use period-tagged metrics for 3+ peers from live pack/evidence or mark not_retrieved. Forbidden: invent peer names or multiples (e.g. Greenko/Torrent 6–8×) when peers field is empty.',
  cycle:
    'CYCLE / SECTOR: Position the industry in demand/regulation/pricing cycle; label inference vs sourced data.',
  price_structure:
    'PRICE STRUCTURE: Live last price + as-of required. Describe trend vs range. No invented RSI/MACD/levels from memory.',
  invalidation:
    'INVALIDATION: Any setup or verdict needs a concrete invalidation (price level or disclosure falsifier).',
  scenario_falsifier:
    'SCENARIO: Steelman first. State the falsifier that would reverse the read. No invented "in 2–3 quarters" without a funding-gap model.',
  decision:
    'DECISION: If verdict mode — emit action, urgency, horizon, conviction, assumptions, falsifier, live_anchors, do_not_do, next_proof_point. No add/exit on empty live pack (use wait/no_new_capital).',
  listing_norms:
    'LISTING NORMS: Respect ₹ crore / NOV / Ind-AS vs US GAAP/10-Q. For ADR vs local listings, do not mix currencies or share counts without stating which line. Convert or label FX explicitly.',
  portfolio_context:
    'PORTFOLIO CONTEXT: If graph shows prior position/sizing/horizon on this name, verdicts and analysis must reference it (add vs hold existing; concentration risk). If unknown, say so — do not assume a blank slate portfolio.',
  risk_preference:
    'RISK PREFERENCE: Infer cautiously from thinker profile (e.g. founder/growth vs capital-preservation signals). Aggressive bias ≠ ignore falsifiers; conservative bias ≠ refuse all uncertainty. State how preference shaped urgency/action.',
  macro_overlay:
    'MACRO OVERLAY: When rates, FX, regulation, or liquidity clearly affect the name/sector, add a short labeled macro note. Skip when irrelevant — do not force a macro essay.',
  compliance:
    'COMPLIANCE: Decision support under disclosed assumptions — not regulated personalised financial advice. Never guarantee returns or price targets as certainty.',
}

export function conceptsForFinanceMode(mode: FinanceMode): FinanceConceptId[] {
  return MODE_CONCEPTS[mode]
}

export function buildFinanceConceptBlock(mode: FinanceMode): string {
  const ids = conceptsForFinanceMode(mode)
  return [
    `FINANCE CONCEPT MODULES (mode=${mode}) — apply what is needed; do not dump unrelated frameworks`,
    ...ids.map((id) => `- ${CONCEPT_TEXT[id]}`),
  ].join('\n')
}
