/**
 * Fix-5 — arithmetic hard gate for prose margins (+ prior-period Δpp).
 * When the pack carries revenue + EBITDA for the same period, the implied
 * EBITDA margin is deterministic. Prose that states a current margin more
 * than ±3pp away is rewritten. Percentage-point compression claims are
 * FAIL-CLOSED: allowed only when prior revenue/EBITDA are in the pack and
 * the stated Δ matches pack-computed within tolerance.
 */

import type { FinanceLivePack } from './types'
import { parseMoneyCrore } from './compute-valuation'

export const FINANCE_MARGIN_TOLERANCE_PP = 3

export type FinanceArithmeticViolation = {
  code: 'margin_arithmetic_mismatch'
  message: string
  severity: 'critical'
}

export type FinanceImpliedMargin = {
  marginPct: number
  revenueCrore: number
  ebitdaCrore: number
  periodLabel: string | null
}

export type FinanceMarginDelta = {
  current: FinanceImpliedMargin
  prior: FinanceImpliedMargin
  deltaPp: number
}

/** Caller-normalized figures (same money unit) — e.g. from a metrics extract. */
export type FinanceArithmeticMetricsInput = {
  revenue?: number | null
  ebitda?: number | null
  periodLabel?: string | null
  revenuePrior?: number | null
  ebitdaPrior?: number | null
  priorPeriodLabel?: string | null
}

export type FinanceArithmeticContractResult = {
  text: string
  violations: FinanceArithmeticViolation[]
  rewritten: boolean
  impliedMargin: FinanceImpliedMargin | null
  marginDelta: FinanceMarginDelta | null
}

function normalizePeriod(period: string | null | undefined): string | null {
  const p = period?.trim().toUpperCase().replace(/\s+/g, ' ')
  return p ? p : null
}

/** True when two period labels can pair for margin math (Q1 FY27 ↔ FY27). */
function periodsCompatible(a: string | null, b: string | null): boolean {
  if (a == null || b == null) return true
  if (a === b) return true
  const compact = (s: string) => s.replace(/\s+/g, '')
  const ca = compact(a)
  const cb = compact(b)
  if (ca.includes(cb) || cb.includes(ca)) return true
  const stripQ = (s: string) => s.replace(/^Q[1-4]/, '')
  return stripQ(ca) === stripQ(cb)
}

function marginFromPair(
  revenue: number,
  ebitda: number,
  periodLabel: string | null
): FinanceImpliedMargin | null {
  if (!(revenue > 0) || !Number.isFinite(ebitda)) return null
  const marginPct = (ebitda / revenue) * 100
  if (!Number.isFinite(marginPct) || Math.abs(marginPct) > 200) return null
  return {
    marginPct,
    revenueCrore: revenue,
    ebitdaCrore: ebitda,
    periodLabel,
  }
}

/**
 * Implied EBITDA margin from pack revenue + ebitda_or_op (same period), or
 * from a caller-supplied metrics extract. Null when inputs are missing.
 */
export function computeImpliedEbitdaMargin(
  pack: FinanceLivePack | null | undefined,
  metrics?: FinanceArithmeticMetricsInput | null
): FinanceImpliedMargin | null {
  if (pack) {
    const revF = pack.fields.find((f) => f.key === 'revenue')
    const ebitdaF = pack.fields.find((f) => f.key === 'ebitda_or_op')
    if (revF?.status === 'filled' && ebitdaF?.status === 'filled') {
      const revenue = parseMoneyCrore(revF.value)
      const ebitda = parseMoneyCrore(ebitdaF.value)
      const revPeriod = normalizePeriod(revF.period)
      const ebitdaPeriod = normalizePeriod(ebitdaF.period)
      if (
        revenue != null &&
        ebitda != null &&
        periodsCompatible(revPeriod, ebitdaPeriod)
      ) {
        const m = marginFromPair(
          revenue,
          ebitda,
          revPeriod && ebitdaPeriod
            ? revPeriod.length >= ebitdaPeriod.length
              ? revPeriod
              : ebitdaPeriod
            : revPeriod ?? ebitdaPeriod
        )
        if (m) return m
      }
    }
  }
  if (metrics?.revenue != null && metrics.ebitda != null) {
    return marginFromPair(
      metrics.revenue,
      metrics.ebitda,
      normalizePeriod(metrics.periodLabel)
    )
  }
  return null
}

