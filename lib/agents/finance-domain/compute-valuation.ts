/**
 * Phase D — deterministic valuation compute from live pack fields.
 * Models must copy this block; they must not invent EV/Nx when refused.
 */

import type { FinanceLiveField, FinanceLivePack } from './types'
import { extractUserStatedMark } from './extract-live-fields'
import {
  messageNeedsValuationSearch,
  messageHasForwardTargetOnlyFy,
} from './multi-pass-search'
import { findFinanceFactConflicts } from './fact-normalize'

export type ValuationComputeResult = {
  /** Forbidden: EV/EBITDA or "priced at Nx EBITDA" as a hard claim */
  refuseEvMultiple: boolean
  /** Forbidden: invent named peer multiples */
  refusePeerMultiples: boolean
  refuseReasons: string[]
  mark: {
    value: number | null
    raw: string | null
    source: 'market' | 'user_stated' | 'pack' | null
  }
  marketCapCrore: number | null
  ebitdaCrore: number | null
  ebitdaPeriodLabel: string | null
  /** Q×4 — labeled run-rate only */
  ebitdaAnnualizedRunRateCrore: number | null
  netDebtCrore: number | null
  enterpriseValueCrore: number | null
  /** Full EV/EBITDA only when mcap + net_debt + ebitda all present */
  impliedEvEbitda: number | null
  /** mcap/EBITDA proxy when net_debt missing (never call this EV) */
  impliedMcapEbitda: number | null
  impliedMethod: string | null
  forwardTargetNote: string | null
  ocfNote: string | null
}

function fieldOf(pack: FinanceLivePack, key: string): FinanceLiveField | undefined {
  return pack.fields.find((f) => f.key === key)
}

/**
 * Parse an INR crore amount. Infosys P0: never treat `$1,072 million` as ₹107.2 crore
 * (million→/10 assumes INR millions). USD figures return null so extractors must
 * prefer an explicit ₹ line or leave the field not_retrieved.
 */
export function parseMoneyCrore(raw: string | null | undefined): number | null {
  if (!raw) return null
  const t = raw.replace(/,/g, '')

  // Prefer explicit ₹ / Rs amount when present (mixed "$1,072m (₹10,163 crore)")
  const inrSlice = t.match(
    /(?:₹|Rs\.?)\s*([\d]+(?:\.\d+)?)\s*(lakh\s+crore|trillion|crore|cr\.?|billion|bn|million|mn)?/i
  )
  if (inrSlice) {
    const n = Number(inrSlice[1])
    if (!Number.isFinite(n)) return null
    const unit = (inrSlice[2] ?? '').toLowerCase()
    if (/lakh\s+crore|trillion/.test(unit)) return n * 100_000
    if (/crore|cr\.?/.test(unit)) return n
    if (/billion|bn/.test(unit)) return n * 100
    if (/million|mn/.test(unit)) return n / 10
    return n
  }

  // Pure USD amounts: never treat as INR crore (Infosys $1072m → ₹107.2 Cr bug)
  const usd =
    /(?:USD|US\$)\b/i.test(raw) ||
    (/\$/.test(raw) && /\b(million|mn|billion|bn|m)\b/i.test(raw)) ||
    /\b[\d,.]+\s*(?:million|mn|billion|bn)\s*(?:USD|dollars?|\$)/i.test(raw)
  if (usd) return null

  const m = t.match(
    /([\d]+(?:\.\d+)?)\s*(lakh\s+crore|trillion|crore|cr\.?|billion|bn|million|mn)?/i
  )
  if (!m) return null
  const n = Number(m[1])
  if (!Number.isFinite(n)) return null
  const unit = (m[2] ?? '').toLowerCase()
  if (/lakh\s+crore|trillion/.test(unit)) return n * 100_000
  if (/crore|cr\.?/.test(unit)) return n
  if (/billion|bn/.test(unit)) return n * 100
  if (/million|mn/.test(unit)) return n / 10
  if (n >= 10) return n
  return n
}

function parseSharePrice(raw: string | null | undefined): number | null {
  if (!raw) return null
  if (/\b(crore|cr\.?|billion|million)\b/i.test(raw)) return null
  const m = raw.replace(/,/g, '').match(/(?:₹|Rs\.?|\$)?\s*([\d]+(?:\.\d+)?)/)
  if (!m) return null
  const n = Number(m[1])
  if (!Number.isFinite(n) || n <= 0 || n >= 100_000) return null
  return n
}

function isQuarterlyEbitda(period: string | null | undefined, raw: string): boolean {
  if (period && /\bQ[1-4]\b/i.test(period)) return true
  return /\bQ[1-4]\b/i.test(raw)
}

function inferPeriodFromRaw(raw: string): string | null {
  const m = raw.match(/\b(Q[1-4]\s*FY?\s*\d{2,4}|FY\s*\d{2,4})\b/i)
  return m ? m[0] : null
}

/**
 * Deterministic valuation snapshot from pack (+ message for user mark / FY target).
 */
