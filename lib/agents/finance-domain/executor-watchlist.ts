/**
 * Executor finance watchlist — derived from live pack gaps + verdict falsifiers.
 */

import type { FinanceLivePack } from './types'
import type { FinanceVerdict } from './types'

export function buildFinanceExecutorWatchlistBlock(
  pack: FinanceLivePack | null,
  verdict?: FinanceVerdict | null
): string {
  const lines: string[] = [
    'FINANCE EXECUTOR WATCHLIST (act on these — first actions today)',
  ]

  if (verdict) {
    lines.push(`- Proof point: ${verdict.next_proof_point || '—'}`)
    lines.push(`- Falsifier to monitor: ${verdict.falsifier || '—'}`)
    lines.push(`- Do not do: ${verdict.do_not_do || '—'}`)
  }

  if (pack?.gaps?.length) {
    lines.push('- Fill live gaps (retrieve or mark not_disclosed):')
    for (const g of pack.gaps.slice(0, 8)) {
      lines.push(`  • ${g}`)
    }
  }

  if (pack?.fields?.length) {
    const thin = pack.fields.filter((f) => f.status === 'not_retrieved').slice(0, 5)
    if (thin.length && !pack.gaps.length) {
      lines.push('- Still not_retrieved:')
      thin.forEach((f) => lines.push(`  • ${f.key}`))
    }
  }

  if (lines.length === 1) {
    lines.push('- Pull latest filing/earnings note for the focal name and update the live pack.')
  }

  return lines.join('\n')
}
