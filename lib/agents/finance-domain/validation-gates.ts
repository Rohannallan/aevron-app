/**
 * P0.4 — Hard validation gates (pre-write). Run before model generation;
 * notes inject into the prompt. Also re-checkable post-write via claim path.
 */

import type { FinanceLivePack } from './types'
import { isFinancePackThinForAsk } from './thin-pack'
import { getFinanceCalc } from './calc-service'
import { parseMoneyCrore } from './compute-valuation'
import { assessFinanceVerdictEligibility } from './decision-evidence-contract'

export type FinanceValidationCode =
  | 'unit_conflict_usd_inr'
  | 'margin_disclosed_vs_calc'
  | 'period_mix'
  | 'scope_mix'
  | 'corporate_action_unissued_debt'
  | 'thin_pack'
  | 'valuation_route_incomplete'
  | 'cash_ebitda_reconcile_open'
  | 'decision_evidence_incomplete'

export type FinanceValidationViolation = {
  code: FinanceValidationCode
  severity: 'critical' | 'high' | 'medium'
  message: string
}

export type FinanceValidationGateResult = {
  ok: boolean
  /** Force thin short shape / refuse full analysis */
  forceThinShape: boolean
  /** Prompt the model to investigate rather than conclude */
  forceInvestigate: boolean
  violations: FinanceValidationViolation[]
  /** Lines for pre-write prompt injection */
  notes: string[]
}

function field(pack: FinanceLivePack | null | undefined, key: string) {
  return pack?.fields.find((f) => f.key === key)
}

function disclosedMarginFromEvidence(evidence: string): number | null {
  const m = evidence.match(
    /\b(?:EBITDA|operating)\s+margins?\b[^%\n]{0,40}~?\s*([\d]+(?:\.\d+)?)\s*%/i
  )
  if (!m) return null
  const n = Number(m[1])
  return Number.isFinite(n) ? n : null
}

/**
 * Pre-write hard gates over pack + facts + calcs.
 */
