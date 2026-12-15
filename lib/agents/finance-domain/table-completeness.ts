/**
 * Table completeness for results turns — when headline P&L is present but
 * filing tables (segment, NCI, debt, capacity) are not, page-deepen must still run.
 */

import { financeEvidenceHasResultsCue } from './results-fetch'

/**
 * Table deepen is only for reporting / analysis asks — not pure price/quote.
 * (messageNeedsResultsSearch is broader: valuation + company can be true for "share price".)
 */
export function messageNeedsFilingTableDeepen(message: string): boolean {
  const m = (message ?? '').trim()
  if (!m) return false
  if (
    /\b(Q[1-4]\s*FY?\s*\d{0,4}|quarterly\s+results|earnings\s+release|financial\s+results|latest\s+(?:quarterly\s+)?results|P&L)\b/i.test(
      m
    )
  ) {
    return true
  }
  // Company analysis or margin/debt/segment language — needs filing tables when pack is thin
  if (
    /\b(margins?|segment|NCI|non[-\s]?controlling|net\s+debt|capacity|MW|finance\s+cost|depreciation|analyse|analyze|company\s+review|should\s+i\s+(buy|add|sell|hold)|hold\s+or\s+sell)\b/i.test(
      m
    ) ||
    /\b(revenue|EBITDA|PAT|profit\s+after\s+tax|net\s+profit)\b/i.test(m)
  ) {
    return true
  }
  return false
}

export type FinanceTableGapKey =
  | 'nci_pat_bridge'
  | 'segment_margin'
  | 'segment_revenue'
  | 'net_debt'
  | 'capacity_mw'
  | 'finance_cost'
  | 'depreciation'
  | 'tax'
  | 'operating_cash_flow'
  | 'leverage_ratio'
  | 'cost_of_debt'
  | 'capacity_by_segment'

export type FinanceTableGapAssessment = {
  hasHeadlinePnL: boolean
  gaps: FinanceTableGapKey[]
  /** True → search path should fetch IR/press pages even if rev/EBITDA already in snippets */
  needsTableDeepen: boolean
  reason: string
}

const GAP_RETRY_TARGETS: Record<FinanceTableGapKey, string[]> = {
  nci_pat_bridge: ['consolidated P&L', 'notes to financial statements'],
  segment_margin: ['investor presentation segment table'],
  segment_revenue: ['segment results table'],
  net_debt: ['debt and leverage slide', 'balance sheet'],
  capacity_mw: ['operational highlights', 'project portfolio'],
  finance_cost: ['consolidated P&L', 'finance-cost note'],
  depreciation: ['consolidated P&L', 'fixed-asset note'],
  tax: ['consolidated P&L', 'tax note'],
  operating_cash_flow: ['cash-flow statement'],
  leverage_ratio: ['debt and leverage slide'],
  cost_of_debt: ['debt maturity and funding slide'],
  capacity_by_segment: ['operational highlights', 'project portfolio by segment'],
}

export function planFinanceGapDirectedRetries(
  gaps: FinanceTableGapKey[]
): Array<{ field: FinanceTableGapKey; targets: string[] }> {
  return [...new Set(gaps)].map((field) => ({ field, targets: GAP_RETRY_TARGETS[field] }))
}

