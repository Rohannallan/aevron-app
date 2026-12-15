/**
 * Fix-1 — claim↔pack contract rewriter.
 * Rewrites the BODY of model prose against the live pack + registry + compute:
 * false unlisted (hard claims AND soft euphemisms), invented EV/peer multiples,
 * "not disclosed" for retrieval gaps, price re-asks, decision essays on
 * analysis asks. The rewritten body — not a CORRECTION footer — is the
 * user-facing authority.
 */

import type { FinanceLivePack } from './types'
import {
  computeValuationSnapshot,
  type ValuationComputeResult,
} from './compute-valuation'
import {
  resolveFinanceEntity,
  messageNeedsValuationSearch,
} from './multi-pass-search'
import {
  messageNeedsResultsSearch,
  financePackHasResultsFigures,
  formatFinanceResultsMissNote,
} from './results-fetch'
import { formatListingExchanges } from './listing-registry'
import { extractUserStatedMark } from './extract-live-fields'
import {
  enforceFinanceArithmeticContract,
  type FinanceArithmeticMetricsInput,
} from './arithmetic-contract'
import { enforceFinanceDecisionStructureContract } from './decision-structure-contract'
import { enforceFinanceIntegrityContract } from './integrity-contract'
import {
  enforceFinanceDecisionEvidenceContract,
  type FinanceDecisionEvidenceViolationCode,
} from './decision-evidence-contract'
import type { FinanceFinalQualityViolationCode } from './final-quality-contract'
import {
  enforceFinanceMetricIdentityContract,
  type FinanceMetricIdentityViolationCode,
} from './metric-identity-contract'
import { enforceFinanceNumericalIntegrityContract, type FinanceNumericalIntegrityViolationCode } from './numerical-integrity-contract'
import { enforceFinanceValuationBridgeContract, type FinanceValuationBridgeViolationCode } from './valuation-bridge-contract'

export type FinanceClaimViolationCode =
  | 'false_unlisted'
  | 'invented_peer_multiple'
  | 'invented_ev_multiple'
  | 'ask_user_price'
  | 'decision_on_analysis'
  | 'false_undisclosed'
  | 'false_absence'
  | 'invented_balance_sheet_gap'
  | 'evaded_direct_answer'
  | 'margin_arithmetic_mismatch'
  | 'price_levels_without_quote'
  | 'fake_ta_from_range'
  | 'target_upside_mismatch'
  | 'range_midpoint_mismatch'
  | 'stale_proof_point'
  | 'price_levels_without_model_basis'
  | 'margin_unit_conflict'
  | 'absurd_pb_ratio'
  | 'false_cash_gap'
  | 'usd_inr_unit_mix'
  | 'ncd_as_debt_unissued'
  | 'speculative_causation'
  | 'scenario_as_fact'
  | 'false_unresolved_disclosure'
  | 'false_accounting_claim'
  | 'verifier_block'
  | 'figure_not_in_pack'
  | 'ta_without_quote'
  | 'decision_without_framework'
  | 'pp_mismatch'
  | 'pp_without_prior'
  | 'ncd_debt_fact'
  | FinanceDecisionEvidenceViolationCode
  | FinanceFinalQualityViolationCode
  | FinanceMetricIdentityViolationCode
  | FinanceNumericalIntegrityViolationCode
  | FinanceValuationBridgeViolationCode

export type FinanceClaimViolation = {
  code: FinanceClaimViolationCode
  message: string
  severity: 'critical' | 'high'
}

export type FinanceClaimContractResult = {
  /** Rewritten body — user-facing authority */
  text: string
  violations: FinanceClaimViolation[]
  rewritten: boolean
  compute: ValuationComputeResult | null
}

// ── Pack / message predicates (shared with gate) ─────────────────────────────

export function listingIsListed(
  pack: FinanceLivePack | null | undefined,
  message: string
): boolean {
  const ent = resolveFinanceEntity(message)
  if (ent.listing.status === 'listed') return true
  const f = pack?.fields.find((x) => x.key === 'listing_status')
  if (f?.status === 'filled' && /listed/i.test(String(f.value)) && !/unlisted/i.test(String(f.value))) {
    return true
  }
  return false
}

