/**
 * ITC-feedback gates — fail-closed structure for decision / TA / third-party targets.
 * Precise ₹ levels, fake TA from 52w-only, wrong upside %, and stale "next Q1"
 * proof points must not survive when the pack cannot support them.
 */

import type { FinanceLivePack } from './types'
import { extractUserStatedMark } from './extract-live-fields'

/** Local codes — avoid importing claim-contract (circular). */
export type DecisionStructureViolationCode =
  | 'price_levels_without_quote'
  | 'fake_ta_from_range'
  | 'target_upside_mismatch'
  | 'range_midpoint_mismatch'
  | 'stale_proof_point'
  | 'price_levels_without_model_basis'

export type DecisionStructureViolation = {
  code: DecisionStructureViolationCode
  message: string
  severity: 'critical' | 'high'
}

export type DecisionStructureContractResult = {
  text: string
  violations: DecisionStructureViolation[]
  rewritten: boolean
}

const PRICE_LEVEL_LINE_RE =
  /\b(accumulat\w*|entry|entries|buy\s+zone|support(?:\s+zone)?|resistance|invalidation|stop(?:\s*-?\s*loss)?|do\s+not\s+chase|tranche|tranches)\b[^.\n]{0,80}[₹Rs]?\s*[\d,]{2,7}(?:\s*[–—-]\s*[₹Rs]?[\d,]{2,7})?/i

const FAKE_TA_FROM_RANGE_RE =
  /\b(52[\s-]?week|annual\s+range).{0,120}\b(support|resistance|accumulation|distribution|floor|held\s+as\s+a\s+floor)\b/i

const MIDPOINT_CLAIM_RE =
  /\b(midpoint|mid[\s-]?point)\b[^.\n]{0,60}(₹|Rs\.?)?\s*([\d,]{2,7})(?:\s*[–—-]\s*(?:₹|Rs\.?)?\s*([\d,]{2,7}))?/i

const RANGE_BOUNDS_RE =
  /52[\s-]?week\s+range[^.\n]{0,40}(?:₹|Rs\.?)?\s*([\d,]{2,7})\s*[–—-]\s*(?:₹|Rs\.?)?\s*([\d,]{2,7})/i

const TARGET_UPSIDE_RE =
  /\b(?:TipRanks|consensus|analyst)\b[^.\n]{0,160}(?:price\s+)?target[^.\n]{0,60}(?:₹|Rs\.?)?\s*([\d,]{2,7})[^.\n]{0,80}([\d]+(?:\.\d+)?)\s*%\+?\s*upside/i
const TARGET_UPSIDE_ALT_RE =
  /(?:₹|Rs\.?)\s*([\d,]{2,7})\s+target[^.\n]{0,80}(?:around|~|about|represents?)\s*([\d]+(?:\.\d+)?)\s*%\+?\s*upside/i

const NEXT_PROOF_Q_RE =
  /\b(next\s+proof\s+point|next\s+event\s+to\s+monitor|watch\s+for)\b[^.\n]{0,80}\b(Q([1-4])\s*FY?\s*(\d{2,4}))\b/i

const PRICE_LEVEL_REFUSAL =
  'PRICE LEVELS REFUSED: Independent last_price was not_retrieved this turn — no precise entry / support / resistance / invalidation ₹ bands. Retrieve a live or end-of-day quote first; range context alone is not a trade structure.'
const PRICE_MODEL_REFUSAL =
  'ENTRY PRICE REFUSED: A live quote establishes the current price, not fair value or support. No entry range is issued until a DCF/project cash-flow valuation, equity-IRR margin of safety, or verified chart/volume support calculation is present.'

const FAKE_TA_REFUSAL =
  'TECHNICAL STRUCTURE NOT ESTABLISHED: A 52-week high/low is range context only — not proven support/resistance, accumulation, or distribution without chart history and volume.'

const STALE_PROOF_REFUSAL =
  'PROOF POINT STALE: That quarter is already in the evidence / live pack — do not call it the "next" catalyst. Analyse what reported, then name the next future proof point.'