const CHECKS: { key: FinanceTableGapKey; re: RegExp }[] = [
  {
    key: 'nci_pat_bridge',
    re: /non[-\s]?controlling|attributable\s+to\s+(?:owners?|shareholders?)|minority\s+interest|\bNCI\b/i,
  },
  {
    key: 'segment_margin',
    re: /(?:Power\s+Sales|RE\s+Services|segment).{0,60}(?:EBITDA\s+)?margins?\b|\b(?:EBITDA\s+)?margins?\b.{0,40}%/i,
  },
  {
    key: 'segment_revenue',
    re: /(?:Power\s+Sales|RE\s+Services)\s+revenue|\bsegment\s+revenue\b/i,
  },
  {
    key: 'net_debt',
    re: /\bnet\s+debt\b/i,
  },
  {
    key: 'capacity_mw',
    re: /\b\d{2,5}\s*MW\b|\boperational\s+portfolio\b|\b\d+(?:\.\d+)?\s*GW\b/i,
  },
  {
    key: 'finance_cost',
    re: /\bfinance\s+costs?|\binterest\s+(?:expense|cost)s?\b/i,
  },
  {
    key: 'depreciation',
    re: /\bdepreciation\b|\bD\s*&\s*A\b/i,
  },
  {
    key: 'tax',
    re: /\b(?:tax\s+expense|income\s+tax|profit\s+before\s+tax)\b/i,
  },
  {
    key: 'operating_cash_flow',
    re: /\b(?:operating\s+cash\s+flow|cash\s+from\s+operations|OCF|CFADS)\b/i,
  },
  {
    key: 'leverage_ratio',
    re: /\bnet\s+debt\s*\/\s*(?:adjusted\s+)?EBITDA\b|\bleverage\s+(?:ratio|multiple)\b/i,
  },
  {
    key: 'cost_of_debt',
    re: /\b(?:cost\s+of\s+(?:project\s+)?debt|average\s+debt\s+cost)\b/i,
  },
  {
    key: 'capacity_by_segment',
    re: /\b(?:Power\s+Sales|RE\s+Services)[^\n]{0,50}\b\d[\d,.]*\s*(?:MW|GW)\b|\b\d[\d,.]*\s*(?:MW|GW)\b[^\n]{0,50}\b(?:Power\s+Sales|RE\s+Services)\b/i,
  },
]

/**
 * Snippet / evidence scan: which filing-table dimensions are still absent.
 */
export function assessFinanceTableGaps(
  evidence: string,
  opts?: { message?: string | null }
): FinanceTableGapAssessment {
  const t = (evidence ?? '').trim()
  const hasHeadlinePnL = financeEvidenceHasResultsCue(t)
  const gaps: FinanceTableGapKey[] = []
  for (const c of CHECKS) {
    if (!c.re.test(t)) gaps.push(c.key)
  }

  // Deepen when headline numbers exist but several disclosure tables do not —
  // this is exactly the CleanMax-class failure mode.
  const highImpactGaps = gaps.filter((g) =>
    [
      'segment_margin',
      'net_debt',
      'operating_cash_flow',
      'leverage_ratio',
      'capacity_by_segment',
    ].includes(g)
  )
  const authoritativePageAlreadyOpened =
    /PAGE FETCH\s*\([^)]*\)\s*\[(?:PDF|PDF-VISION|HTML)\]/i.test(t)
  const needsTableDeepen =
    hasHeadlinePnL &&
    (authoritativePageAlreadyOpened
      ? highImpactGaps.length >= 3
      : gaps.length >= 2 || highImpactGaps.length >= 1)
  const reason = !hasHeadlinePnL
    ? 'headline_pnl_missing'
    : needsTableDeepen
      ? `table_gaps:${gaps.slice(0, 5).join(',')}`
      : 'tables_ok_or_thin_ask'

  // Pure quote / "share price" asks: no IR table deepen even if evidence is P&L-shaped
  if (opts?.message && !messageNeedsFilingTableDeepen(opts.message)) {
    return {
      hasHeadlinePnL,
      gaps,
      needsTableDeepen: false,
      reason: 'not_filing_table_ask',
    }
  }

  return { hasHeadlinePnL, gaps, needsTableDeepen, reason }
}

/** Prompt one-liner: pack authority over hypotheses when tables are filled. */
export function formatFinanceTablesFirstRule(assessment?: FinanceTableGapAssessment | null): string {
  if (assessment?.needsTableDeepen) {
    return [
      'TABLES-FIRST RETRIEVAL: headline P&L is present but filing tables are incomplete',
      `(missing: ${assessment.gaps.join(', ')}). Prefer IR/results page text over hypothesising "unresolved".`,
      'After page deepen: if a metric still missing → not_retrieved (typed miss), never invent segment/NCI/debt rows.',
    ].join(' ')
  }
  return [
    'TABLES-FIRST: numbers and reconciliations only from FACT LEDGER / evidence tables.',
    'If segment margins, NCI/owners PAT, net debt, or capacity MW appear in the ledger — state them as verified;',
    'do not call them unresolved or invent alternate range narratives.',
  ].join(' ')
}
