/**
 * P1.6 / contradiction adjudication — light period/scope/framework align.
 */

import type { FinanceLivePack } from './types'

export type ContradictionFinding = {
  code: 'period' | 'scope' | 'framework' | 'impossible_claim'
  message: string
  resolution: string
}

/**
 * Detect pack-internal contradictions before interpretation.
 */
export function adjudicateFinanceContradictions(
  pack: FinanceLivePack | null | undefined
): ContradictionFinding[] {
  if (!pack) return []
  const out: ContradictionFinding[] = []
  const rev = pack.fields.find((f) => f.key === 'revenue')
  const ebitda = pack.fields.find((f) => f.key === 'ebitda_or_op')
  if (
    rev?.status === 'filled' &&
    ebitda?.status === 'filled' &&
    rev.period &&
    ebitda.period &&
    rev.period.replace(/\s+/g, '').toUpperCase() !==
      ebitda.period.replace(/\s+/g, '').toUpperCase()
  ) {
    out.push({
      code: 'period',
      message: `Revenue period ${rev.period} vs EBITDA ${ebitda.period}`,
      resolution: 'Align on the primary period for ratios or present two separate period-tagged bridges.',
    })
  }

  const pats = (pack.facts ?? []).filter((f) => f.metric === 'pat')
  if (
    pats.some((f) => f.scope === 'standalone') &&
    pats.some((f) => f.scope === 'consolidated')
  ) {
    out.push({
      code: 'scope',
      message: 'Both standalone and consolidated PAT present',
      resolution: 'Prefer consol for group; always label standalone separately; never mix without bridge.',
    })
  }

  // Impossible: margin 100%+ with positive rev/EBITDA mismatch encoded elsewhere
  const calc = pack.calcs?.find((c) => c.metric === 'ebitda_margin_pct')
  if (calc?.result != null && Math.abs(calc.result) > 150) {
    out.push({
      code: 'impossible_claim',
      message: `Calc margin ${calc.result.toFixed(1)}% is absurd`,
      resolution: 'Refuse ratio claims until unit/period integrity restored — never invent a valuation framework fix.',
    })
  }

  return out
}

export function formatContradictionAdjudicationBlock(
  findings: ContradictionFinding[]
): string | null {
  if (!findings.length) return null
  return [
    'CONTRADICTION ADJUDICATION',
    ...findings.map((f) => `- [${f.code}] ${f.message} → ${f.resolution}`),
    'Ban: “arithmetically impossible under any valuation framework” without a built model — refuse instead.',
  ].join('\n')
}
