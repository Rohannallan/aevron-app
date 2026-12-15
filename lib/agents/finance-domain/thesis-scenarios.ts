/**
 * P2 — prior-session thesis tracking + labeled bull/base/bear scenarios (no free essay).
 */

import type { FinanceLivePack } from './types'
import { getFinanceCalc } from './calc-service'
import { parseMoneyCrore } from './compute-valuation'

export type FinanceThesisDelta = {
  metric: string
  prior: string | null
  current: string | null
  note: string
}

/** Diff material pack fields vs a prior session pack for the same entity. */
export function diffFinanceLivePacks(
  current: FinanceLivePack | null | undefined,
  prior: FinanceLivePack | null | undefined
): FinanceThesisDelta[] {
  if (!current || !prior) return []
  const keys = [
    'period',
    'revenue',
    'ebitda_or_op',
    'pat',
    'last_price',
    'market_cap',
    'ocf_fcf',
  ] as const
  const out: FinanceThesisDelta[] = []
  for (const key of keys) {
    const c = current.fields.find((f) => f.key === key)
    const p = prior.fields.find((f) => f.key === key)
    const cv = c?.status === 'filled' ? (c.value ?? null) : null
    const pv = p?.status === 'filled' ? (p.value ?? null) : null
    if (cv && pv && cv.trim() !== pv.trim()) {
      out.push({
        metric: key,
        prior: pv,
        current: cv,
        note: 'changed since prior pack',
      })
    } else if (cv && !pv) {
      out.push({
        metric: key,
        prior: null,
        current: cv,
        note: 'newly retrieved',
      })
    }
  }
  return out.slice(0, 8)
}

export function formatFinanceThesisDeltaBlock(
  deltas: FinanceThesisDelta[]
): string | null {
  if (!deltas.length) return null
  return [
    'THESIS DELTA vs prior session pack (what changed — do not invent older memory figures)',
    ...deltas.map(
      (d) =>
        `- ${d.metric}: ${d.prior ?? '—'} → ${d.current ?? '—'} (${d.note})`
    ),
  ].join('\n')
}

export type FinanceScenario = {
  name: 'bear' | 'base' | 'bull'
  assumptions: string[]
  margin_pct: number | null
  revenue_crore: number | null
  note: string
}

/**
 * Stored scenarios from pack math — not free-form essay scenarios.
 * Base = implied current margin; bear/bull = ±3pp labeled only.
 */
export function buildFinanceScenarioTable(
  pack: FinanceLivePack | null | undefined
): FinanceScenario[] {
  if (!pack) return []
  const margin = getFinanceCalc(pack, 'ebitda_margin_pct')
  const revF = pack.fields.find((f) => f.key === 'revenue')
  const rev = revF?.status === 'filled' ? parseMoneyCrore(revF.value) : null
  if (margin?.result == null) return []

  const base = margin.result
  return [
    {
      name: 'bear',
      assumptions: ['Margin −3pp from current pack calc', 'No multiple expansion'],
      margin_pct: base - 3,
      revenue_crore: rev,
      note: 'Labeled scenario only — not a forecast filing.',
    },
    {
      name: 'base',
      assumptions: ['Current pack-implied margin holds'],
      margin_pct: base,
      revenue_crore: rev,
      note: 'Base = calc ledger ebitda_margin_pct.',
    },
    {
      name: 'bull',
      assumptions: ['Margin +3pp from current pack calc', 'No invented peer re-rating'],
      margin_pct: base + 3,
      revenue_crore: rev,
      note: 'Labeled scenario only — not a forecast filing.',
    },
  ]
}

export function formatFinanceScenarioTableBlock(
  scenarios: FinanceScenario[]
): string | null {
  if (!scenarios.length) return null
  return [
    'BULL/BASE/BEAR (stored scenarios from calc ledger — not free essays)',
    ...scenarios.map(
      (s) =>
        `- ${s.name}: margin≈${s.margin_pct?.toFixed(1) ?? '?'}%` +
        (s.revenue_crore != null ? ` on rev ₹${s.revenue_crore} Cr` : '') +
        ` — ${s.assumptions.join('; ')} (${s.note})`
    ),
  ].join('\n')
}