function parseInrNumber(raw: string): number | null {
  const n = Number(String(raw).replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

/** Pull first ₹/plain number from a pack last_price value like "₹287 (yahoo ITC.NS)". */
function parsePriceFromFieldValue(value: string | null | undefined): number | null {
  if (!value?.trim()) return null
  const m = value.match(/(?:₹|Rs\.?\s*)?\s*([\d]{2,3}(?:,\d{2,3})*(?:\.\d+)?|[\d]{2,7}(?:\.\d+)?)/)
  return m ? parseInrNumber(m[1]!) : null
}

function independentQuoteFilled(pack: FinanceLivePack | null | undefined): boolean {
  const lastPrice = pack?.fields.find((f) => f.key === 'last_price')
  return lastPrice?.status === 'filled' && lastPrice.source === 'market'
}

function packPeriodBlob(pack: FinanceLivePack | null | undefined): string {
  if (!pack) return ''
  const bits = [
    typeof pack.entity === 'string' ? pack.entity : '',
    ...pack.fields.map((f) => `${f.key}:${f.period ?? ''}:${f.value ?? ''}`),
    pack.raw_evidence?.slice(0, 4000) ?? '',
  ]
  return bits.join('\n')
}

function periodAlreadyReported(pack: FinanceLivePack | null | undefined, qLabel: string): boolean {
  const blob = packPeriodBlob(pack)
  if (!blob.trim()) return false
  const m = qLabel.match(/Q([1-4])\s*FY?\s*(\d{2,4})/i)
  if (!m) return false
  const q = m[1]!
  const fy = m[2]!
  const fyShort = fy.length === 4 ? fy.slice(-2) : fy
  const re = new RegExp(`Q${q}\\s*FY?\\s*0?${fyShort}\\b|Q${q}\\s*FY?\\s*${fy}\\b`, 'i')
  return re.test(blob)
}

function addViolation(
  violations: DecisionStructureViolation[],
  code: DecisionStructureViolationCode,
  severity: 'critical' | 'high',
  message: string
): void {
  if (!violations.some((v) => v.code === code)) {
    violations.push({ code, severity, message })
  }
}

/**
 * Rewrite decision/TA structure that the pack cannot support.
 */
export function enforceFinanceDecisionStructureContract(input: {
  text: string
  message: string
  pack?: FinanceLivePack | null
}): DecisionStructureContractResult {
  const original = (input.text ?? '').trim()
  const pack = input.pack ?? null
  const message = input.message ?? ''
  const violations: DecisionStructureViolation[] = []
  const hasQuote = independentQuoteFilled(pack)
  const userMark = extractUserStatedMark(message)
  const hasWorkingMark = hasQuote || Boolean(userMark)
  const hasPriceModelBasis = Boolean(pack?.calcs?.some((c) =>
    c.result != null && /(?:dcf|fair_value|equity_irr|margin_of_safety|technical_support)/i.test(c.metric)
  ))

  const body = original
  const outLines: string[] = []
  let priceRefusalInserted = false
  let taRefusalInserted = false
  let staleProofInserted = false

  for (const line of body.split('\n')) {
    if (!line.trim()) {
      outLines.push(line)
      continue
    }

    // Stale next-proof-point for a quarter already in the pack
    const proof = line.match(NEXT_PROOF_Q_RE)
    if (proof && periodAlreadyReported(pack, proof[2]!)) {
      addViolation(
        violations,
        'stale_proof_point',
        'critical',
        'Body called an already-reported quarter the "next proof point" — rewritten.'
      )
      if (!staleProofInserted) {
        outLines.push(STALE_PROOF_REFUSAL)
        staleProofInserted = true
      }
      continue
    }

    // TipRanks / consensus / generic target upside arithmetic
    const upsideHit = line.match(TARGET_UPSIDE_RE) ?? line.match(TARGET_UPSIDE_ALT_RE)
    if (upsideHit) {
      const target = parseInrNumber(upsideHit[1]!)
      const statedPct = Number(upsideHit[2])
      const markField = pack?.fields.find((f) => f.key === 'last_price')
      const markFromPack =
        markField?.status === 'filled' && markField.value
          ? parsePriceFromFieldValue(String(markField.value))
          : null
      // Prefer market quote mark; else try to parse an apparent level from nearby prose
      let mark = markFromPack
      if (mark == null && userMark) {
        mark = parsePriceFromFieldValue(userMark)
      }
      if (mark == null) {
        const near = line.match(/(?:at|near|from)\s*(?:₹|Rs\.?)?\s*([\d,]{2,7})/i)
        if (near) mark = parseInrNumber(near[1]!)
      }
      if (target != null && mark != null && mark > 0 && Number.isFinite(statedPct)) {
        const implied = ((target - mark) / mark) * 100
        if (Math.abs(implied - statedPct) > 5) {
          addViolation(
            violations,
            'target_upside_mismatch',
            'critical',
            `Body claimed ~${statedPct}% upside to target ₹${target} from ~₹${mark}, but arithmetic implies ~${implied.toFixed(0)}% — rewritten.`
          )
          outLines.push(
            `Analyst/consensus target ₹${target.toLocaleString('en-IN')} vs working mark ~₹${mark.toLocaleString('en-IN')} ⇒ ~${implied.toFixed(0)}% upside (recomputed) — not ${statedPct}%. Third-party targets remain estimates, not pack-owned fair value.`
          )
          continue
        }
      }
    }

    // Fake TA: 52w range treated as support/resistance/accumulation
    if (FAKE_TA_FROM_RANGE_RE.test(line) && !/range\s+position\s+alone\s+is\s+not\s+valuation\s+support|not\s+(?:proven\s+)?support/i.test(line)) {
      addViolation(
        violations,
        'fake_ta_from_range',
        'critical',
        'Body treated 52-week range as established support/resistance or accumulation — rewritten.'
      )
      if (!taRefusalInserted) {
        outLines.push(FAKE_TA_REFUSAL)
        taRefusalInserted = true
      }
      continue
    }

    // Midpoint of annual range with wrong arithmetic
    const mid = line.match(MIDPOINT_CLAIM_RE)
    const bounds = body.match(RANGE_BOUNDS_RE)
    if (mid && bounds && mid[3]) {
      const lo = parseInrNumber(bounds[1]!)
      const hi = parseInrNumber(bounds[2]!)
      const claimedLo = parseInrNumber(mid[3]!)
      const claimedHi = mid[4] ? parseInrNumber(mid[4]!) : claimedLo
      if (lo != null && hi != null && claimedLo != null) {
        const trueMid = (lo + hi) / 2
        const claimedMid =
          claimedHi != null && claimedHi !== claimedLo
            ? (claimedLo + claimedHi) / 2
            : claimedLo
        if (Math.abs(trueMid - claimedMid) > 15) {
          addViolation(
            violations,
            'range_midpoint_mismatch',
            'high',
            `Body misstated the midpoint of the 52-week range (true ~₹${Math.round(trueMid)}) — rewritten.`
          )
          outLines.push(
            `52-week range midpoint is ~₹${Math.round(trueMid).toLocaleString('en-IN')} ((${lo}+${hi})/2) — not ₹${claimedLo.toLocaleString('en-IN')}${claimedHi && claimedHi !== claimedLo ? `–${claimedHi.toLocaleString('en-IN')}` : ''}. Midpoint ≠ support/resistance.`
          )
          continue
        }
      }
    }

    if (PRICE_LEVEL_LINE_RE.test(line) && !hasPriceModelBasis) {
      addViolation(violations, 'price_levels_without_model_basis', 'critical', 'Body gave a precise entry/accumulation range without a valuation, equity-return, margin-of-safety, or technical-support model.')
      if (!priceRefusalInserted) { outLines.push(hasWorkingMark ? PRICE_MODEL_REFUSAL : PRICE_LEVEL_REFUSAL); priceRefusalInserted = true }
      continue
    }

    // Precise price levels without independent quote or user mark
    if (!hasWorkingMark && PRICE_LEVEL_LINE_RE.test(line)) {
      addViolation(
        violations,
        'price_levels_without_quote',
        'critical',
        'Body gave precise entry/support/resistance/invalidation ₹ levels while independent quote was not_retrieved — rewritten.'
      )
      if (!priceRefusalInserted) {
        outLines.push(PRICE_LEVEL_REFUSAL)
        priceRefusalInserted = true
      }
      continue
    }

    outLines.push(line)
  }

  const text = outLines.join('\n').trim()
  return {
    text,
    violations,
    rewritten: text !== original,
  }
}