export function computeValuationSnapshot(
  pack: FinanceLivePack,
  message?: string
): ValuationComputeResult {
  const msg = message ?? ''
  const refuseReasons: string[] = []
  const conflictedMetrics = new Set(findFinanceFactConflicts(pack.facts ?? []).map((c) => c.metric))

  const last = fieldOf(pack, 'last_price')
  const mcapF = fieldOf(pack, 'market_cap')
  const ebitdaF = fieldOf(pack, 'ebitda_or_op')
  const netDebtF = fieldOf(pack, 'net_debt')
  const peersF = fieldOf(pack, 'peers')
  const ocfF = fieldOf(pack, 'ocf_fcf')

  let markSource: ValuationComputeResult['mark']['source'] = null
  let markRaw: string | null = null
  let markValue: number | null = null

  if (last?.status === 'filled' && last.value) {
    markRaw = last.value
    markValue = parseSharePrice(last.value)
    markSource =
      last.source === 'user_stated'
        ? 'user_stated'
        : last.source === 'market'
          ? 'market'
          : 'pack'
  }
  if (markValue == null && msg) {
    const um = extractUserStatedMark(msg)
    if (um) {
      markRaw = um
      markValue = parseSharePrice(um)
      markSource = 'user_stated'
    }
  }

  const marketCapCrore =
    mcapF?.status === 'filled' ? parseMoneyCrore(mcapF.value) : null

  let ebitdaCrore: number | null = null
  let ebitdaPeriodLabel: string | null = null
  let ebitdaAnnualizedRunRateCrore: number | null = null
  if (ebitdaF?.status === 'filled' && ebitdaF.value) {
    ebitdaCrore = parseMoneyCrore(ebitdaF.value)
    ebitdaPeriodLabel = ebitdaF.period ?? inferPeriodFromRaw(ebitdaF.value)
    // Do not treat "vs FY28" forward target as the EBITDA reporting period
    if (
      ebitdaPeriodLabel &&
      messageHasForwardTargetOnlyFy(msg) &&
      /^FY\s*\d{2,4}$/i.test(ebitdaPeriodLabel.trim())
    ) {
      const qFromEvidence = pack.raw_evidence.match(/\b(Q[1-4](?:\s*FY?\s*\d{2,4})?)\b/i)
      ebitdaPeriodLabel = qFromEvidence ? qFromEvidence[1] : null
    }
    const quarterly =
      isQuarterlyEbitda(ebitdaPeriodLabel, ebitdaF.value) ||
      /\bQ[1-4]\b/i.test(pack.raw_evidence + ' ' + ebitdaF.value)
    if (ebitdaCrore != null && quarterly) {
      ebitdaAnnualizedRunRateCrore = ebitdaCrore * 4
      if (!ebitdaPeriodLabel) ebitdaPeriodLabel = 'quarterly'
    }
  }
  if (conflictedMetrics.has('ebitda') || conflictedMetrics.has('adjusted_ebitda')) {
    ebitdaCrore = null
    ebitdaAnnualizedRunRateCrore = null
    refuseReasons.push('EBITDA fact conflict — valuation denominator quarantined')
  }

  const netDebtCrore = conflictedMetrics.has('net_debt')
    ? null
    : netDebtF?.status === 'filled' ? parseMoneyCrore(netDebtF.value) : null
  if (conflictedMetrics.has('net_debt')) refuseReasons.push('net_debt fact conflict — EV quarantined')

  const refusePeerMultiples = !(
    peersF?.status === 'filled' && Boolean(peersF.value?.trim())
  )

  if (marketCapCrore == null) {
    refuseReasons.push(
      'market_cap not_retrieved — forbidden: EV/EBITDA, "priced at Nx EBITDA"'
    )
  }
  if (ebitdaCrore == null) {
    refuseReasons.push('EBITDA not_retrieved — forbidden: earnings multiples')
  }
  if (marketCapCrore != null && netDebtCrore == null) {
    refuseReasons.push(
      'net_debt not_retrieved — forbidden: claim full EV/EBITDA; mcap/EBITDA proxy only if labeled'
    )
  }
  if (refusePeerMultiples) {
    refuseReasons.push(
      'peers not_retrieved — forbidden: invent named peer multiples (e.g. Greenko 6–8×)'
    )
  }

  const denom =
    ebitdaAnnualizedRunRateCrore != null
      ? ebitdaAnnualizedRunRateCrore
      : ebitdaCrore

  let impliedEvEbitda: number | null = null
  let impliedMcapEbitda: number | null = null
  let impliedMethod: string | null = null

  const canRatio =
    marketCapCrore != null && denom != null && denom !== 0

  if (canRatio && netDebtCrore != null) {
    impliedEvEbitda = (marketCapCrore + netDebtCrore) / denom
    impliedMethod =
      ebitdaAnnualizedRunRateCrore != null
        ? 'EV/EBITDA ≈ (mcap+net_debt)/(Q EBITDA×4) — LABELED RUN-RATE DENOMINATOR'
        : 'EV/EBITDA ≈ (mcap+net_debt)/EBITDA (period-tagged)'
  } else if (canRatio) {
    impliedMcapEbitda = marketCapCrore / denom
    impliedMethod =
      ebitdaAnnualizedRunRateCrore != null
        ? 'mcap/EBITDA proxy ≈ mcap/(Q EBITDA×4) — NOT EV; LABELED RUN-RATE'
        : 'mcap/EBITDA proxy ≈ mcap/EBITDA — NOT full EV (net_debt missing)'
  }

  // Refuse hard EV/Nx claims unless full EV inputs exist
  const refuseEvMultiple = impliedEvEbitda == null

  let forwardTargetNote: string | null = null
  const fyTarget = msg.match(/\bFY\s*(\d{2,4})\b/i)
  if (fyTarget && /target|vs\.?|versus|guidance|stretched|fair/i.test(msg)) {
    forwardTargetNote = `Forward FY${fyTarget[1]} target (if cited) is a LABELED SCENARIO only — not retrieved EBITDA. Q1×4 is run-rate sensitivity only, never unlabeled FY fact.`
  }

  let ocfNote: string | null = null
  if (!ocfF || ocfF.status === 'not_retrieved') {
    ocfNote =
      'OCF not_retrieved — say not_retrieved after search; never "company did not disclose" without proof'
  } else if (ocfF.status === 'unclear') {
    ocfNote =
      'OCF unclear — cash language present but parse failed; do not say unavailable/not disclosed'
  } else if (ocfF.status === 'filled') {
    ocfNote = `OCF filled: ${ocfF.value}`
  }

  return {
    refuseEvMultiple,
    refusePeerMultiples,
    refuseReasons,
    mark: { value: markValue, raw: markRaw, source: markSource },
    marketCapCrore,
    ebitdaCrore,
    ebitdaPeriodLabel,
    ebitdaAnnualizedRunRateCrore,
    netDebtCrore,
    enterpriseValueCrore:
      marketCapCrore != null && netDebtCrore != null
        ? marketCapCrore + netDebtCrore
        : null,
    impliedEvEbitda,
    impliedMcapEbitda,
    impliedMethod,
    forwardTargetNote,
    ocfNote,
  }
}