export function runFinanceValidationGates(
  pack: FinanceLivePack | null | undefined,
  message: string
): FinanceValidationGateResult {
  const violations: FinanceValidationViolation[] = []
  const notes: string[] = []
  let forceThinShape = false
  let forceInvestigate = false

  if (!pack) {
    return {
      ok: false,
      forceThinShape: true,
      forceInvestigate: true,
      violations: [
        {
          code: 'thin_pack',
          severity: 'critical',
          message: 'No live pack — refuse invented figures.',
        },
      ],
      notes: ['VALIDATION: no live pack — fail closed on figures and decisions.'],
    }
  }

  // USD→INR crore: Stage A should keep USD facts as USD; flag if fields still look mixed
  const usdFacts = (pack.facts ?? []).filter((f) => f.currency === 'USD' && f.value != null)
  for (const f of usdFacts) {
    const fieldVal = field(pack, f.metric === 'operating_profit' || f.metric === 'ebitda' || f.metric === 'adjusted_ebitda'
      ? 'ebitda_or_op'
      : f.metric === 'revenue'
        ? 'revenue'
        : '')
    if (
      fieldVal?.status === 'filled' &&
      /₹|crore/i.test(String(fieldVal.value)) &&
      f.unit === 'million' &&
      f.value != null &&
      Math.abs(parseMoneyCrore(fieldVal.value) ?? -1 - f.value / 10) < 0.5
    ) {
      violations.push({
        code: 'unit_conflict_usd_inr',
        severity: 'critical',
        message: `Possible USD million→INR crore misproject for ${f.metric}.`,
      })
      forceInvestigate = true
      notes.push(
        'VALIDATION: Do not treat USD millions as ₹ crore. Prefer company ₹ crore line or leave not_retrieved.'
      )
      break
    }
  }
  // Facts present as USD only — remind not to invent crore
  if (usdFacts.length && !pack.facts?.some((f) => f.currency === 'INR' && f.metric === 'ebitda')) {
    notes.push(
      'VALIDATION: USD P&L facts present without INR equivalents — never convert $mn → tiny ₹ crore.'
    )
  }

  // Margin disclosed vs calc (±0.5pp investigate; larger force investigate)
  const calcMargin = getFinanceCalc(pack, 'ebitda_margin_pct')
  const disclosed = disclosedMarginFromEvidence(pack.raw_evidence)
  if (calcMargin?.result != null && disclosed != null) {
    const gap = Math.abs(calcMargin.result - disclosed)
    if (gap > 0.5) {
      violations.push({
        code: 'margin_disclosed_vs_calc',
        severity: gap > 3 ? 'critical' : 'high',
        message: `Disclosed margin ~${disclosed}% vs pack calc ~${calcMargin.result.toFixed(1)}% (Δ${gap.toFixed(1)}pp).`,
      })
      forceInvestigate = true
      notes.push(
        `VALIDATION: disclosed margin ~${disclosed}% vs calc ~${calcMargin.result.toFixed(1)}% — investigate reconciling items; do not average silently.`
      )
    }
  }

  // Period mix Q vs annual without labels on dual filled fields
  const revP = field(pack, 'revenue')?.period
  const ebitdaP = field(pack, 'ebitda_or_op')?.period
  if (revP && ebitdaP) {
    const q = (s: string) => /^Q[1-4]/i.test(s)
    const fy = (s: string) => /^FY/i.test(s) && !/^Q/i.test(s)
    if ((q(revP) && fy(ebitdaP)) || (fy(revP) && q(ebitdaP))) {
      violations.push({
        code: 'period_mix',
        severity: 'high',
        message: `Period mix revenue=${revP} ebitda=${ebitdaP}`,
      })
      forceInvestigate = true
      notes.push(
        `VALIDATION: period mix (revenue ${revP} vs ebitda ${ebitdaP}) — label each metric; refuse single blended margin without explicit framework.`
      )
    }
  }

  // Scope mix: standalone PAT with consolidated (or unknown) EBITDA
  const patF = field(pack, 'pat')
  const ebitdaF = field(pack, 'ebitda_or_op')
  const standPat =
    patF?.status === 'filled' &&
    (/standalone/i.test(String(patF.value)) ||
      pack.facts?.some((f) => f.metric === 'pat' && f.scope === 'standalone'))
  const consolEbitda =
    ebitdaF?.status === 'filled' &&
    (pack.facts?.some(
      (f) =>
        (f.metric === 'ebitda' || f.metric === 'adjusted_ebitda') &&
        f.scope === 'consolidated'
    ) ||
      /consol/i.test(String(ebitdaF.value)))
  if (standPat && consolEbitda) {
    violations.push({
      code: 'scope_mix',
      severity: 'high',
      message: 'Standalone PAT mixed with consolidated EBITDA without bridge.',
    })
    notes.push(
      'VALIDATION: scope mix (standalone PAT vs consol EBITDA) — require a bridge or refuse PAT/EBITDA ratio conclusions.'
    )
    forceInvestigate = true
  }

  // Corporate action unissued
  const ncd = pack.facts?.find((f) => f.metric === 'ncd_facility')
  const ncdStatus = ncd?.corporate_action_status
  if (
    ncd &&
    ncdStatus &&
    ncdStatus !== 'issued' &&
    ncdStatus !== 'completed'
  ) {
    violations.push({
      code: 'corporate_action_unissued_debt',
      severity: 'critical',
      message: `NCD status=${ncdStatus} — not automatic net debt.`,
    })
    notes.push(
      `VALIDATION: NCD ${ncd.value ?? '?'} ${ncd.unit} status=${ncdStatus} — never "adds to net debt" as fact; scenario only: "if fully issued…".`
    )
  }

  // Thin pack
  if (isFinancePackThinForAsk(pack, message)) {
    violations.push({
      code: 'thin_pack',
      severity: 'critical',
      message: 'Pack thin for decision/TA/valuation depth.',
    })
    forceThinShape = true
    notes.push('VALIDATION: thin pack — short shape mandatory; no fake S/R or entry bands.')
  }

  // Valuation route incomplete for buy/sell language
  if (
    /\b(buy|sell|accumulate|add\s+more|trim|exit|fair\s+value|stretched)\b/i.test(message)
  ) {
    const mcap = field(pack, 'market_cap')
    const quote = field(pack, 'last_price')
    if (mcap?.status !== 'filled' || quote?.status !== 'filled') {
      violations.push({
        code: 'valuation_route_incomplete',
        severity: 'high',
        message: 'Valuation/decision path incomplete without mcap/quote.',
      })
      forceThinShape = true
      notes.push(
        'VALIDATION: valuation route incomplete (need last_price + market_cap at minimum) — no precise entry/fair-value call.'
      )
    }
  }

  const verdictEligibility = assessFinanceVerdictEligibility({ pack, message })
  if (verdictEligibility.checked && !verdictEligibility.eligible) {
    violations.push({
      code: 'decision_evidence_incomplete',
      severity: 'critical',
      message: `Decision evidence incomplete: ${verdictEligibility.missing.join(', ')}`,
    })
    forceThinShape = true
    forceInvestigate = true
    notes.push(
      `VALIDATION: directional buy/add/hold/trim/sell/exit verdict is not eligible. Missing: ${verdictEligibility.missing.join(', ')}. Provide operational analysis and use the evidence-insufficient capital-allocation fallback.`
    )
  }

  // Light OCF vs EBITDA WC: OCF much more negative than EBITDA without note
  const ocfF = field(pack, 'ocf_fcf')
  const ebitdaCr =
    ebitdaF?.status === 'filled' ? parseMoneyCrore(ebitdaF.value) : null
  if (ocfF?.status === 'filled' && ebitdaCr != null && ebitdaCr > 0) {
    const ocfCr = parseMoneyCrore(ocfF.value)
    if (ocfCr != null && ocfCr < 0 && Math.abs(ocfCr) > ebitdaCr * 0.5) {
      notes.push(
        'VALIDATION: OCF meaningfully below EBITDA — do not call cash conversion “clean” without WC/capex bridge; open reconciliation as labeled gap if missing.'
      )
      violations.push({
        code: 'cash_ebitda_reconcile_open',
        severity: 'medium',
        message: 'OCF vs EBITDA gap material — reconciliation open.',
      })
    }
  }

  const ok = !violations.some((v) => v.severity === 'critical')
  return {
    ok,
    forceThinShape,
    forceInvestigate,
    violations,
    notes: notes.length
      ? ['FINANCE VALIDATION GATES (pre-write — obey before interpreting)', ...notes]
      : ['FINANCE VALIDATION GATES: no hard blocks; still prefer pack facts/calcs only.'],
  }
}

export function formatFinanceValidationGateBlock(
  result: FinanceValidationGateResult
): string {
  return result.notes.join('\n')
}
