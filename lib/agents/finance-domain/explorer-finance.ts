/**
 * Explorer × finance — search budgets, injection, personality-safe phrases.
 */

import type { FinanceMode, FinanceModeDetection } from './types'
import {
  financeModeLabel,
  isFinanceResultListAsk,
} from './mode-intent'
import {
  buildNamedWatchlistPhraseBlock,
  extractNamedFinanceWatchlistEntities,
  isFinanceNamedWatchlistAsk,
} from './named-watchlist'
import { formatLiveFieldChecklist } from './live-fields'
import { buildFinanceConceptBlock } from './concept-modules'
import { messageNeedsValuationSearch } from './multi-pass-search'
import { isDecisionAsk, isHorizonAsk } from './claim-contract'

export const FINANCE_EXPLORER_SEARCH_TIMEOUT_MS = 90_000
export const FINANCE_EXPLORER_MAX_RESULTS = 8
export const FINANCE_EXPLORER_MAX_QUERY_WORDS = 14
/** Finance replies often need two companies / period tables — keep above converse (1200). */
export const FINANCE_EXPLORER_TOKEN_FLOOR = 4500
/** Code / screener / methodology turns need full artifact room — not a quote-sized budget. */
export const FINANCE_EXPLORER_CODE_TOKEN_FLOOR = 8000

export type FinanceExplorerTokenFloorOpts = {
  /** deliver_artifact / screener / methodology — raise above quote-sized floor */
  codeOrMethodology?: boolean
}

/** Raise turn plan output budget for finance domain asks so streaming is not cut mid-sentence. */
export function applyFinanceExplorerTokenFloor(
  maxTokens: number,
  opts?: FinanceExplorerTokenFloorOpts
): number {
  const floor = opts?.codeOrMethodology
    ? FINANCE_EXPLORER_CODE_TOKEN_FLOOR
    : FINANCE_EXPLORER_TOKEN_FLOOR
  return Math.max(maxTokens, floor)
}

export function financeSearchQueryHint(mode: FinanceMode, message: string): string {
  const clipped = message.trim().slice(0, 120)
  switch (mode) {
    case 'technical':
      return `${clipped} live stock price support resistance NSE BSE`
    case 'sector':
      return `${clipped} sector peers industry outlook`
    case 'verdict':
      return `${clipped} latest earnings results press release revenue PAT valuation share price`
    case 'fundamental':
      return `${clipped} latest earnings results press release PTI cash flow valuation`
    default:
      return messageNeedsValuationSearch(message)
        ? `${clipped} NSE BSE share price market cap latest results`
        : `${clipped} quarterly results press release revenue profit`
  }
}

