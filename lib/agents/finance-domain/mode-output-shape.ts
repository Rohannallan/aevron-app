/**
 * Mode-shaped output contracts for Analyst (and peers) — same agent, different emphasis.
 */

import type { FinanceLivePack, FinanceMode } from './types'
import { buildFinanceThinPackShapeBlock } from './thin-pack'
import { buildFinanceShortThesisShapeBlock } from './os-injection'

export function buildFinanceModeOutputShapeBlock(
  mode: FinanceMode,
  opts?: { message?: string; pack?: FinanceLivePack | null }
): string {
  if (opts?.message) {
    const thin = buildFinanceThinPackShapeBlock(opts.pack ?? null, opts.message)
    if (thin) return thin
    const short = buildFinanceShortThesisShapeBlock(opts.pack ?? null, opts.message)
    if (short) return short
  }

  switch (mode) {
    case 'technical':
      return `FINANCE OUTPUT SHAPE — TECHNICAL
Lead with live price/as-of, structure (trend/range), support/resistance (or not established), invalidation.
Do not open with ROCE/valuation essays unless mixed mode was asked.
End with what would invalidate the setup.`
    case 'sector':
      return `FINANCE OUTPUT SHAPE — SECTOR
Define the sector, cycle snapshot, 3+ peers with one period-tagged metric each (or not_retrieved).
Who captures value = inference unless sourced.
Allocation call only if decision language present.`
    case 'verdict':
      return `FINANCE OUTPUT SHAPE — supports a decision
Sentence 1 = the answer (action and/or holding horizon). Then live anchors, one assumption, one falsifier.
No multi-name arc essays. No "pull the BSE filing yourself" closers. Gaps = not_retrieved.`
    case 'fundamental':
      return `FINANCE OUTPUT SHAPE — FUNDAMENTAL
P&L bridge and cash bridge separately; period-tagged multiples only if VALUATION COMPUTE allows; one-offs stripped; measure-next dual track (current business + proof point).
Q×4 and FY targets only as labeled scenarios. No forced BUY/SELL unless asked.
Prefer ledger-first short thesis when pack is complete.`
    default:
      return `FINANCE OUTPUT SHAPE — COMPANY
Business mix (what earns vs what is valued), live filings figures, peer/competitive context only from pack, management claims vs disclosure, graph delta.
Stretched/fair/at-₹ asks: follow VALUATION COMPUTE + LISTING FACT; labeled gaps; no hold/add/sell essay unless decision language.
No forced trade call unless asked. Prefer Verified snapshot → What changed → Means → Counter → Unknowns → Measure next → ≤2 connections.`
  }
}
