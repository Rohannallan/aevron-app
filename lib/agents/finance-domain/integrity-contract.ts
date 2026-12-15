/**
 * Infosys-feedback integrity gates — currency/unit, margin vs EBITDA absurdity,
 * absurd P/B, and false "cash missing" when FCF/OCF is in the pack.
 */

import type { FinanceLivePack } from './types'
import { parseMoneyCrore } from './compute-valuation'

/** Local codes — avoid importing claim-contract (circular). */
export type IntegrityViolationCode =
  | 'margin_unit_conflict'
  | 'absurd_pb_ratio'
  | 'false_cash_gap'
  | 'usd_inr_unit_mix'
  | 'ncd_as_debt_unissued'

export type IntegrityViolation = {
  code: IntegrityViolationCode
  message: string
  severity: 'critical' | 'high'
}

export type IntegrityContractResult = {
  text: string
  violations: IntegrityViolation[]
  rewritten: boolean
}

const MARGIN_STATED_RES = [
  /\b(?:operating|op\.?|EBITDA)\s+margins?\b[^%\n]{0,48}~?\s*([\d]+(?:\.\d+)?)\s*%/gi,
  /~?\s*([\d]+(?:\.\d+)?)\s*%[^.\n]{0,48}\b(?:operating|op\.?|EBITDA)\s+margins?\b/gi,
]
const EBITDA_INR_RE =
  /\b(?:EBITDA|operating\s+profit|EBIT)\b[^.\n]{0,60}(?:₹|Rs\.?)\s*([\d,]+(?:\.\d+)?)\s*(?:crore|cr\.?)/i
const REVENUE_INR_RE =
  /\b(?:revenue|sales)\b[^.\n]{0,60}(?:₹|Rs\.?)\s*([\d,]+(?:\.\d+)?)\s*(?:crore|cr\.?)/i
const USD_AS_INR_HINT_RE =
  /\$\s*[\d,]+(?:\.\d+)?\s*(?:million|mn|billion|bn)\b[^.\n]{0,80}(?:₹|Rs\.?)\s*([\d,]+(?:\.\d+)?)\s*(?:crore|cr\.?)/i

const PB_RE =
  /P\s*\/\s*B[^0-9\n]{0,48}([\d]+(?:\.\d+)?)\s*[×xX]?/i

const CASH_MISSING_RE =
  /\b(OCF|FCF|operating\s+cash(?:\s*flow)?|free\s+cash(?:\s*flow)?|cash\s+bridge)\b[^.\n]{0,80}\b(not[_\s-]?retrieved|not\s+available|unavailable|missing|remains?\s+open|was\s+not\s+retrieved)\b/i

const MARGIN_CONFLICT_LINE =
  'INTEGRITY: Stated operating/EBITDA margin and the cited ₹ EBITDA/revenue cannot both be true (implied margin absurdly far from disclosed %). Prefer the disclosed margin and ₹ figures from the company release; discard USD→crore misreads.'

const PB_ABSURD_LINE =
  'INTEGRITY: Stated P/B is outside a sane band for this pack — refuse until book equity and market cap are consistently retrieved (typical large-cap P/B is single-digit to low-teens, not ~200×).'

const CASH_PRESENT_LINE =
  'Cash generation was retrieved: use the pack/evidence FCF (or OCF) figure — do not claim the cash bridge is missing. A detailed OCF bridge may still be open as a labeled gap.'

const NCD_NOT_DEBT_LINE =
  'NCD / debenture facility is not issued yet (board/shareholder approval only) — do not treat the facility amount as net debt or as a present-period cash inflow. If modeling fully drawn issuance, label it as a scenario: "if fully issued…".'

/** Prose that treats an unissued NCD as automatic net-debt increase. */
const NCD_AS_DEBT_RE =
  /\b(?:NCD|non[-\s]?convertible\s+debentures?)\b[^.\n]{0,100}\b(?:adds?\s+to\s+(?:net\s+)?debt|increas(?:es?|ing)\s+(?:net\s+)?debt|will\s+(?:add|raise|increase)\s+(?:net\s+)?debt|included?\s+in\s+net\s+debt|to\s+net\s+debt|net\s+debt\s+(?:of\s+)?(?:₹|Rs\.?)?\s*[\d,]+|\+?\s*₹?\s*[\d,.]+\s*(?:crore|cr\.?)\s+(?:of\s+)?(?:net\s+)?debt)\b/i

