/**
 * OS-1 Stage B — deterministic calculation ledger from live pack facts/fields.
 * Models and gates should prefer stored formulas over re-parsing prose.
 */

import type { FinanceCalcResult, FinanceFact, FinanceLivePack } from './types'
import {
  computeImpliedEbitdaMargin,
  computeMarginDeltaPp,
  computePriorEbitdaMargin,
} from './arithmetic-contract'
import { computeValuationSnapshot, parseMoneyCrore } from './compute-valuation'
import { financeFactValueCrore, findFinanceFactConflicts } from './fact-normalize'
import { findSecondaryFinanceFactVariances, selectAuthoritativeFinanceFact } from './fact-authority'

function num(v: number | null | undefined): number | null {
  return v != null && Number.isFinite(v) ? v : null
}

function growthPct(current: number, prior: number): number | null {
  if (!(prior > 0) || !Number.isFinite(current)) return null
  return ((current - prior) / prior) * 100
}

function factsCompatible(
  left: FinanceFact,
  right: FinanceFact,
  opts?: { allowDifferentPeriods?: boolean }
): { ok: boolean; refused?: string } {
  if (left.entity && right.entity && left.entity !== right.entity) {
    return { ok: false, refused: 'entity_mismatch' }
  }
  if (left.currency !== right.currency) {
    return { ok: false, refused: 'currency_mismatch' }
  }
  if (left.unit !== right.unit) {
    return { ok: false, refused: 'unit_mismatch' }
  }
  if (
    left.scope !== 'unknown' &&
    right.scope !== 'unknown' &&
    left.scope !== right.scope
  ) {
    return { ok: false, refused: 'scope_mismatch' }
  }
  if (
    !opts?.allowDifferentPeriods &&
    left.period &&
    right.period &&
    left.period !== right.period
  ) {
    return { ok: false, refused: 'period_mismatch' }
  }
  return { ok: true }
}

function factIds(...facts: Array<FinanceFact | null | undefined>): string[] {
  return facts.flatMap((f) => (f?.fact_id ? [f.fact_id] : []))
}

function normalizedSegment(value: string): string {
  return value.toLowerCase().replace(/^re\s+/, '').replace(/[^a-z0-9]+/g, ' ').trim()
}

/**
 * Build the Stage B calc ledger for a pack (empty when inputs missing).
 */