export function buildExplorerFinancePhraseBlock(
  detection: FinanceModeDetection,
  message?: string
): string {
  const mode = detection.mode
  const valuationAsk = message ? messageNeedsValuationSearch(message) : false
  const lines: string[] = [
    'EXPLORER × FINANCE (personality intact — thinking partner, not a broker)',
    `Detected mode: ${financeModeLabel(mode)} (signals: ${detection.signals.join(', ') || 'stance'})`,
    '',
    'VOICE:',
    '- Answer what was asked FIRST in plain language — then optional steelman / gaps. Do not open by reframing their question away.',
    '- Max one clarifying question if mode was ambiguous — then proceed with labeled gaps. Never end with "what do you already know about…".',
    '- AUTHORITY: FINANCE HEADER, LISTING FACT, and VALUATION COMPUTE are INTERNAL control-plane blocks — authoritative over parametric memory; narrate from them, never paste/quote the FINANCE HEADER into the reply, never restate listing / quote / EV differently, never fill their gaps from memory.',
    '- Forbidden (one list): unlisted / private / no-quote claims against LISTING FACT (unknown ≠ unlisted); EV/EBITDA, "priced at Nx", or named peer bands when VALUATION COMPUTE says REFUSED or peers not_retrieved; asking for a price when search is available; telling the user to pull BSE filings themselves.',
    '- If the user already stated a price/mark (e.g. "At ₹1,350"), treat that as the working mark — do NOT ask them to restate it.',
    '- Thin pack after expanding-radius multi-pass under the LEGAL name = say search was thin; discard wrong-company / ticker-collision hits — they are not proof of non-existence. Press/IR period-tagged figures ARE live evidence.',
    '- Analysis asks (stretched / fair / multiple / at ₹X): compute + labeled gaps only — no hold / add / sell essay or BUY/SELL schema unless they asked what to do now; offer the call as an optional handoff.',
    '',
  ]

  if (message && isFinanceNamedWatchlistAsk(message)) {
    const extraction = extractNamedFinanceWatchlistEntities(message)
    lines.push(buildNamedWatchlistPhraseBlock(message, extraction))
  } else if (message && isFinanceResultListAsk(message)) {
    lines.push(
      'RESULT-LIST ASK (matching tickers / names — answer-first):',
      '- They asked for the list of matching stocks, NOT Python / screener code.',
      '- Sentence 1: answer directly — if this turn has no grounded screened universe, say clearly you cannot return a live complete matching list from this session (no live multi-criteria universe screener wired).',
      '- Do NOT silently ship a code artifact, yfinance script, or methodology essay as a substitute.',
      '- Optional one short offer: you can sketch filter logic / code IF they ask for code — only after the capability disclosure.',
      '- Keep it short; no fake ticker lists invented from memory.'
    )
  } else if (message && isHorizonAsk(message)) {
    lines.push(
      'HORIZON ASK (how long to hold): Sentence 1 must be a direct holding-period answer (e.g. provisional multi-quarter hold / multi-year if X / wait). Then ≤2 short paragraphs on the load-bearing condition (usually OCF vs EBITDA). No Eternal/Dixon arc essays. No homework closers.'
    )
  } else if (mode === 'verdict' || (message && isDecisionAsk(message))) {
    lines.push(
      'They asked for a decision. Open with the call (hold / trim / exit / wait) in sentence 1, then assumptions + one falsifier. Peer voice, not "as your financial advisor". Obey VALUATION COMPUTE refuse rules. Keep it short.',
      'DECISION HYGIENE: One primary reporting period first (label FY/Q/TTM). No precise accumulate/invalidation ₹ bands when Independent quote=not_retrieved. next_proof_point must be FUTURE vs pack period — never a quarter already in evidence. Upside % to TipRanks/consensus targets must equal (target−mark)/mark.'
    )
  } else if (mode === 'technical') {
    lines.push(
      'Technical mode: live price and structure first — support, resistance, invalidation — not a valuation essay unless they asked mixed.',
      'TA HYGIENE: Independent quote required before any ₹ support/resistance/entry/invalidation. 52-week high/low is range context only — never call it established support, accumulation, or distribution without chart history.'
    )
  } else if (mode === 'sector') {
    lines.push(
      'Sector lens: structure, peers, cycle — not a single-name deep dive unless they want both. Peer multiples only from live pack.'
    )
  } else if (valuationAsk) {
    lines.push(
      'Valuation/analysis ask: lead with listing + mark + what VALUATION COMPUTE allows. FY targets and Q×4 only as labeled scenarios. Gaps = not_retrieved, not "undisclosed". No trade call.'
    )
  } else {
    lines.push(
      'Fundamental/company: filings and cash first; multiples only with period labeled and compute permission; graph delta over re-essay. No forced trade call.',
      'PERIOD HYGIENE: Declare one primary period (e.g. FY26 or Q1 FY27) before mixing FY/TTM/Q figures. Do not present demerged segments (e.g. hotels post-demerger) as current operating divisions unless the pack says so.'
    )
  }

  lines.push('')
  lines.push(formatLiveFieldChecklist(mode, { valuationAsk }))
  lines.push('')
  lines.push(buildFinanceConceptBlock(mode))

  return lines.join('\n')
}

/** Always inject live search on finance turns — do not gate on turn-plan world-knowledge shapes. */
export function shouldAlwaysInjectFinanceSearch(isFinanceTurn: boolean): boolean {
  return isFinanceTurn
}