const NCD_NET_DEBT_PLUS_RE =
  /\bnet\s+debt\b[^.\n]{0,80}\b(?:NCD|non[-\s]?convertible|board[-\s]?approved)\b|\b(?:NCD|board[-\s]?approved\s+NCD)\b[^.\n]{0,60}\b(?:₹|Rs\.?)?\s*[\d,.]+\s*(?:crore|cr\.?)\b[^.\n]{0,40}\b(?:net\s+)?debt\b/i

const ABSURD_PB_MAX = 40
const MARGIN_CONFLICT_PP = 8

function packNcdNotIssued(pack: FinanceLivePack | null | undefined): boolean {
  if (!pack) return false
  const ncd = pack.facts?.find((f) => f.metric === 'ncd_facility')
  if (ncd) {
    const s = ncd.corporate_action_status ?? 'unknown'
    return s !== 'issued' && s !== 'completed'
  }
  const one = pack.fields.find((f) => f.key === 'one_offs')
  if (one?.status === 'filled' && /NCD/i.test(String(one.value))) {
    if (/\bstatus\s*=\s*issued\b/i.test(String(one.value))) return false
    if (
      /\b(board_approved|shareholder_approved|proposed|filed|status=unknown)\b/i.test(
        String(one.value)
      )
    ) {
      return true
    }
  }
  return false
}

function addViolation(
  violations: IntegrityViolation[],
  code: IntegrityViolationCode,
  severity: 'critical' | 'high',
  message: string
): void {
  if (!violations.some((v) => v.code === code)) {
    violations.push({ code, severity, message })
  }
}

function packHasCash(pack: FinanceLivePack | null | undefined): boolean {
  if (!pack) return false
  const f = pack.fields.find((x) => x.key === 'ocf_fcf')
  if (f?.status === 'filled' && f.value?.trim()) return true
  return /\b(FCF|free cash flow|operating cash flow|OCF)\b[^.\n]{0,40}(?:₹|Rs\.?)\s*[\d,]+/i.test(
    pack.raw_evidence ?? ''
  )
}

