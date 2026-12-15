/**
 * OS-1 — project Stage A FinanceFact[] onto FinanceLiveField pack projection.
 * Fields remain the fast path for existing gates/header; facts are authority when set.
 */

import type {
  FinanceFact,
  FinanceLiveField,
  FinanceLiveFieldKey,
  FinanceLivePack,
  FinanceMode,
} from './types'
import { gapsFromFields } from './extract-live-fields'
import { financeFactValueCrore, findFinanceFactConflicts } from './fact-normalize'
import { financeFactAuthorityScore } from './fact-authority'

function filled(
  key: FinanceLiveFieldKey,
  value: string,
  opts?: { period?: string | null; source?: string | null }
): FinanceLiveField {
  return {
    key,
    status: 'filled',
    value: value.slice(0, 500),
    period: opts?.period ?? null,
    source: opts?.source ?? 'fact_ledger',
  }
}

function isInrCrore(f: FinanceFact): boolean {
  // Prefer INR crore for India names; bare crore with unknown currency still ok.
  // Foreign currencies never project as INR crore (Infosys $mn → ₹ crore bug).
  if (f.currency === 'USD' || f.currency === 'EUR' || f.currency === 'GBP') return false
  return financeFactValueCrore(f) != null
}

function displayAmount(f: FinanceFact): string {
  if (f.value == null) return f.raw_value?.slice(0, 80) ?? ''
  const crore = financeFactValueCrore(f)
  if (crore != null) {
    return `₹${Number(crore.toFixed(3))} crore`
  }
  if (f.unit === 'million' && f.currency === 'USD') {
    return `$${f.value} million`
  }
  return `${f.value}${f.unit !== 'unknown' ? ' ' + f.unit : ''}`
}

function pickPrimary(
  facts: FinanceFact[],
  metric: FinanceFact['metric'] | FinanceFact['metric'][],
  opts?: { preferScope?: 'consolidated' | 'standalone'; excludePrior?: boolean }
): FinanceFact | null {
  const metrics = Array.isArray(metric) ? metric : [metric]
  let pool = facts.filter((f) => metrics.includes(f.metric) && f.value != null)
  const conflicted = new Set(findFinanceFactConflicts(pool).flatMap((c) => c.facts))
  pool = pool.filter((f) => !conflicted.has(f))
  // Group pack fields must never be populated from a segment row merely because
  // it appeared first in a presentation table.
  const groupScoped = pool.filter(
    (f) => f.scope !== 'segment' && f.scope !== 'project' && f.segment === 'group'
  )
  if (groupScoped.length) pool = groupScoped
  if (opts?.excludePrior !== false) {
    pool = pool.filter((f) => !/\(prior\)/i.test(f.label))
  }
  if (opts?.preferScope) {
    const scoped = pool.filter((f) => f.scope === opts.preferScope)
    if (scoped.length) pool = scoped
  }
  // Prefer INR crore for group P&L projection (avoid Infosys USD millions as crore)
  const inr = pool.filter(isInrCrore)
  if (inr.length) pool = inr
  return (
    [...pool].sort((a, b) => {
      const score = (f: FinanceFact) =>
        financeFactAuthorityScore(f) * 10 +
        (f.scope === 'consolidated' ? 2 : 0) +
        (f.period_type === 'quarterly' ? 4 : f.period_type === 'annual' ? 1 : 0) +
        (f.metric === 'adjusted_ebitda' ? 2 : 0) +
        (f.measurement_basis === 'guidance' ? -10 : 0) +
        (f.measurement_basis === 'annualized_run_rate' ? -4 : 0)
      return score(b) - score(a)
    })[0] ?? null
  )
}

function pickPrior(
  facts: FinanceFact[],
  metric: FinanceFact['metric'] | FinanceFact['metric'][]
): FinanceFact | null {
  const metrics = Array.isArray(metric) ? metric : [metric]
  const pool = facts.filter(
    (f) =>
      metrics.includes(f.metric) &&
      f.value != null &&
      (/\(prior\)/i.test(f.label) || f.period != null)
  )
  // If primary and prior same metric different period, take later entry with prior label
  const labeled = pool.filter((f) => /\(prior\)/i.test(f.label))
  if (labeled.length) return labeled[0]
  // Dual same metric different periods
  const byPeriod = new Map<string, FinanceFact>()
  for (const f of facts.filter((x) => metrics.includes(x.metric) && x.value != null)) {
    const k = f.period ?? '?'
    if (!byPeriod.has(k)) byPeriod.set(k, f)
  }
  if (byPeriod.size >= 2) {
    const entries = [...byPeriod.values()]
    return entries[entries.length - 1] ?? null
  }
  return null
}