export function formatValuationComputeBlock(
  result: ValuationComputeResult
): string {
  const lines: string[] = [
    'VALUATION COMPUTE (deterministic — copy these constraints; do not invent beyond them):',
    `mark: ${result.mark.raw ?? 'not_retrieved'} (source=${result.mark.source ?? 'none'}; value=${result.mark.value ?? 'n/a'})`,
    `market_cap_crore: ${result.marketCapCrore ?? 'not_retrieved'}`,
    `ebitda_crore: ${result.ebitdaCrore ?? 'not_retrieved'}${result.ebitdaPeriodLabel ? ` period=${result.ebitdaPeriodLabel}` : ''}`,
    `ebitda_q_annualized_run_rate_crore: ${result.ebitdaAnnualizedRunRateCrore ?? 'n/a'} (LABELED RUN-RATE ONLY — never call this FY fact)`,
    `net_debt_crore: ${result.netDebtCrore ?? 'not_retrieved'}`,
  ]

  if (result.impliedEvEbitda != null) {
    lines.push(
      `EV_EBITDA: ~${result.impliedEvEbitda.toFixed(1)}× via ${result.impliedMethod}`
    )
  } else {
    lines.push('EV_EBITDA: REFUSED')
    lines.push(
      'Forbidden: EV/EBITDA, "priced at Nx EBITDA", invented 6–8× peer bands as valuation proof.'
    )
  }

  if (result.impliedMcapEbitda != null) {
    lines.push(
      `MCAP_EBITDA_PROXY: ~${result.impliedMcapEbitda.toFixed(1)}× via ${result.impliedMethod}`
    )
  }

  if (result.refusePeerMultiples) {
    lines.push(
      'PEERS: not_retrieved — forbidden to invent named peer multiples.'
    )
  }

  if (result.forwardTargetNote) lines.push(result.forwardTargetNote)
  if (result.ocfNote) lines.push(result.ocfNote)

  for (const r of result.refuseReasons) {
    lines.push(`- ${r}`)
  }

  lines.push(
    'If user stated a mark, use it as the working mark; independent quote is additive. Do not ask them to restate it.'
  )

  return lines.join('\n')
}

export function buildValuationComputeBlockForPack(
  pack: FinanceLivePack | null | undefined,
  message: string
): string | null {
  if (!pack) return null
  if (!messageNeedsValuationSearch(message)) {
    const hasValFields = pack.fields.some(
      (f) =>
        (f.key === 'market_cap' ||
          f.key === 'last_price' ||
          f.key === 'valuation_anchor') &&
        f.status === 'filled'
    )
    if (!hasValFields) return null
  }
  return formatValuationComputeBlock(computeValuationSnapshot(pack, message))
}