export function peersFilled(pack: FinanceLivePack | null | undefined): boolean {
  const f = pack?.fields.find((x) => x.key === 'peers')
  return f?.status === 'filled' && Boolean(f.value?.trim())
}

export function isDecisionAsk(message: string): boolean {
  return (
    isHorizonAsk(message) ||
    /\b(should\s+i\s+(buy|sell|add|trim|exit|hold)|what\s+should\s+i\s+do|buy\s+or\s+sell|sell\s+or\s+buy|hold\s+or\s+sell|sell\s+or\s+hold|verdict|recommend)\b/i.test(
      message
    )
  )
}

/** "How long should I hold?" / holding-period asks — require a direct time answer first. */
export function isHorizonAsk(message: string): boolean {
  return /\b(how\s+long\s+(?:should|can|do)\s+i\s+hold|how\s+long\s+to\s+hold|holding\s+period|hold\s+(?:for\s+)?how\s+long|what(?:'s| is)\s+(?:my\s+)?(?:hold(?:ing)?\s+)?horizon|for\s+how\s+long\s+(?:should\s+i\s+)?hold)\b/i.test(
    message
  )
}

export function isAnalysisAsk(message: string): boolean {
  if (isDecisionAsk(message)) return false
  return (
    messageNeedsValuationSearch(message) ||
    /\b(stretched|fair|analyse|analyze|multiple|valuation)\b/i.test(message)
  )
}

/** Opening must state a time band (including contingent 3–5 year frames). */
const DIRECT_HORIZON_ANSWER_RE =
  /\b(?:hold\s+for|holding\s+period|horizon|for\s+(?:\d+|a\s+few|several|one|two|three)\s+(?:quarters?|years?|months?)|\d+\s*[–\-]\s*\d+\s+years?|\d+\s*[–\-]\s*\d+\s+year\b|multi-year|through\s+FY\s*\d{2,4}|until\s+(?:then|OCF|next|the)|provisional\s+multi-quarter|(?:years?|quarters?)\s+is\s+the\s+frame)\b/i

const FISHING_CLOSER_RE =
  /\b(?:what\s+do\s+you\s+already\s+know\s+about|do\s+you\s+have\s+(?:the\s+)?(?:OCF|IRR|coupon)|when\s+(?:the\s+)?(?:full\s+)?BSE\b[^.?\n]{0,40}\bfind\s+(?:two\s+)?numbers|pull\s+the\s+BSE\b[^.?\n]{0,60}\byourself)\b/i

function buildHorizonDirectAnswerLine(pack: FinanceLivePack | null): string {
  const hasPnl = financePackHasResultsFigures(pack)
  if (hasPnl) {
    return 'Direct answer: 3–5 year frame if OCF conversion is reasonable and debt cost stays below project IRR; shorter (or exit) if equity cash is structurally subordinated to debt service — OCF and NCD coupon from the next filing are the falsifiers.'
  }
  return 'Direct answer: cannot set a firm holding period yet — period-tagged results and/or OCF are not_retrieved; default is wait / no new capital until those anchors land, not a multi-year thesis on empty cash evidence.'
}

// ── false_unlisted: hard claims + soft euphemisms ────────────────────────────

/** Sentences that are already corrections / negations — never re-flag. */
const UNLISTED_GUARD_RE =
  /\bnot\s+unlisted\b|≠\s*unlisted|unlisted\s*≠|never\s+[^.\n]*\bunlisted\b|forbidden[^.\n]*\bunlisted\b|reframe\s+as\s+unlisted|(?<!not\s)exchange-listed/i

const UNLISTED_HARD_CLAIM_RES: RegExp[] = [
  /\bunlisted\b/i,
  /\bnot\s+(?:publicly\s+|exchange[-\s]|conventionally\s+)?listed\b/i,
  /\b(?:privately[\s-]held|private\s+company|no\s+stock\s+listing|gr[ea]y[\s-]market)\b/i,
]

/**
 * "no / does not have / cannot pull ... quote" euphemisms — must carry a
 * retrievable/live/secondary qualifier so "no price target" prose survives.
 */
const NO_QUOTE_NEG_RE =
  /\b(?:no|not\s+have|does\s+not\s+have|doesn'?t\s+have|do\s+not\s+have|without|lacks?|cannot\s+(?:pull|retrieve|get|find)|can'?t\s+(?:pull|retrieve|get|find)|unable\s+to\s+(?:pull|retrieve|find))\b[^.\n]{0,60}\b(?:quote|quotation)\b/i
const QUOTE_QUALIFIER_RE = /\b(?:retrievable|live|secondary)\b/i

const LISTING_STATUS_NOT_RETRIEVED_RE =
  /\blisting[\s_-]?status\b[^.\n]{0,15}\bnot[_\s-]?retrieved\b/i

const ONLY_ANCHOR_RE =
  /\b(?:only|sole)\s+(?:working|available|usable|reliable)?\s*(?:price\s+)?anchor\b|\bmark\s+is\s+the\s+only\b|\bonly\s+(?:price|number)\s+(?:we|i)\s+have\b/i

function isFalseUnlistedSentence(s: string): boolean {
  if (UNLISTED_GUARD_RE.test(s)) return false
  if (UNLISTED_HARD_CLAIM_RES.some((re) => re.test(s))) return true
  if (NO_QUOTE_NEG_RE.test(s) && QUOTE_QUALIFIER_RE.test(s)) return true
  if (LISTING_STATUS_NOT_RETRIEVED_RE.test(s)) return true
  if (ONLY_ANCHOR_RE.test(s)) return true
  return false
}

// ── invented EV / peer multiples ─────────────────────────────────────────────

/** Honest refusal shapes — never rewrite. */
const REFUSAL_CUE_RE =
  /\b(cannot\s+be\s+stated|refused|not_retrieved|do\s+not\s+(?:use|state|cite)|no\s+peer\s+multiple)\b/i

const EV_AFFIRMATIVE_RE =
  /\b(?:priced\s+at\s+(?:a\s+)?(?:~?\d|Nx|\d+\s*[-–]\s*\d+)\s*[x×]|~\s*\d+\s*[-–]\s*\d+\s*[x×]\s+(?:EV\/)?EBITDA|\d+\s*[-–]\s*\d+\s*[x×]\s+(?:forward\s+)?(?:EV\/)?EBITDA|EV\s*\/\s*EBITDA\s*(?:of|at|is|=|:)\s*~?\d|(?:trades?|trading|implies?)\s+at\s+(?:a\s+)?(?:~?\d+\s*[-–]\s*)?\d+(?:\.\d+)?\s*[x×])\b/i

const MULTIPLE_BAND_RE = /\b\d+\s*[-–]\s*\d+\s*[x×]\b/i
const MULTIPLE_CONTEXT_RE = /\b(EBITDA|multiple|forward|peer)\b/i

const PEER_NAMES_RE =
  /\b(Greenko|Torrent\s+Power|Adani\s+Green|peer(?:s)?\s+(?:like|such\s+as)|comparable\s+peers?)\b/i
const PEER_MULTIPLE_CONTEXT_RE =
  /\b(\d+\s*[-–]\s*\d+\s*[x×]|[x×]\s*EV|EV\s*\/\s*EBITDA|multiple)\b/i

function isInventedEvSentence(s: string): boolean {
  if (REFUSAL_CUE_RE.test(s)) return false
  if (EV_AFFIRMATIVE_RE.test(s)) return true
  return MULTIPLE_BAND_RE.test(s) && MULTIPLE_CONTEXT_RE.test(s)
}

function isInventedPeerSentence(s: string): boolean {
  if (REFUSAL_CUE_RE.test(s)) return false
  return PEER_NAMES_RE.test(s) && PEER_MULTIPLE_CONTEXT_RE.test(s)
}

// ── ask_user_price / decision_on_analysis / false_undisclosed ────────────────

const ASK_PRICE_RE =
  /\b(do\s+you\s+have\s+(?:a\s+)?(?:current\s+)?(?:market\s+)?price|what(?:'s| is)\s+(?:your|the)\s+(?:entry|mark|price)|instrument\s+type\s+you'?re\s+holding|provide\s+(?:a\s+)?(?:current\s+)?(?:market\s+)?price)\b/i

const DECISION_ESSAY_RE =
  /\b(my\s+read[^.]{0,40}\bhold\b|\bhold,?\s+but\s+conditionally\b|\bdo\s+not\s+add\b|\bdon'?t\s+add\b|\bsell\s+case\b|\bbuy\s+case\b|\bthe\s+hold\s+case\b|\brecommend\s+(?:holding|selling|buying|adding))\b/i

const UNDISCLOSED_RE =
  /\b(?:company\s+(?:did\s+not|didn'?t|has\s+not|hasn'?t|does\s+not|doesn'?t)\s+disclosed?|not\s+disclosed|undisclosed)\b/i
const UNDISCLOSED_ITEM_RE =
  /\b(OCF|FCF|operating\s+cash(?:\s+flow)?|free\s+cash\s+flow|net\s+debt|shares?\s+outstanding)\b/i

/** R2 — false absence: thin search ≠ unpublished / not filed. */
const FALSE_ABSENCE_RE =
  /\b(?:(?:do(?:es)?(?:\s+not|n['’]?t)|don['’]?t|doesn['’]?t)\s+appear\s+(?:to\s+be\s+)?(?:publicly\s+)?(?:filed|indexed|released)|not\s+(?:yet\s+)?(?:publicly\s+)?(?:filed|indexed|released|available\s+in\s+(?:the\s+)?(?:public\s+)?(?:domain|record))|filings?\s+(?:may\s+still\s+be\s+)?(?:in\s+the\s+)?(?:disclosure\s+)?pipeline|not\s+(?:yet\s+)?(?:in\s+)?(?:the\s+)?(?:public\s+)?(?:filing\s+)?index|haven['’]?t\s+(?:been\s+)?(?:filed|released|indexed)|hasn['’]?t\s+(?:been\s+)?(?:filed|released|indexed)|appear\s+publicly\s+(?:filed|indexed))\b/i

const BSE_HOMEWORK_RE =
  /\b(?:go\s+to\s+(?:the\s+)?BSE|pull\s+(?:the\s+)?(?:filing|results?)\s+(?:yourself|from\s+BSE)|bring\s+(?:the\s+)?numbers?\s+back|check\s+(?:the\s+)?BSE\s+(?:yourself|site|portal)|user\s+(?:should|can)\s+pull\s+(?:from\s+)?BSE|when\s+(?:the\s+)?(?:full\s+)?BSE\b[^.?\n]{0,80}\b(?:find|pull|get)\b|the\s+concrete\s+decision\s+in\s+front\s+of\s+you:\s*when\s+the\s+full\s+BSE)\b/i

/** Working-capital gap figures not owned by the pack — refuse invented ₹X. */
const WC_GAP_CLAIM_RE =
  /\bcurrent\s+liabilit(?:y|ies)\s+(?:exceed(?:s|ing)?|above|over)\s+current\s+assets\b[^.?\n]{0,40}(?:₹|Rs\.?|INR)?\s*[\d,.]+/i

const WC_GAP_REFUSAL_LINE =
  'Working-capital gap (current liabilities vs current assets): not_retrieved as a pack-owned figure this turn — do not state an exact ₹ crore gap from thin press.'

function undisclosedGapExists(pack: FinanceLivePack | null): boolean {
  const ocf = pack?.fields.find((f) => f.key === 'ocf_fcf')
  const debt = pack?.fields.find((f) => f.key === 'net_debt')
  return (
    (ocf != null && (ocf.status === 'not_retrieved' || ocf.status === 'unclear')) ||
    (debt != null && debt.status === 'not_retrieved') ||
    !ocf ||
    !debt
  )
}

function rewriteUndisclosedSentence(s: string): string {
  const body = s
    .replace(
      /\b(?:the\s+)?company\s+(?:did\s+not|didn'?t|has\s+not|hasn'?t|does\s+not|doesn'?t)\s+disclosed?\s+/gi,
      'search did not retrieve '
    )
    .replace(/\bnot\s+disclosed\b/gi, 'not_retrieved after search')
    .replace(/\bundisclosed\b/gi, 'not_retrieved after search')
    .replace(/[.!?]\s*$/, '')
  return `${body} (not_retrieved after search — retrieval gap, not proven non-disclosure).`
}

function resultsGapForFalseAbsence(
  pack: FinanceLivePack | null,
  message: string
): boolean {
  if (!messageNeedsResultsSearch(message)) return false
  return !financePackHasResultsFigures(pack)
}

// ── Replacement lines (idempotent: each carries its own refusal/guard cue) ───

function buildListingFactLine(
  pack: FinanceLivePack | null,
  message: string
): string {
  const ent = resolveFinanceEntity(message)
  let legal = ent.legal
  let exchanges = formatListingExchanges(ent.listing)
  if (ent.listing.status !== 'listed') {
    // Listed via pack listing_status (registry unknown)
    legal = pack?.entity ?? legal
    const ticker = pack?.fields.find((f) => f.key === 'ticker')
    exchanges =
      ticker?.status === 'filled' && ticker.value
        ? String(ticker.value)
        : 'per live pack'
  }
  const lastPrice = pack?.fields.find((f) => f.key === 'last_price')
  const independentQuote =
    lastPrice?.status === 'filled' && lastPrice.source === 'market'
  const base = `LISTING FACT: ${legal} is exchange-listed (${exchanges}).`
  return independentQuote
    ? base
    : `${base} Independent last_price=not_retrieved this turn — not unlisted.`
}

const EV_REFUSAL_LINE =
  'EV/EBITDA cannot be stated this turn — market_cap/net_debt are not_retrieved after search; no invented Nx bands.'
const PEER_REFUSAL_LINE =
  'Peer multiples: not_retrieved — no named peer bands can be cited.'
const ANALYSIS_SCOPE_LINE =
  'Scope: analysis only — the ask was analytical, so no add/trim/exit call is made here.'

function splitSentences(line: string): string[] {
  return line.split(/(?<=[.!?])\s+/).filter((s) => s.length > 0)
}

/**
 * Enforce the claim↔pack contract by rewriting the body in place.
 * Violations are reported for telemetry; the returned text is authoritative.
 */
export function enforceFinanceClaimContract(input: {
  text: string
  message: string
  pack?: FinanceLivePack | null
  /** Optional caller-normalized figures for the Fix-5 arithmetic gate */
  metrics?: FinanceArithmeticMetricsInput | null
}): FinanceClaimContractResult {
  const original = input.text ?? ''
  const message = input.message ?? ''
  const pack = input.pack ?? null
  const compute = pack ? computeValuationSnapshot(pack, message) : null
  const valuationAsk = messageNeedsValuationSearch(message)
  // No pack on a valuation ask ⇒ treat EV/peers as refused (fail-closed)
  const refuseEv = compute?.refuseEvMultiple === true || (compute == null && valuationAsk)
  const refusePeers =
    (compute?.refusePeerMultiples === true || (compute == null && valuationAsk)) &&
    !peersFilled(pack)
  const listed = listingIsListed(pack, message)
  const userMark = extractUserStatedMark(message)
  const analysisAsk = isAnalysisAsk(message)

  const violations: FinanceClaimViolation[] = []
  const addViolation = (
    code: FinanceClaimViolationCode,
    severity: 'critical' | 'high',
    msg: string
  ): void => {
    if (!violations.some((v) => v.code === code)) {
      violations.push({ code, severity, message: msg })
    }
  }

  const factLine = listed ? buildListingFactLine(pack, message) : null
  let factInserted = false
  let evInserted = false
  let peerInserted = false
  let markInserted = false
  let decisionStripped = false
  let resultsMissInserted = false
  const resultsGap = resultsGapForFalseAbsence(pack, message)
  const resultsMissLine = resultsGap
    ? formatFinanceResultsMissNote(resolveFinanceEntity(message))
    : null

  const outLines: string[] = []
  for (const line of original.split('\n')) {
    if (!line.trim()) {
      outLines.push(line)
      continue
    }
    const kept: string[] = []
    for (const sentence of splitSentences(line)) {
      // Invented working-capital ₹ gap (not a pack-owned field)
      if (WC_GAP_CLAIM_RE.test(sentence)) {
        addViolation(
          'invented_balance_sheet_gap',
          'high',
          'Body stated an exact current-liabilities-vs-assets ₹ gap that is not pack-owned — rewritten to not_retrieved.'
        )
        kept.push(WC_GAP_REFUSAL_LINE)
        continue
      }

      // R2 false_absence — "not filed / not indexed / go to BSE"
      if (
        resultsGap &&
        (FALSE_ABSENCE_RE.test(sentence) || BSE_HOMEWORK_RE.test(sentence))
      ) {
        addViolation(
          'false_absence',
          'critical',
          'Body claimed filings unpublished / not indexed / BSE homework while pack has RESULTS MISS / empty P&L — rewritten to typed not_retrieved.'
        )
        if (resultsMissLine && !resultsMissInserted) {
          kept.push(resultsMissLine)
          resultsMissInserted = true
        }
        continue
      }

      // false_unlisted — hard claims and soft euphemisms
      if (listed && isFalseUnlistedSentence(sentence)) {
        addViolation(
          'false_unlisted',
          'critical',
          'Body claimed unlisted / no live quote / listing_status not_retrieved while LISTING FACT / registry says exchange-listed — rewritten.'
        )
        if (factLine && !factInserted) {
          kept.push(factLine)
          factInserted = true
        }
        if (userMark && ONLY_ANCHOR_RE.test(sentence) && !markInserted) {
          kept.push(`Working mark: ${userMark} (user-stated).`)
          markInserted = true
        }
        continue
      }

      // invented EV / peer multiples
      const evHit = refuseEv && isInventedEvSentence(sentence)
      const peerHit = refusePeers && isInventedPeerSentence(sentence)
      if (evHit || peerHit) {
        if (evHit) {
          addViolation(
            'invented_ev_multiple',
            'critical',
            'Body stated EV/EBITDA or an Nx band while VALUATION COMPUTE refused EV/EBITDA — rewritten.'
          )
          if (!evInserted) {
            kept.push(EV_REFUSAL_LINE)
            evInserted = true
          }
        }
        if (peerHit) {
          addViolation(
            'invented_peer_multiple',
            'critical',
            'Body invented named peer multiples while peers are not_retrieved — rewritten.'
          )
          if (!peerInserted) {
            kept.push(PEER_REFUSAL_LINE)
            peerInserted = true
          }
        }
        continue
      }

      // ask_user_price — user already stated a mark
      if (userMark && ASK_PRICE_RE.test(sentence)) {
        addViolation(
          'ask_user_price',
          'high',
          'Body asked the user for a price/mark they already stated — rewritten.'
        )
        if (!markInserted) {
          kept.push(`Working mark: ${userMark} (user-stated) — no need to restate it.`)
          markInserted = true
        }
        continue
      }

      // decision_on_analysis — strip hold/add/sell essay cues
      if (analysisAsk && DECISION_ESSAY_RE.test(sentence)) {
        addViolation(
          'decision_on_analysis',
          'high',
          'Analysis ask received a hold/add/sell essay — decision cues stripped; analysis-only scope noted.'
        )
        decisionStripped = true
        continue
      }

      // false_undisclosed — in-place phrase rewrite
      if (
        UNDISCLOSED_RE.test(sentence) &&
        UNDISCLOSED_ITEM_RE.test(sentence) &&
        undisclosedGapExists(pack)
      ) {
        addViolation(
          'false_undisclosed',
          'high',
          'Body said undisclosed/not disclosed for items that are not_retrieved — rewritten to not_retrieved after search.'
        )
        kept.push(rewriteUndisclosedSentence(sentence))
        continue
      }

      kept.push(sentence)
    }
    if (kept.length > 0) outLines.push(kept.join(' '))
  }

  if (decisionStripped) {
    outLines.push('', ANALYSIS_SCOPE_LINE)
  }

  // Horizon / simple decision asks: refuse fishing closers ("what do you already know…")
  let body = outLines.join('\n').trim()
  if (isHorizonAsk(message) || isDecisionAsk(message)) {
    const lines = body.split('\n')
    const cleaned: string[] = []
    for (const line of lines) {
      if (FISHING_CLOSER_RE.test(line) || BSE_HOMEWORK_RE.test(line)) {
        addViolation(
          'evaded_direct_answer',
          'high',
          'Body closed with user-homework / fishing question instead of answering the ask — stripped.'
        )
        continue
      }
      cleaned.push(line)
    }
    body = cleaned.join('\n').trim()
  }

  // Horizon asks must open with a direct time answer — prepend if missing
  if (isHorizonAsk(message)) {
    const opening = body.slice(0, 480)
    if (!DIRECT_HORIZON_ANSWER_RE.test(opening)) {
      addViolation(
        'evaded_direct_answer',
        'critical',
        'Horizon ask ("how long should I hold") did not open with a direct holding-period answer — prepended.'
      )
      body = `${buildHorizonDirectAnswerLine(pack)}\n\n${body}`.trim()
    }
  }

  // FI3 identity and decision-language checks must see the original lines before
  // generic arithmetic/integrity rewriters can collapse a differently-defined ratio.
  const identity = enforceFinanceMetricIdentityContract({ text: body, message, pack })
  for (const violation of identity.violations) {
    addViolation(violation.code, violation.severity, violation.message)
  }
  const bridge = enforceFinanceValuationBridgeContract({ text: identity.text, message, pack })
  for (const violation of bridge.violations) addViolation(violation.code, violation.severity, violation.message)
  const numerical = enforceFinanceNumericalIntegrityContract({ text: bridge.text, pack })
  for (const violation of numerical.violations) addViolation(violation.code, violation.severity, violation.message)
  const decisionEvidence = enforceFinanceDecisionEvidenceContract({
    text: numerical.text,
    message,
    pack,
  })
  for (const v of decisionEvidence.violations) {
    addViolation(v.code, v.severity, v.message)
  }

  // Fix-5 — arithmetic hard gate: prose margins vs pack-implied EBITDA/revenue
  const arithmetic = enforceFinanceArithmeticContract({
    text: decisionEvidence.text,
    message,
    pack,
    metrics: input.metrics,
  })
  for (const v of arithmetic.violations) {
    addViolation(v.code, v.severity, v.message)
  }

  // ITC-feedback — decision/TA structure: no ₹ levels without quote, no fake TA,
  // no wrong TipRanks upside, no stale "next Q1" when Q1 already reported.
  const structure = enforceFinanceDecisionStructureContract({
    text: arithmetic.text,
    message,
    pack,
  })
  for (const v of structure.violations) {
    addViolation(v.code as FinanceClaimViolationCode, v.severity, v.message)
  }

  // Infosys-feedback — USD→crore, margin/unit conflict, absurd P/B, false cash gaps
  const integrity = enforceFinanceIntegrityContract({
    text: structure.text,
    message,
    pack,
  })
  for (const v of integrity.violations) {
    addViolation(v.code as FinanceClaimViolationCode, v.severity, v.message)
  }

  const text = integrity.text
  return {
    text,
    violations,
    rewritten: text !== original.trim(),
    compute,
  }
}