/**
 * Merge fact ledger into existing field list (facts win on P&L when confident).
 */
export function projectFinanceFactsToFields(
  fields: FinanceLiveField[],
  facts: FinanceFact[]
): FinanceLiveField[] {
  if (!facts.length) return fields
  const byKey = new Map(fields.map((f) => [f.key, f]))

  const upsert = (f: FinanceLiveField) => {
    byKey.set(f.key, f)
  }

  const rev = pickPrimary(facts, 'revenue')
  if (rev && isInrCrore(rev)) {
    upsert(
      filled('revenue', displayAmount(rev), {
        period: rev.period,
        source: `fact:${rev.source_quality}`,
      })
    )
  }

  const revP = pickPrior(facts, 'revenue')
  if (revP && isInrCrore(revP) && revP !== rev) {
    upsert(
      filled('revenue_prior', displayAmount(revP), {
        period: revP.period,
        source: `fact:${revP.source_quality}`,
      })
    )
  }

  const ebitda = pickPrimary(facts, ['adjusted_ebitda', 'ebitda', 'operating_profit'])
  if (ebitda && isInrCrore(ebitda)) {
    upsert(
      filled('ebitda_or_op', displayAmount(ebitda), {
        period: ebitda.period,
        source: `fact:${ebitda.source_quality}`,
      })
    )
  }

  const ebitdaP = pickPrior(facts, ['adjusted_ebitda', 'ebitda'])
  if (ebitdaP && isInrCrore(ebitdaP) && ebitdaP !== ebitda) {
    upsert(
      filled('ebitda_or_op_prior', displayAmount(ebitdaP), {
        period: ebitdaP.period,
        source: `fact:${ebitdaP.source_quality}`,
      })
    )
  }

  // Prefer consolidated PAT for pack field; note standalone + NCI reconciliation
  const patConsol = pickPrimary(facts, 'pat', { preferScope: 'consolidated' })
  const patStand = facts.find(
    (f) => f.metric === 'pat' && f.scope === 'standalone' && f.value != null
  )
  const patOwners = pickPrimary(facts, 'pat_owners')
  const patNci = pickPrimary(facts, 'pat_nci')
  if (patConsol && isInrCrore(patConsol)) {
    let val = displayAmount(patConsol)
    if (patOwners && isInrCrore(patOwners) && patNci && isInrCrore(patNci)) {
      val = `${val} consol (owners ${displayAmount(patOwners)} + NCI ${displayAmount(patNci)} — verified reconciliation, not an unresolved range)`
    } else if (patStand && isInrCrore(patStand) && patStand.value !== patConsol.value) {
      val = `${val} consol; standalone ${displayAmount(patStand)} (eliminations + SPV D&A/interest — not mysterious; request elimination bridge if needed)`
    }
    upsert(
      filled('pat', val, {
        period: patConsol.period,
        source: `fact:${patConsol.source_quality}`,
      })
    )
  } else if (patStand && isInrCrore(patStand)) {
    upsert(
      filled('pat', `${displayAmount(patStand)} (standalone)`, {
        period: patStand.period,
        source: `fact:${patStand.source_quality}`,
      })
    )
  }

  // Segment margins + revenues → business_mix (mix effect, not "unresolved")
  const segMargins = facts.filter(
    (f) => f.metric === 'ebitda_margin' && f.segment !== 'group' && f.value != null
  )
  const segRevs = facts.filter(
    (f) => (f.metric === 'revenue' || f.metric === 'segment_revenue') && f.segment !== 'group' && f.value != null
  )
  if (segMargins.length || segRevs.length) {
    const bits: string[] = []
    for (const m of segMargins.slice(0, 8)) {
      bits.push(`${m.segment} EBITDA margin ${m.value}%${m.period ? ` (${m.period})` : ''}`)
    }
    for (const r of segRevs.slice(0, 6)) {
      if (isInrCrore(r)) bits.push(`${r.segment} rev ${displayAmount(r)}${/\(prior\)/i.test(r.label) ? ' prior' : ''}`)
    }
    if (bits.length) {
      upsert(
        filled(
          'business_mix',
          bits.join('; ').slice(0, 500) +
            (segMargins.length >= 2
              ? ' — segment margins disclosed: do NOT call mix "unresolved"; prefer mix-effect conclusion when low-margin segment share rises'
              : ''),
          { source: 'fact:segment_tables' }
        )
      )
    }
  }

  const ocf = pickPrimary(facts, 'ocf')
  const fcf = pickPrimary(facts, 'fcf')
  if ((ocf && isInrCrore(ocf)) || (fcf && isInrCrore(fcf))) {
    const bits: string[] = []
    if (ocf && isInrCrore(ocf)) bits.push(`OCF ${displayAmount(ocf)}`)
    if (fcf && isInrCrore(fcf)) bits.push(`FCF ${displayAmount(fcf)}`)
    upsert(
      filled('ocf_fcf', bits.join(' | '), {
        period: ocf?.period ?? fcf?.period,
        source: 'fact:ledger',
      })
    )
  }

  // Net debt from filing when present (issued gross NCD stays separate)
  const netDebtFact = pickPrimary(facts, 'net_debt')
  if (netDebtFact && isInrCrore(netDebtFact)) {
    upsert(
      filled('net_debt', displayAmount(netDebtFact), {
        period: netDebtFact.period,
        source: `fact:${netDebtFact.source_quality}`,
      })
    )
  }

  // NCD: never write as net_debt unless issued; record in source_notes style via one_offs / notes
  const ncd = facts.find((f) => f.metric === 'ncd_facility')
  if (ncd) {
    const status = ncd.corporate_action_status ?? 'unknown'
    const note = `NCD ${displayAmount(ncd)} status=${status} (not automatic net_debt)`
    const existing = byKey.get('one_offs')
    if (!existing || existing.status !== 'filled') {
      upsert(filled('one_offs', note, { period: ncd.period, source: 'fact:corporate_action' }))
    } else if (existing.status === 'filled') {
      upsert(
        filled('one_offs', `${existing.value}; ${note}`.slice(0, 500), {
          period: ncd.period,
          source: 'fact:corporate_action',
        })
      )
    }
    if (status === 'issued' && ncd.value != null && isInrCrore(ncd)) {
      const nd = byKey.get('net_debt')
      if (!nd || nd.status !== 'filled') {
        upsert(
          filled('net_debt', `gross debt +NCD issued ${displayAmount(ncd)} (check refinancing)`, {
            period: ncd.period,
            source: 'fact:issued_only',
          })
        )
      }
    }
  }

  // Debt productivity notes in one_offs / management_vs_disclosure style via business notes
  const cod = facts.find((f) => f.metric === 'cost_of_debt' && f.value != null)
  const roic = facts.find((f) => f.metric === 'roic' && f.value != null)
  if (cod || roic) {
    const bits: string[] = []
    if (cod) bits.push(`cost of project debt ~${cod.value}%`)
    if (roic) bits.push(`indicative asset ROIC ~${roic.value}%`)
    if (cod && roic && cod.value != null && roic.value != null) {
      bits.push(`indicative spread ~${(roic.value - cod.value).toFixed(1)}pp (ROIC−debt cost; not equity IRR)`)
    }
    const existing = byKey.get('management_vs_disclosure')
    if (!existing || existing.status !== 'filled') {
      upsert(
        filled('management_vs_disclosure', bits.join('; '), {
          source: 'fact:unit_econ',
        })
      )
    }
  }

  // Period field from best primary
  const periodFact = rev ?? ebitda ?? patConsol
  if (periodFact?.period) {
    const p = byKey.get('period')
    if (!p || p.status !== 'filled') {
      upsert(filled('period', periodFact.period, { source: 'fact:ledger' }))
    }
  }

  return [...byKey.values()]
}

/** Attach facts to pack and reproject fields + gaps. */
export function attachFinanceFactsToPack(
  pack: FinanceLivePack,
  facts: FinanceFact[],
  mode: FinanceMode
): FinanceLivePack {
  if (!facts.length) return { ...pack, facts: pack.facts ?? [] }
  const fields = projectFinanceFactsToFields(pack.fields, facts)
  const gaps = gapsFromFields(fields).filter((k) => k !== 'graph_prior')
  return {
    ...pack,
    mode,
    fields,
    facts: [...(pack.facts ?? []), ...facts],
    gaps,
  }
}
