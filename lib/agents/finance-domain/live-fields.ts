/**
 * Minimum live fields required per finance mode.
 */

import type { FinanceLiveFieldKey, FinanceMode } from './types'

const SHARED: FinanceLiveFieldKey[] = [
  'as_of',
  'entity',
  'period',
  'source_notes',
  'graph_prior',
]

const VALUATION_EXTRA: FinanceLiveFieldKey[] = [
  'listing_status',
  'ticker',
  'last_price',
  'market_cap',
  'shares_outstanding',
  'net_debt',
]

const BY_MODE: Record<FinanceMode, FinanceLiveFieldKey[]> = {
  fundamental: [
    ...SHARED,
    'revenue',
    'ebitda_or_op',
    'pat',
    'ocf_fcf',
    'valuation_anchor',
    'one_offs',
  ],
  company: [
    ...SHARED,
    'revenue',
    'ebitda_or_op',
    'pat',
    'ocf_fcf',
    'valuation_anchor',
    'business_mix',
    'peers',
    'management_vs_disclosure',
  ],
  sector: [...SHARED, 'sector_definition', 'cycle_snapshot', 'peers'],
  technical: [
    ...SHARED,
    'last_price',
    'session_change',
    'structure',
    'support_resistance',
    'invalidation',
  ],
  verdict: [...SHARED, 'verdict_anchors'],
}

export function requiredLiveFieldsForMode(
  mode: FinanceMode,
  opts?: { valuationAsk?: boolean }
): FinanceLiveFieldKey[] {
  const base = BY_MODE[mode]
  if (!opts?.valuationAsk) return base
  const extras = VALUATION_EXTRA.filter((k) => !base.includes(k))
  return [...base, ...extras]
}

export function formatLiveFieldChecklist(
  mode: FinanceMode,
  opts?: { valuationAsk?: boolean }
): string {
  const keys = requiredLiveFieldsForMode(mode, opts)
  return [
    `FINANCE LIVE FIELD CHECKLIST (mode=${mode}) — fill from web/filings or mark not_retrieved/not_disclosed. Never invent.`,
    ...keys.map((k) => `- ${k}`),
  ].join('\n')
}