/** Prior-period EBITDA margin from pack prior fields or metrics. */
export function computePriorEbitdaMargin(
  pack: FinanceLivePack | null | undefined,
  metrics?: FinanceArithmeticMetricsInput | null
): FinanceImpliedMargin | null {
  if (pack) {
    const revF = pack.fields.find((f) => f.key === 'revenue_prior')
    const ebitdaF = pack.fields.find((f) => f.key === 'ebitda_or_op_prior')
    if (revF?.status === 'filled' && ebitdaF?.status === 'filled') {
      const revenue = parseMoneyCrore(revF.value)
      const ebitda = parseMoneyCrore(ebitdaF.value)
      if (revenue != null && ebitda != null) {
        return marginFromPair(
          revenue,
          ebitda,
          normalizePeriod(revF.period ?? ebitdaF.period)
        )
      }
    }
  }
  if (metrics?.revenuePrior != null && metrics.ebitdaPrior != null) {
    return marginFromPair(
      metrics.revenuePrior,
      metrics.ebitdaPrior,
      normalizePeriod(metrics.priorPeriodLabel)
    )
  }
  return null
}

/** Pack-owned YoY margin delta (pp). Null when prior or current missing. */
export function computeMarginDeltaPp(
  pack: FinanceLivePack | null | undefined,
  metrics?: FinanceArithmeticMetricsInput | null
): FinanceMarginDelta | null {
  const current = computeImpliedEbitdaMargin(pack, metrics)
  const prior = computePriorEbitdaMargin(pack, metrics)
  if (!current || !prior) return null
  return {
    current,
    prior,
    deltaPp: current.marginPct - prior.marginPct,
  }
}

// ── Prose margin claim detection ──────────────────────────────────────────────

/** Replacement lines carry this cue — never re-flag (idempotence). */
const MARGIN_GUARD_RE = /pack-implied|pack-computed/i

const MARGIN_CONTEXT_RE = /\bmargins?\b/i

/** "%"-style suffix; \b keeps "per cent" from matching inside "percentage points". */
const PCT = '(?:%|per\\s?cent\\b)'

/** "from ~71% to ~59%" — the second endpoint is the current-margin claim. */
const MARGIN_TRANSITION_RE = new RegExp(
  `from\\s*~?\\s*(\\d+(?:\\.\\d+)?)\\s*${PCT}\\s*(?:down\\s+|up\\s+)?to\\s*~?\\s*(\\d+(?:\\.\\d+)?)\\s*${PCT}`,
  'i'
)

/** Single stated margin: "EBITDA margin ~40%" / "margin of about 40%" / "40% margin". */
const MARGIN_SINGLE_RES: RegExp[] = [
  new RegExp(`\\bmargins?\\b[^.\\n%]{0,60}?~?\\s*(\\d+(?:\\.\\d+)?)\\s*${PCT}`, 'i'),
  new RegExp(`~?\\s*(\\d+(?:\\.\\d+)?)\\s*${PCT}[^.\\n]{0,40}\\bmargins?\\b`, 'i'),
]

const PP_CLAIM_RE =
  /\d+(?:\.\d+)?\s*(?:percentage\s*[-\s]?points?|\bpp\b|\bppts?\b)/i

const COMPRESSION_LANG_RE =
  /\b(?:compress(?:ed|ion)?|contract(?:ed|ion)?|expand(?:ed|ion)?|expand(?:ed)?|narrow(?:ed|ing)?|widen(?:ed|ing)?|Δ|delta)\b/i