function packImpliedPb(pack: FinanceLivePack | null | undefined): number | null {
  if (!pack) return null
  const mcap = pack.fields.find((f) => f.key === 'market_cap')
  const mcapCr = mcap?.status === 'filled' ? parseMoneyCrore(mcap.value) : null
  const eq = pack.raw_evidence?.match(
    /(?:equity|shareholders['’]?\s+equity|book\s+value)[^₹\n]{0,60}(?:₹|Rs\.?)\s*([\d,]+(?:\.\d+)?)\s*(?:crore|cr\.?)/i
  )
  const equityCr = eq ? parseMoneyCrore(`₹${eq[1]} crore`) : null
  if (mcapCr != null && equityCr != null && equityCr > 0) return mcapCr / equityCr
  return null
}

/**
 * Hard integrity rewrites for Infosys-class data failures.
 */
export function enforceFinanceIntegrityContract(input: {
  text: string
  message: string
  pack?: FinanceLivePack | null
}): IntegrityContractResult {
  const original = (input.text ?? '').trim()
  const pack = input.pack ?? null
  const violations: IntegrityViolation[] = []
  const out: string[] = []
  let marginConflictInserted = false
  let pbInserted = false
  let cashInserted = false
  let ncdInserted = false
  const ncdGate = packNcdNotIssued(pack)

  const statedMargins: number[] = []
  for (const re of MARGIN_STATED_RES) {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(original)) != null) {
      const n = Number(m[1])
      if (Number.isFinite(n)) statedMargins.push(n)
    }
  }
  // Prefer the highest disclosed-style margin (e.g. 21.1%) over a bogus 0.2%
  const statedMargin =
    statedMargins.length > 0 ? Math.max(...statedMargins) : null
  const bodyEbitda = original.match(EBITDA_INR_RE)
  const bodyRev = original.match(REVENUE_INR_RE)
  const ebitdaCr = bodyEbitda ? Number(bodyEbitda[1]!.replace(/,/g, '')) : null
  const revCr = bodyRev ? Number(bodyRev[1]!.replace(/,/g, '')) : null

  for (const line of original.split('\n')) {
    if (!line.trim()) {
      out.push(line)
      continue
    }

    // Unissued NCD treated as net debt / automatic leverage add
    if (
      ncdGate &&
      (NCD_AS_DEBT_RE.test(line) || NCD_NET_DEBT_PLUS_RE.test(line))
    ) {
      addViolation(
        violations,
        'ncd_as_debt_unissued',
        'critical',
        'Body treated board-approved/unissued NCD as present net debt — rewritten.'
      )
      if (!ncdInserted) {
        out.push(NCD_NOT_DEBT_LINE)
        ncdInserted = true
      }
      continue
    }

    // False cash-missing when FCF/OCF is in pack/evidence
    if (CASH_MISSING_RE.test(line) && packHasCash(pack)) {
      addViolation(
        violations,
        'false_cash_gap',
        'critical',
        'Body claimed OCF/FCF/cash bridge missing while pack/evidence has cash figures — rewritten.'
      )
      if (!cashInserted) {
        const f = pack?.fields.find((x) => x.key === 'ocf_fcf')
        out.push(
          f?.value?.trim()
            ? `${CASH_PRESENT_LINE} Pack: ${f.value.trim()}.`
            : CASH_PRESENT_LINE
        )
        cashInserted = true
      }
      continue
    }

    // Absurd P/B
    const pb = line.match(PB_RE)
    if (pb) {
      const claimed = Number(pb[1])
      const implied = packImpliedPb(pack)
      if (
        Number.isFinite(claimed) &&
        (claimed > ABSURD_PB_MAX || (implied != null && Math.abs(claimed - implied) > 20))
      ) {
        addViolation(
          violations,
          'absurd_pb_ratio',
          'critical',
          `Body stated P/B ~${claimed}× which fails reasonableness` +
            (implied != null ? ` (pack-implied ~${implied.toFixed(1)}×)` : '') +
            ' — rewritten.'
        )
        if (!pbInserted) {
          out.push(
            implied != null
              ? `P/B ≈ ${implied.toFixed(1)}× from pack market_cap / equity (recomputed) — not ${claimed}×.`
              : PB_ABSURD_LINE
          )
          pbInserted = true
        }
        continue
      }
    }

    // Margin vs EBITDA ₹ absurdity (Infosys 21.1% vs ₹107.2 Cr / ~₹48k Cr rev).
    // Only fire on the USD-misread shape: high disclosed margin + tiny implied %.
    if (statedMargin != null && ebitdaCr != null && revCr != null && revCr > 0) {
      const implied = (ebitdaCr / revCr) * 100
      const lineHasBadEbitda = EBITDA_INR_RE.test(line)
      const lineHasTinyMargin =
        /margin/i.test(line) &&
        /([\d]+(?:\.\d+)?)\s*%/.test(line) &&
        Number(line.match(/([\d]+(?:\.\d+)?)\s*%/)?.[1]) < 5
      const usdMisreadShape = statedMargin >= 10 && implied < 5
      if (
        usdMisreadShape &&
        Math.abs(implied - statedMargin) > MARGIN_CONFLICT_PP &&
        (lineHasBadEbitda || lineHasTinyMargin)
      ) {
        addViolation(
          violations,
          'margin_unit_conflict',
          'critical',
          `Body pairs ~${statedMargin}% operating/EBITDA margin with ₹${ebitdaCr} Cr EBITDA on ₹${revCr} Cr revenue (implies ~${implied.toFixed(1)}%) — currency/unit integrity failure; rewritten.`
        )
        if (!marginConflictInserted) {
          out.push(
            `${MARGIN_CONFLICT_LINE} Disclosed margin ~${statedMargin}% on revenue ₹${revCr.toLocaleString('en-IN')} Cr implies EBITDA/op. profit ~₹${Math.round((statedMargin / 100) * revCr).toLocaleString('en-IN')} Cr — not ₹${ebitdaCr.toLocaleString('en-IN')} Cr.`
          )
          marginConflictInserted = true
        }
        continue
      }
    }

    // USD→INR misread hint in a single line
    if (USD_AS_INR_HINT_RE.test(line) && /EBITDA|operating profit|revenue/i.test(line)) {
      addViolation(
        violations,
        'usd_inr_unit_mix',
        'critical',
        'Body appears to convert a USD million figure into a tiny ₹ crore amount — refused.'
      )
      if (!marginConflictInserted) {
        out.push(
          'INTEGRITY: Do not convert $ million into ₹ crore via INR million scaling. Use the company ₹ crore line from the release.'
        )
        marginConflictInserted = true
      }
      continue
    }

    out.push(line)
  }

  const text = out.join('\n').trim()
  return { text, violations, rewritten: text !== original }
}
