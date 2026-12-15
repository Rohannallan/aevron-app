/**
 * PR4 — thin pack forces short shape (no TA/decision essays on empty evidence).
 */

import type { FinanceLivePack } from './types'
import { financePackHasResultsFigures } from './results-fetch'
import { isDecisionAsk, isAnalysisAsk } from './claim-contract'
import { messageNeedsValuationSearch } from './multi-pass-search'
import { isFinanceCodeOrMethodologyAsk } from './mode-intent'

function fieldFilled(
  pack: FinanceLivePack | null | undefined,
  key: string
): boolean {
  const f = pack?.fields.find((x) => x.key === key)
  return f?.status === 'filled' && Boolean(f.value?.trim())
}

export function financePackHasUsableQuote(
  pack: FinanceLivePack | null | undefined
): boolean {
  if (!pack) return false
  const f = pack.fields.find((x) => x.key === 'last_price')
  if (f?.status !== 'filled' || !f.value?.trim()) return false
  // Market or user-stated marks both count as a usable spot for short answers
  return f.source === 'market' || f.source === 'user_stated' || f.source === 'pack'
}

/**
 * Decision / valuation / analysis asks with missing quote or P&L must stay short.
 */
export function isFinancePackThinForAsk(
  pack: FinanceLivePack | null | undefined,
  message: string
): boolean {
  // Code / methodology never uses the thin-pack quote essay shape.
  if (isFinanceCodeOrMethodologyAsk(message)) return false

  const decisionLike =
    isDecisionAsk(message) ||
    messageNeedsValuationSearch(message) ||
    /\b(should\s+i\s+\w+|accumulate|trim|exit|add\s+more)\b/i.test(message)
  const taLike =
    /\b(support|resistance|technical|entry|invalidation|52-?week)\b/i.test(message)
  const needsDepth = decisionLike || isAnalysisAsk(message) || taLike
  if (!needsDepth) return false

  const quoteOk = financePackHasUsableQuote(pack)
  const pnlOk = financePackHasResultsFigures(pack)

  if (decisionLike) {
    return !quoteOk || !pnlOk
  }
  if (taLike) {
    return !quoteOk
  }
  // Analysis without decision language — thin if both quote and P&L empty
  return !quoteOk && !pnlOk
}

/** Compact filled/gap lines for the forced short reply. */
export function formatFinanceThinPackSummary(
  pack: FinanceLivePack | null | undefined
): string {
  if (!pack) return 'Pack: empty (not_retrieved)'
  const keys = [
    'listing_status',
    'ticker',
    'last_price',
    'period',
    'revenue',
    'ebitda_or_op',
    'pat',
    'ocf_fcf',
  ] as const
  const filled: string[] = []
  const gaps: string[] = []
  for (const key of keys) {
    const f = pack.fields.find((x) => x.key === key)
    if (f?.status === 'filled' && f.value?.trim()) {
      filled.push(`${key}=${f.value.trim().slice(0, 60)}`)
    } else {
      gaps.push(key)
    }
  }
  return [
    filled.length ? `Filled: ${filled.join(' · ')}` : 'Filled: (none)',
    gaps.length ? `Gaps (not_retrieved): ${gaps.join(', ')}` : 'Gaps: none',
  ].join('\n')
}

export function buildFinanceThinPackShapeBlock(
  pack: FinanceLivePack | null | undefined,
  message: string
): string | null {
  if (!isFinancePackThinForAsk(pack, message)) return null
  return [
    'FINANCE OUTPUT SHAPE — THIN PACK (mandatory; overrides longer mode shapes)',
    'Live pack is incomplete for a precise decision/TA/valuation essay.',
    'Reply MUST be short (≤12 sentences / ~180 words):',
    '1) Sentence 1: cannot give a precise accumulate / S-R / hold-sell band from this pack.',
    '2) What IS in the pack (bullet or one tight table) — period-tagged only.',
    '3) Gaps as not_retrieved (retrieval gap — never "unpublished" / "pull BSE yourself").',
    '4) Forbidden: fake TA from 52w range, invented ₹ entry bands, "cheap vs history", peer multiples not in pack, long hold essays.',
    '5) Optional one line: what evidence would unlock a fuller call.',
    'Stop after that.',
    '',
    formatFinanceThinPackSummary(pack),
  ].join('\n')
}

/** Cap tokens when thin-pack shape is forced. */
export function thinPackExplorerTokenCap(maxTokens: number): number {
  return Math.min(maxTokens, 1400)
}

export function packChipSummary(pack: FinanceLivePack | null | undefined): string {
  const quote = financePackHasUsableQuote(pack) ? 'Quote ✓' : 'Quote ✗'
  const results = financePackHasResultsFigures(pack) ? 'Results ✓' : 'Results ✗'
  const period = fieldFilled(pack, 'period')
    ? pack!.fields.find((f) => f.key === 'period')!.value!.trim().slice(0, 24)
    : null
  return period ? `${quote} · ${results} · ${period}` : `${quote} · ${results}`
}