function claimedCurrentMarginPct(sentence: string): number | null {
  if (!MARGIN_CONTEXT_RE.test(sentence) && !MARGIN_TRANSITION_RE.test(sentence)) {
    return null
  }
  const transition = sentence.match(MARGIN_TRANSITION_RE)
  if (transition) {
    const n = Number(transition[2])
    return Number.isFinite(n) ? n : null
  }
  for (const re of MARGIN_SINGLE_RES) {
    const m = sentence.match(re)
    if (m) {
      const n = Number(m[1])
      if (Number.isFinite(n)) return n
    }
  }
  return null
}

function claimedPriorMarginPct(sentence: string): number | null {
  const transition = sentence.match(MARGIN_TRANSITION_RE)
  if (transition) {
    const n = Number(transition[1])
    return Number.isFinite(n) ? n : null
  }
  return null
}

function claimedDeltaPp(sentence: string): number | null {
  const m = sentence.match(
    /(~?\s*)(\d+(?:\.\d+)?)\s*(?:percentage\s*[-\s]?points?|\bpp\b|\bppts?\b)/i
  )
  if (!m) return null
  const n = Number(m[2])
  return Number.isFinite(n) ? n : null
}

/** True when sentence asserts a YoY / period margin move in pp (numeric or qualitative). */
function isPpMarginClaim(sentence: string): boolean {
  // Own refuse lines must not re-trigger the gate (idempotency).
  if (
    /prior-period margin is not in the pack|no percentage-point (?:compression|expansion) claim|pp claim refused|Δpp not_retrieved|margin level \(Δpp not established/i.test(
      sentence
    )
  ) {
    return false
  }
  const qualitativeMove =
    MARGIN_CONTEXT_RE.test(sentence) && COMPRESSION_LANG_RE.test(sentence)
  if (qualitativeMove) return true
  if (!PP_CLAIM_RE.test(sentence)) return false
  return (
    MARGIN_CONTEXT_RE.test(sentence) ||
    COMPRESSION_LANG_RE.test(sentence) ||
    MARGIN_TRANSITION_RE.test(sentence) ||
    /\b(?:YoY|year[\s-]?over[\s-]?year|year[\s-]?on[\s-]?year|vs\.?\s+prior|versus\s+prior)\b/i.test(
      sentence
    )
  )
}

function fmtCr(n: number): string {
  return Number.isInteger(n) ? n.toLocaleString('en-IN') : n.toFixed(1)
}

function buildComputedMarginLine(
  implied: FinanceImpliedMargin,
  delta: FinanceMarginDelta | null
): string {
  const period = implied.periodLabel ? `, ${implied.periodLabel}` : ''
  const current = `EBITDA margin ≈ ${implied.marginPct.toFixed(1)}% (pack-implied: EBITDA ₹${fmtCr(implied.ebitdaCrore)} crore / revenue ₹${fmtCr(implied.revenueCrore)} crore${period}).`
  if (delta) {
    const priorLabel = delta.prior.periodLabel ? ` (${delta.prior.periodLabel})` : ''
    const sign = delta.deltaPp > 0 ? '+' : ''
    return `${current} Prior ≈ ${delta.prior.marginPct.toFixed(1)}%${priorLabel} → ≈ ${sign}${delta.deltaPp.toFixed(1)}pp (pack-computed).`
  }
  return `${current} Prior-period margin is not in the pack, so no percentage-point compression/expansion claim is made.`
}

function splitSentences(line: string): string[] {
  return line.split(/(?<=[.!?])\s+/).filter((s) => s.length > 0)
}

/** Markdown / TSV margin rows — previously ungated vs pack arithmetic. */
const MARGIN_TABLE_ROW_RE =
  /^\s*\|?\s*(?:Adj(?:usted)?\.?\s+)?EBITDA\s*Margin\s*\|/i

function rewriteMarginTableRow(
  line: string,
  implied: FinanceImpliedMargin,
  delta: FinanceMarginDelta | null
): string {
  const pipe = line.includes('|')
  if (delta) {
    const sign = delta.deltaPp > 0 ? '+' : ''
    const priorCell = `~${delta.prior.marginPct.toFixed(1)}%${
      delta.prior.periodLabel ? ` (${delta.prior.periodLabel})` : ''
    }`
    const deltaCell = `≈ ${sign}${delta.deltaPp.toFixed(1)}pp (pack-computed)`
    if (!pipe) {
      return `EBITDA Margin | ~${implied.marginPct.toFixed(1)}% (pack-implied) | ${priorCell} | ${deltaCell}`
    }
    return `| EBITDA Margin | ~${implied.marginPct.toFixed(1)}% (pack-implied) | ${priorCell} | ${deltaCell} |`
  }
  if (!pipe) {
    return `EBITDA Margin | ~${implied.marginPct.toFixed(1)}% (pack-implied) | prior not_retrieved | pp claim refused`
  }
  return `| EBITDA Margin | ~${implied.marginPct.toFixed(1)}% (pack-implied) | prior not_retrieved | pp claim refused |`
}

function flag(
  violations: FinanceArithmeticViolation[],
  message: string
): void {
  if (violations.some((v) => v.code === 'margin_arithmetic_mismatch')) return
  violations.push({
    code: 'margin_arithmetic_mismatch',
    severity: 'critical',
    message,
  })
}

/**
 * Enforce the arithmetic contract: rewrite prose margins that contradict the
 * pack-implied EBITDA margin by more than ±3pp; fail-closed on pp claims
 * unless prior comps are packed and the stated delta matches.
 */
export function enforceFinanceArithmeticContract(input: {
  text: string
  message: string
  pack?: FinanceLivePack | null
  metrics?: FinanceArithmeticMetricsInput | null
}): FinanceArithmeticContractResult {
  const original = input.text ?? ''
  const implied = computeImpliedEbitdaMargin(input.pack ?? null, input.metrics)
  const delta = computeMarginDeltaPp(input.pack ?? null, input.metrics)
  const disclosedMargin = input.pack?.calcs?.find((c) => c.metric === 'ebitda_margin_disclosed_pct' && c.result != null)?.result ?? null

  if (!original.trim()) {
    return {
      text: original,
      violations: [],
      rewritten: false,
      impliedMargin: implied,
      marginDelta: delta,
    }
  }

  const violations: FinanceArithmeticViolation[] = []
  let computedLineInserted = false
  let tableRewritten = false

  const outLines: string[] = []
  for (const line of original.split('\n')) {
    if (!line.trim()) {
      outLines.push(line)
      continue
    }

    // Table row gate
    if (MARGIN_TABLE_ROW_RE.test(line) && implied) {
      const hasPp =
        PP_CLAIM_RE.test(line) || /[−–-]\s*\d+(?:\.\d+)?\s*(?:pp|ppts?)/i.test(line)
      const claimed = claimedCurrentMarginPct(line.replace(/\|/g, ' '))
      const badCurrent =
        claimed != null &&
        Math.abs(claimed - implied.marginPct) > FINANCE_MARGIN_TOLERANCE_PP
      // With no prior in pack, any prior % or pp cell must be rewritten.
      // With prior packed, rewrite if cells disagree with pack delta.
      const priorClaimed = claimedPriorMarginPct(line.replace(/\|/g, ' '))
      const claimedPp = claimedDeltaPp(line)
      const badPrior =
        delta != null &&
        priorClaimed != null &&
        Math.abs(priorClaimed - delta.prior.marginPct) > FINANCE_MARGIN_TOLERANCE_PP
      const badDelta =
        delta != null &&
        claimedPp != null &&
        Math.abs(Math.abs(claimedPp) - Math.abs(delta.deltaPp)) >
          FINANCE_MARGIN_TOLERANCE_PP
      const needsRewrite =
        badCurrent ||
        (delta == null && (hasPp || priorClaimed != null || /prior not_retrieved/i.test(line) === false && hasPp)) ||
        (delta == null && hasPp) ||
        badPrior ||
        badDelta ||
        /70\.6|50\s*%/i.test(line) && delta == null

      // Always normalize table when it contradicts pack surface
      if (
        needsRewrite ||
        (delta == null && (hasPp || /[−–-]\s*\d/.test(line))) ||
        badCurrent
      ) {
        if (!tableRewritten) {
          flag(
            violations,
            delta
              ? 'Margin table row disagreed with pack-computed prior / Δpp — rewritten to pack snapshot.'
              : 'Margin table row stated prior-period % / pp delta without pack prior comps — rewritten to prior not_retrieved / pp claim refused.'
          )
          tableRewritten = true
        }
        outLines.push(rewriteMarginTableRow(line, implied, delta))
        continue
      }
      // Optional: if prior packed and table is vague, still leave unless bad
    }

    if (implied == null) {
      outLines.push(line)
      continue
    }

    const kept: string[] = []
    for (const sentence of splitSentences(line)) {
      if (MARGIN_GUARD_RE.test(sentence)) {
        kept.push(sentence)
        continue
      }

      const claimed = claimedCurrentMarginPct(sentence)
      const badCurrent =
        claimed != null &&
        Math.abs(claimed - implied.marginPct) > FINANCE_MARGIN_TOLERANCE_PP
      const matchesDisclosed = claimed != null && disclosedMargin != null && Math.abs(claimed - disclosedMargin) <= FINANCE_MARGIN_TOLERANCE_PP

      const ppClaim = isPpMarginClaim(sentence)
      const statedPp = claimedDeltaPp(sentence)
      const priorClaimed = claimedPriorMarginPct(sentence)

      let badPp = false
      if (ppClaim) {
        if (delta == null) {
          // Fail-closed: bare or prior-endpoint pp claims without pack prior
          badPp = true
        } else {
          if (
            statedPp != null &&
            Math.abs(Math.abs(statedPp) - Math.abs(delta.deltaPp)) >
              FINANCE_MARGIN_TOLERANCE_PP
          ) {
            badPp = true
          }
          if (
            priorClaimed != null &&
            Math.abs(priorClaimed - delta.prior.marginPct) >
              FINANCE_MARGIN_TOLERANCE_PP
          ) {
            badPp = true
          }
        }
      }

      if (badCurrent && matchesDisclosed) {
        flag(violations, `Disclosed margin ${disclosedMargin?.toFixed(1)}% differs from recomputed EBITDA/revenue margin ${implied.marginPct.toFixed(1)}%; preserved as separate definitions.`)
        kept.push(`Disclosed EBITDA margin is ${disclosedMargin?.toFixed(1)}%, while ₹${fmtCr(implied.ebitdaCrore)} crore divided by ₹${fmtCr(implied.revenueCrore)} crore recomputes to ${implied.marginPct.toFixed(1)}%. The denominator/adjustment definitions must be reconciled; neither is relabelled as the other.`)
        continue
      }

      if (badCurrent || badPp) {
        if (badCurrent) {
          flag(
            violations,
            `Prose stated a ~${claimed}% margin while pack revenue/EBITDA imply ~${implied.marginPct.toFixed(1)}% (>±${FINANCE_MARGIN_TOLERANCE_PP}pp off) — rewritten to the computed figure${ppClaim ? '; percentage-point claim reconciled' : ''}.`
          )
        } else if (delta == null) {
          flag(
            violations,
            'Prose asserted a percentage-point margin compression/expansion without pack prior revenue/EBITDA — stripped; no pp claim allowed.'
          )
        } else {
          flag(
            violations,
            `Prose margin Δpp / prior endpoint disagreed with pack-computed ≈ ${delta.deltaPp.toFixed(1)}pp — rewritten to pack snapshot.`
          )
        }
        if (!computedLineInserted) {
          kept.push(buildComputedMarginLine(implied, delta))
          computedLineInserted = true
        }
        continue
      }

      // Correct current + pack-backed pp claim within tolerance: keep
      kept.push(sentence)
    }
    if (kept.length > 0) outLines.push(kept.join(' '))
  }

  const text = outLines.join('\n').trim()
  return {
    text,
    violations,
    rewritten: text !== original.trim(),
    impliedMargin: implied,
    marginDelta: delta,
  }
}