export function buildFinanceCalcLedger(pack: FinanceLivePack): FinanceCalcResult[] {
  const calcs: FinanceCalcResult[] = []
  const conflicts = findFinanceFactConflicts(pack.facts ?? [])
  for (const conflict of conflicts) {
    calcs.push({
      metric: `fact_conflict:${conflict.metric}`,
      formula: 'materially different canonical values for same metric/period/scope/basis',
      inputs: Object.fromEntries(conflict.facts.map((f, i) => [`fact_${i + 1}`, `${financeFactValueCrore(f)} crore (${f.period ?? '?'}/${f.scope}/${f.accounting_type})`])),
      result: null,
      display: `CONFLICT: ${conflict.metric} has incompatible source values; quarantine metric until adjudicated`,
      refused: 'material_fact_conflict',
    })
  }
  for (const variance of findSecondaryFinanceFactVariances(pack.facts ?? [])) {
    calcs.push({ metric: `secondary_source_variance:${variance.authoritative.metric}`, formula: 'secondary canonical value / authoritative canonical value - 1', inputs: { authoritative_source: variance.authoritative.source_quality, authoritative_crore: financeFactValueCrore(variance.authoritative), secondary_source: variance.secondary.source_quality, secondary_crore: financeFactValueCrore(variance.secondary) }, result: variance.variance_pct, display: `Secondary ${variance.secondary.source_quality} ${variance.authoritative.metric} differs from authoritative ${variance.authoritative.source_quality} by ${variance.variance_pct.toFixed(1)}%; primary value remains authoritative.` })
  }
  const revF = pack.fields.find((f) => f.key === 'revenue')
  const ebitdaF = pack.fields.find((f) => f.key === 'ebitda_or_op')
  const revP = pack.fields.find((f) => f.key === 'revenue_prior')
  const ebitdaP = pack.fields.find((f) => f.key === 'ebitda_or_op_prior')
  const mcapF = pack.fields.find((f) => f.key === 'market_cap')
  const priceF = pack.fields.find((f) => f.key === 'last_price')

  const rev = revF?.status === 'filled' ? parseMoneyCrore(revF.value) : null
  const ebitda = ebitdaF?.status === 'filled' ? parseMoneyCrore(ebitdaF.value) : null
  const revPrior = revP?.status === 'filled' ? parseMoneyCrore(revP.value) : null
  const ebitdaPrior =
    ebitdaP?.status === 'filled' ? parseMoneyCrore(ebitdaP.value) : null

  const implied = computeImpliedEbitdaMargin(pack)
  if (implied) {
    calcs.push({
      metric: 'ebitda_margin_pct',
      formula: 'ebitda / revenue * 100',
      inputs: {
        revenue_crore: implied.revenueCrore,
        ebitda_crore: implied.ebitdaCrore,
        period: implied.periodLabel,
      },
      result: implied.marginPct,
      display: `EBITDA margin ≈ ${implied.marginPct.toFixed(1)}% (${implied.ebitdaCrore}/${implied.revenueCrore} crore${
        implied.periodLabel ? `; ${implied.periodLabel}` : ''
      })`,
    })
  } else if (rev != null || ebitda != null) {
    calcs.push({
      metric: 'ebitda_margin_pct',
      formula: 'ebitda / revenue * 100',
      inputs: { revenue_crore: rev, ebitda_crore: ebitda },
      result: null,
      display: 'EBITDA margin: refused — need both revenue and EBITDA in same unit/period',
      refused: 'missing_revenue_or_ebitda',
    })
  }
  const disclosedMargin = selectAuthoritativeFinanceFact((pack.facts ?? []).filter((f) => f.metric === 'ebitda_margin' && f.segment === 'group' && f.value != null))
  if (disclosedMargin?.value != null) {
    calcs.push({ metric: 'ebitda_margin_disclosed_pct', formula: 'company/source-disclosed margin; denominator retained from source', inputs: { disclosed_margin_pct: disclosedMargin.value, source: disclosedMargin.source_quality, numerator_metric: disclosedMargin.numerator_metric ?? null, denominator_metric: disclosedMargin.denominator_metric ?? null }, result: disclosedMargin.value, display: `Disclosed EBITDA margin = ${disclosedMargin.value.toFixed(1)}% (${disclosedMargin.source_quality}; denominator ${disclosedMargin.denominator_metric ?? 'not explicit'})`, source_fact_ids: factIds(disclosedMargin), period: disclosedMargin.period, scope: disclosedMargin.scope, measurement_basis: disclosedMargin.measurement_basis })
    if (implied && Math.abs(implied.marginPct - disclosedMargin.value) > 2) calcs.push({ metric: 'ebitda_margin_definition_gap_pp', formula: 'recomputed adjusted EBITDA/revenue margin - disclosed margin', inputs: { recomputed_margin_pct: implied.marginPct, disclosed_margin_pct: disclosedMargin.value }, result: implied.marginPct - disclosedMargin.value, display: `Margin-definition discrepancy: recomputed ${implied.marginPct.toFixed(1)}% vs disclosed ${disclosedMargin.value.toFixed(1)}% (${(implied.marginPct - disclosedMargin.value).toFixed(1)}pp); do not call either the other without reconciling denominators.` })
  }

  const prior = computePriorEbitdaMargin(pack)
  if (prior) {
    calcs.push({
      metric: 'ebitda_margin_prior_pct',
      formula: 'ebitda_prior / revenue_prior * 100',
      inputs: {
        revenue_prior_crore: prior.revenueCrore,
        ebitda_prior_crore: prior.ebitdaCrore,
        period: prior.periodLabel,
      },
      result: prior.marginPct,
      display: `Prior EBITDA margin ≈ ${prior.marginPct.toFixed(1)}%`,
    })
  }

  const delta = computeMarginDeltaPp(pack)
  if (delta) {
    calcs.push({
      metric: 'ebitda_margin_delta_pp',
      formula: 'current_margin_pct - prior_margin_pct',
      inputs: {
        current_margin_pct: delta.current.marginPct,
        prior_margin_pct: delta.prior.marginPct,
      },
      result: delta.deltaPp,
      display: `Δpp ≈ ${delta.deltaPp >= 0 ? '+' : ''}${delta.deltaPp.toFixed(1)} (pack-computed; do not invent bare pp)`,
    })
  } else if (implied) {
    calcs.push({
      metric: 'ebitda_margin_delta_pp',
      formula: 'current_margin_pct - prior_margin_pct',
      inputs: { revenue_prior_crore: revPrior, ebitda_prior_crore: ebitdaPrior },
      result: null,
      display: 'Δpp: refused — prior revenue/EBITDA not in pack (fail-closed bare pp claims)',
      refused: 'missing_prior_pl',
    })
  }

  if (num(rev) != null && num(revPrior) != null) {
    const g = growthPct(rev!, revPrior!)
    if (g != null) {
      calcs.push({
        metric: 'revenue_yoy_pct',
        formula: '(revenue - revenue_prior) / revenue_prior * 100',
        inputs: { revenue_crore: rev, revenue_prior_crore: revPrior },
        result: g,
        display: `Revenue YoY ≈ ${g >= 0 ? '+' : ''}${g.toFixed(1)}%`,
      })
    }
  }

  if (num(ebitda) != null && num(ebitdaPrior) != null) {
    const g = growthPct(ebitda!, ebitdaPrior!)
    if (g != null) {
      calcs.push({
        metric: 'ebitda_yoy_pct',
        formula: '(ebitda - ebitda_prior) / ebitda_prior * 100',
        inputs: { ebitda_crore: ebitda, ebitda_prior_crore: ebitdaPrior },
        result: g,
        display: `EBITDA YoY ≈ ${g >= 0 ? '+' : ''}${g.toFixed(1)}%`,
      })
    }
  }

  const ownerFacts = (pack.facts ?? []).filter((f) => f.metric === 'pat_owners' && financeFactValueCrore(f) != null)
  const ownerAnnual = ownerFacts.find((f) => f.period_type === 'annual')
  const ownerQuarterly = ownerFacts.filter((f) => f.period_type === 'quarterly')
  const ownerCurrent = ownerQuarterly.find((f) => !/prior|FY26/i.test(f.label)) ?? ownerQuarterly[0]
  const ownerPrior = ownerQuarterly.find((f) => /prior|FY26/i.test(f.label)) ?? ownerQuarterly[1]
  if (ownerAnnual && ownerCurrent && ownerPrior) {
    const annual = financeFactValueCrore(ownerAnnual)!
    const current = financeFactValueCrore(ownerCurrent)!
    const priorQ = financeFactValueCrore(ownerPrior)!
    const ttm = annual + current - priorQ
    calcs.push({ metric: 'ttm_pat_attributable_to_owners_crore', formula: 'FY owner PAT + current quarter owner PAT - prior-year comparable quarter owner PAT', inputs: { annual_owner_pat_crore: annual, current_quarter_owner_pat_crore: current, prior_comparable_quarter_owner_pat_crore: priorQ }, result: ttm, display: `TTM PAT attributable to owners ≈ ₹${ttm.toFixed(2)} crore`, source_fact_ids: factIds(ownerAnnual, ownerCurrent, ownerPrior), scope: 'consolidated', measurement_basis: 'reported' })
    const currentMcap = mcapF?.status === 'filled' ? parseMoneyCrore(mcapF.value) : null
    calcs.push({ metric: 'price_to_ttm_owner_earnings_x', formula: 'market_cap_crore / TTM_PAT_attributable_to_owners_crore', inputs: { market_cap_crore: currentMcap, ttm_owner_pat_crore: ttm }, result: currentMcap != null && ttm > 0 ? currentMcap / ttm : null, display: currentMcap != null && ttm > 0 ? `P/E on TTM owner earnings ≈ ${(currentMcap / ttm).toFixed(1)}×` : 'P/E refused — compatible market cap or positive TTM owner PAT missing', refused: currentMcap != null && ttm > 0 ? undefined : 'pe_inputs_incomplete' })
  }

  const patOwnersCurrent = ownerCurrent ? financeFactValueCrore(ownerCurrent) : null
  const nciCurrent = (pack.facts ?? []).find((f) => f.metric === 'pat_nci' && f.period_type === 'quarterly')
  const totalPatCurrent = (pack.facts ?? []).find((f) => f.metric === 'pat' && f.scope === 'consolidated' && f.period_type === 'quarterly')
  if (patOwnersCurrent != null && nciCurrent && totalPatCurrent) {
    const nci = financeFactValueCrore(nciCurrent)
    const total = financeFactValueCrore(totalPatCurrent)
    if (nci != null && total != null) calcs.push({ metric: 'pat_owner_nci_reconciliation_difference_crore', formula: 'owner_PAT + NCI - total_PAT', inputs: { owner_pat_crore: patOwnersCurrent, nci_crore: nci, total_pat_crore: total }, result: patOwnersCurrent + nci - total, display: `PAT reconciliation difference ≈ ₹${(patOwnersCurrent + nci - total).toFixed(2)} crore`, source_fact_ids: factIds(ownerCurrent, nciCurrent, totalPatCurrent), scope: 'consolidated', measurement_basis: 'reported' })
  }

  // Quarterly run-rate (labeled only) — when period looks like Q
  const period = revF?.period ?? ebitdaF?.period ?? null
  if (ebitda != null && period && /^Q[1-4]/i.test(period)) {
    const run = ebitda * 4
    calcs.push({
      metric: 'ebitda_annualized_run_rate_crore',
      formula: 'quarterly_ebitda * 4',
      inputs: { ebitda_crore: ebitda, period },
      result: run,
      display: `EBITDA annualized run-rate ≈ ₹${run.toFixed(0)} crore (Q×4 labeled run-rate only — not TTM)`,
    })
  }
  const disclosedLeverage = selectAuthoritativeFinanceFact((pack.facts ?? []).filter((f) => f.metric === 'net_debt_ebitda' && f.value != null))
  const authoritativeNetDebt = selectAuthoritativeFinanceFact((pack.facts ?? []).filter((f) => f.metric === 'net_debt' && financeFactValueCrore(f) != null))
  if (disclosedLeverage?.value != null) calcs.push({ metric: 'net_debt_ebitda_disclosed_x', formula: 'company-disclosed ratio; denominator definition preserved', inputs: { disclosed_ratio_x: disclosedLeverage.value, source: disclosedLeverage.source_quality, period: disclosedLeverage.period }, result: disclosedLeverage.value, display: `Disclosed net debt/EBITDA = ${disclosedLeverage.value.toFixed(2)}×; do not combine with a reconstructed denominator.` })
  if (authoritativeNetDebt && ebitda != null && period && /^Q[1-4]/i.test(period)) {
    const nd = financeFactValueCrore(authoritativeNetDebt)!
    const recomputed = nd / (ebitda * 4)
    calcs.push({ metric: 'net_debt_to_quarterly_annualized_ebitda_x', formula: 'current net debt / (current quarterly EBITDA * 4)', inputs: { net_debt_crore: nd, quarterly_ebitda_crore: ebitda }, result: recomputed, display: `Recomputed net debt/(Q EBITDA×4) = ${recomputed.toFixed(2)}×; this is not the company-disclosed leverage denominator unless definitions reconcile.` })
    if (disclosedLeverage?.value != null && Math.abs(recomputed - disclosedLeverage.value) > 0.25) calcs.push({ metric: 'net_debt_ebitda_definition_gap_x', formula: 'recomputed Q×4 leverage - disclosed leverage', inputs: { recomputed_x: recomputed, disclosed_x: disclosedLeverage.value }, result: recomputed - disclosedLeverage.value, display: `Leverage-definition discrepancy: recomputed ${recomputed.toFixed(2)}× vs disclosed ${disclosedLeverage.value.toFixed(2)}×; preserve both and investigate the run-rate/net-debt dates.` })
  }

  const mcap = mcapF?.status === 'filled' ? parseMoneyCrore(mcapF.value) : null
  const priceRaw = priceF?.status === 'filled' ? priceF.value : null
  const price =
    priceRaw != null
      ? Number(String(priceRaw).replace(/,/g, '').match(/[\d]+(?:\.\d+)?/)?.[0] ?? NaN)
      : NaN
  const range = (pack.raw_evidence ?? '').match(/52[\s-]?week\s+(?:price\s+)?range\s*(?:is|:)?\s*(?:₹|Rs\.?)?\s*([\d,]+(?:\.\d+)?)\s*[–—-]\s*(?:₹|Rs\.?)?\s*([\d,]+(?:\.\d+)?)/i)
  if (range && Number.isFinite(price)) {
    const low = Number(range[1].replace(/,/g, '')); const high = Number(range[2].replace(/,/g, ''))
    const position = high > low ? ((price - low) / (high - low)) * 100 : null
    calcs.push({ metric: 'price_position_in_52_week_range_pct', formula: '(price - low) / (high - low) * 100', inputs: { price, low, high }, result: position, display: position == null ? '52-week range position refused' : `Price is ${position.toFixed(1)}% from the low to the high of its 52-week range` })
  }
  if (mcap != null && Number.isFinite(price) && price > 0) {
    // mcap crore / (price ₹/share) → crore shares; * 1e7 for absolute shares
    const sharesCrore = mcap / price
    calcs.push({
      metric: 'share_count_implied_crore',
      formula: 'market_cap_crore / last_price',
      inputs: { market_cap_crore: mcap, last_price: price },
      result: sharesCrore,
      display: `Implied share count ≈ ${sharesCrore.toFixed(2)} crore shares (mcap/price sanity only)`,
    })
  }

  // Reuse valuation refuse rules as calc rows
  try {
    const val = computeValuationSnapshot(pack, '')
    if (val.enterpriseValueCrore != null) {
      calcs.push({
        metric: 'enterprise_value_crore',
        formula: 'market_cap_crore + net_debt_crore',
        inputs: {
          market_cap_crore: val.marketCapCrore,
          net_debt_crore: val.netDebtCrore,
        },
        result: val.enterpriseValueCrore,
        display: `Enterprise value ≈ ₹${val.enterpriseValueCrore.toFixed(0)} crore (market cap + net debt)`,
      })
    }
    if (val.refuseEvMultiple) {
      calcs.push({
        metric: 'ev_ebitda',
        formula: '(market_cap + net_debt) / ebitda',
        inputs: {
          market_cap_crore: val.marketCapCrore,
          net_debt_crore: val.netDebtCrore,
          ebitda_crore: val.ebitdaCrore,
        },
        result: null,
        display: `EV/EBITDA: refused — ${val.refuseReasons.join('; ') || 'inputs missing'}`,
        refused: 'ev_inputs_incomplete',
      })
    } else if (val.impliedEvEbitda != null) {
      calcs.push({
        metric: 'ev_ebitda',
        formula: '(market_cap + net_debt) / ebitda',
        inputs: {
          market_cap_crore: val.marketCapCrore,
          net_debt_crore: val.netDebtCrore,
          ebitda_crore: val.ebitdaCrore,
        },
        result: val.impliedEvEbitda,
        display: `EV/EBITDA ≈ ${val.impliedEvEbitda.toFixed(1)}× (${val.impliedMethod ?? 'pack'})`,
      })
    } else if (val.impliedMcapEbitda != null) {
      calcs.push({
        metric: 'mcap_ebitda_proxy',
        formula: 'market_cap / ebitda',
        inputs: {
          market_cap_crore: val.marketCapCrore,
          ebitda_crore: val.ebitdaCrore,
        },
        result: val.impliedMcapEbitda,
        display: `mcap/EBITDA proxy ≈ ${val.impliedMcapEbitda.toFixed(1)}× — NOT full EV (net_debt missing)`,
      })
    }
  } catch {
    // compute may expect richer message; skip valuation rows on throw
  }

  // NCD status reminder (not a numeric formula)
  const ncd = pack.facts?.find((f) => f.metric === 'ncd_facility')
  if (ncd) {
    const status = ncd.corporate_action_status ?? 'unknown'
    const issued = status === 'issued' || status === 'completed'
    calcs.push({
      metric: 'ncd_debt_impact',
      formula: issued
        ? 'if issued: consider facility amount in gross debt bridge'
        : 'board_approved ≠ issued — do not add to net debt',
      inputs: {
        ncd_value: ncd.value,
        status,
        refinancing_crore: null,
        repayments_crore: null,
        retained_cash_crore: null,
      },
      result: issued && ncd.value != null ? ncd.value : null,
      display: issued
        ? `NCD ${ncd.value} ${ncd.unit} status=${status} — may affect debt if fully drawn`
        : `NCD ${ncd.value ?? '?'} ${ncd.unit} status=${status} — not net debt until issued`,
      refused: issued ? undefined : 'corporate_action_not_issued',
    })
    calcs.push({
      metric: 'ncd_net_debt_impact',
      formula: 'new_borrowing - refinancing_or_repayment - retained_cash',
      inputs: { facility_crore: ncd.value, refinancing_crore: null, repayments_crore: null, retained_cash_crore: null },
      result: null,
      display: 'NCD net-debt impact: refused — use of proceeds, refinancing, repayments and retained cash are not known',
      refused: 'use_of_proceeds_missing',
    })
  }


  // FI1: target progress must use the same segment scope. Never subtract total
  // portfolio capacity from a Power Sales-only target.
  const capacityTargets = (pack.facts ?? []).filter(
    (f) => f.metric === 'capacity_target_mw' && f.value != null
  )
  for (const target of capacityTargets.slice(0, 3)) {
    const current = (pack.facts ?? []).find(
      (f) =>
        f.metric === 'capacity_mw' &&
        f.value != null &&
        normalizedSegment(f.segment) === normalizedSegment(target.segment)
    )
    if (!current || current.value == null || target.value == null) {
      calcs.push({
        metric: `capacity_remaining_mw:${target.segment}`,
        formula: 'segment_capacity_target_mw - same_segment_operational_capacity_mw',
        inputs: {
          target_mw: target.value,
          target_segment: target.segment,
          current_mw: current?.value ?? null,
          current_segment: current?.segment ?? null,
        },
        result: null,
        display: `Capacity remaining (${target.segment}): refused — same-segment operational base missing`,
        refused: 'same_segment_capacity_missing',
        source_fact_ids: factIds(target, current),
        period: target.period,
        scope: 'segment',
        measurement_basis: 'guidance',
      })
      continue
    }
    const remaining = target.value - current.value
    calcs.push({
      metric: `capacity_cumulative_progress_pct:${target.segment}`,
      formula: 'same_segment_operational_capacity_mw / segment_capacity_target_mw * 100',
      inputs: { current_mw: current.value, target_mw: target.value, target_segment: target.segment },
      result: target.value > 0 ? (current.value / target.value) * 100 : null,
      display: `${target.segment} cumulative target progress ≈ ${((current.value / target.value) * 100).toFixed(1)}%`,
      source_fact_ids: factIds(target, current), period: target.period, scope: 'segment', measurement_basis: 'guidance',
    })
    calcs.push({
      metric: `capacity_remaining_mw:${target.segment}`,
      formula: 'segment_capacity_target_mw - same_segment_operational_capacity_mw',
      inputs: {
        target_mw: target.value,
        target_segment: target.segment,
        current_mw: current.value,
        current_segment: current.segment,
      },
      result: remaining,
      display: `${target.segment} capacity remaining ≈ ${remaining.toFixed(0)} MW (${target.value.toFixed(0)}−${current.value.toFixed(0)}; same-segment basis)`,
      source_fact_ids: factIds(target, current),
      period: target.period,
      scope: 'segment',
      measurement_basis: 'guidance',
    })
    const currentQuarter = String(current.period ?? pack.fields.find((f) => f.key === 'period')?.value ?? '')
      .match(/Q([1-4])/i)
    const remainingQuarters = currentQuarter ? Math.max(0, 4 - Number(currentQuarter[1])) : null
    if (remainingQuarters && remainingQuarters > 0) {
      calcs.push({
        metric: `capacity_required_per_remaining_quarter_mw:${target.segment}`,
        formula: 'capacity_remaining_mw / remaining_fiscal_quarters',
        inputs: { capacity_remaining_mw: remaining, remaining_fiscal_quarters: remainingQuarters },
        result: remaining / remainingQuarters,
        display: `${target.segment} required average ≈ ${(remaining / remainingQuarters).toFixed(0)} MW per remaining quarter`,
        source_fact_ids: factIds(target, current),
        period: target.period,
        scope: 'segment',
        measurement_basis: 'guidance',
      })
    }
  }

  // FI1: guidance comparisons keep their denominator explicit.
  const guidance = (pack.facts ?? []).find(
    (f) => f.metric === 'ebitda_guidance' && f.value != null
  )
  const currentEbitdaFact = (pack.facts ?? []).find(
    (f) =>
      (f.metric === 'adjusted_ebitda' || f.metric === 'ebitda') &&
      f.value != null &&
      f.period_type === 'quarterly' &&
      f.segment === 'group'
  )
  if (guidance?.value != null && currentEbitdaFact?.value != null) {
    const compatible = factsCompatible(guidance, currentEbitdaFact, {
      allowDifferentPeriods: true,
    })
    if (compatible.ok) {
      const runRate = currentEbitdaFact.value * 4
      calcs.push({
        metric: 'ebitda_guidance_vs_quarterly_annualized_run_rate_x',
        formula: 'ebitda_guidance / (quarterly_ebitda * 4)',
        inputs: {
          guidance_crore: guidance.value,
          guidance_period: guidance.period,
          quarterly_ebitda_crore: currentEbitdaFact.value,
          quarterly_period: currentEbitdaFact.period,
          annualized_run_rate_crore: runRate,
        },
        result: guidance.value / runRate,
        display: `${guidance.period ?? 'Forward'} EBITDA guidance / ${currentEbitdaFact.period ?? 'quarter'} annualized run-rate ≈ ${(guidance.value / runRate).toFixed(2)}× (denominator=${runRate.toFixed(0)} crore Q×4)`,
        source_fact_ids: factIds(guidance, currentEbitdaFact),
        period: guidance.period,
        scope: guidance.scope,
        measurement_basis: 'scenario',
      })
    }
  }

  const reportedAnnualEbitda = (pack.facts ?? []).find(
    (f) =>
      f.metric === 'ebitda' &&
      f.value != null &&
      f.period_type === 'annual' &&
      f.accounting_type === 'reported' &&
      f.segment === 'group'
  )
  if (guidance?.value != null && reportedAnnualEbitda?.value != null) {
    const compatible = factsCompatible(guidance, reportedAnnualEbitda, {
      allowDifferentPeriods: true,
    })
    if (compatible.ok) {
      calcs.push({
        metric: 'ebitda_guidance_vs_reported_annual_ebitda_x',
        formula: 'ebitda_guidance / reported_annual_ebitda',
        inputs: {
          guidance_crore: guidance.value,
          guidance_period: guidance.period,
          reported_ebitda_crore: reportedAnnualEbitda.value,
          reported_period: reportedAnnualEbitda.period,
        },
        result: guidance.value / reportedAnnualEbitda.value,
        display: `${guidance.period ?? 'Forward'} EBITDA guidance / ${reportedAnnualEbitda.period ?? 'reported annual'} EBITDA ≈ ${(guidance.value / reportedAnnualEbitda.value).toFixed(2)}×`,
        source_fact_ids: factIds(guidance, reportedAnnualEbitda),
        period: guidance.period,
        scope: guidance.scope,
        measurement_basis: 'scenario',
      })
    }
  }

  // FI2: company-specific segment revenue bridge. Keep prior/current facts
  // paired within the same segment; never infer commissioning as the sole driver.
  const segmentRevenueFacts = (pack.facts ?? []).filter(
    (f) => f.metric === 'segment_revenue' && f.value != null
  )
  const segmentChanges: Array<{ segment: string; prior: FinanceFact; current: FinanceFact; change: number }> = []
  for (const segment of ['Power Sales', 'Services']) {
    const candidates = segmentRevenueFacts.filter(
      (fact) => normalizedSegment(fact.segment) === normalizedSegment(segment)
    )
    const priorFact = candidates.find((fact) => fact.period === 'prior' || /prior/i.test(fact.label))
    const currentFact = candidates.find((fact) => fact !== priorFact && !/prior/i.test(fact.label))
    if (priorFact?.value != null && currentFact?.value != null) {
      const change = currentFact.value - priorFact.value
      segmentChanges.push({ segment, prior: priorFact, current: currentFact, change })
      calcs.push({
        metric: `segment_revenue_change_crore:${segment}`,
        formula: 'current_segment_revenue - prior_segment_revenue',
        inputs: { current_crore: currentFact.value, prior_crore: priorFact.value, segment },
        result: change,
        display: `${segment} revenue increase ≈ ₹${change.toFixed(0)} crore (${currentFact.value.toFixed(0)}−${priorFact.value.toFixed(0)})`,
        source_fact_ids: factIds(priorFact, currentFact),
        period: currentFact.period,
        scope: 'segment',
        measurement_basis: 'reported',
      })
    }
  }
  const totalSegmentIncrease = segmentChanges.reduce((sum, item) => sum + item.change, 0)
  if (totalSegmentIncrease > 0 && segmentChanges.length >= 2) {
    for (const item of segmentChanges) {
      const share = (item.change / totalSegmentIncrease) * 100
      calcs.push({
        metric: `segment_share_of_revenue_increase_pct:${item.segment}`,
        formula: 'segment_revenue_change / sum_segment_revenue_changes * 100',
        inputs: { segment_change_crore: item.change, total_segment_change_crore: totalSegmentIncrease },
        result: share,
        display: `${item.segment} contributed ≈ ${share.toFixed(1)}% of the two-segment revenue increase`,
        source_fact_ids: factIds(item.prior, item.current),
        period: item.current.period,
        scope: 'segment',
        measurement_basis: 'reported',
      })
    }
  }

  const cashRoic = (pack.facts ?? []).find((f) => f.metric === 'cash_roic' && f.value != null)
  const debtCost = (pack.facts ?? []).find((f) => f.metric === 'cost_of_debt' && f.value != null)
  if (cashRoic?.value != null && debtCost?.value != null) {
    const spread = cashRoic.value - debtCost.value
    calcs.push({
      metric: 'cash_roic_minus_project_debt_cost_pp',
      formula: 'cash_roic_pct - project_debt_cost_pct',
      inputs: { cash_roic_pct: cashRoic.value, project_debt_cost_pct: debtCost.value },
      result: spread,
      display: `Cash ROIC less project debt cost ≈ ${spread.toFixed(2)}pp — starting spread indicator only, not equity IRR or cash available to equity`,
      source_fact_ids: factIds(cashRoic, debtCost),
      period: cashRoic.period,
      scope: 'group',
      measurement_basis: 'reported',
    })
  }

  return calcs
}

/** Attach Stage B calcs onto pack (idempotent replace). */
export function attachFinanceCalcsToPack(pack: FinanceLivePack): FinanceLivePack {
  return {
    ...pack,
    calcs: buildFinanceCalcLedger(pack),
  }
}

/** Prompt block — Stage B only. */
export function formatFinanceCalcLedgerBlock(calcs: FinanceCalcResult[] | undefined): string {
  if (!calcs?.length) {
    return 'FINANCE CALC LEDGER (Stage B): empty — no pack-derived formulas this turn.'
  }
  const lines = calcs.slice(0, 24).map((c) => {
    const head = c.refused
      ? `- ${c.metric}: REFUSED (${c.refused}) — ${c.display}`
      : `- ${c.metric}: ${c.display}`
    return `${head} [${c.formula}]`
  })
  return [
    'FINANCE CALC LEDGER (Stage B — only these figures are computable; copy margins/Δpp from here)',
    ...lines,
  ].join('\n')
}

/** Lookup a stored calc by metric id. */
export function getFinanceCalc(
  pack: FinanceLivePack | null | undefined,
  metric: string
): FinanceCalcResult | null {
  return pack?.calcs?.find((c) => c.metric === metric) ?? null
}
