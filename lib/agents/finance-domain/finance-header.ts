/**
 * Fix-2 — deterministic FINANCE HEADER owned by code.
 * Listing / ticker / mark / quote status / EV refuse / gaps are computed
 * server-side from registry + pack + compute — the model can never author
 * these fields, only the narrative that follows them.
 *
 * INTERNAL ONLY: inject into the model prompt. Never stream, persist, or
 * surface to the thinker via the store / client.
 */

import type { FinanceLiveField, FinanceLivePack } from './types'
import { computeValuationSnapshot } from './compute-valuation'
import { extractUserStatedMark } from './extract-live-fields'
import { detectFinanceMode } from './mode-intent'
import {
  resolveFinanceEntity,
  messageNeedsValuationSearch,
  reconcileListingWithEvidence,
  formatListingExchanges,
  type ResolveFinanceEntityOpts,
} from './multi-pass-search'
import {
  messageNeedsResultsSearch,
  financePackHasResultsFigures,
} from './results-fetch'

function packField(
  pack: FinanceLivePack | null | undefined,
  key: FinanceLiveField['key']
): FinanceLiveField | undefined {
  return pack?.fields.find((f) => f.key === key)
}

function isFilled(field: FinanceLiveField | undefined): boolean {
  return field?.status === 'filled' && Boolean(field.value?.trim())
}

/**
 * Fix-2 / R3 buffer rule: valuation, verdict, and results finance turns are
 * never streamed pre-rewrite (false-absence / invented multiples).
 */
export function shouldBufferFinanceTurn(
  message: string,
  opts?: { priorEntityHint?: string | null }
): boolean {
  if (messageNeedsValuationSearch(message)) return true
  if (messageNeedsResultsSearch(message, opts)) return true
  return detectFinanceMode(message).mode === 'verdict'
}

/**
 * Strip a FINANCE HEADER block from model / gated prose so it never reaches
 * the client even if the model copies the internal injection (or a prior
 * turn accidentally persisted it).
 */
export function stripFinanceHeaderFromUserText(text: string): string {
  const t = text ?? ''
  const start = t.search(/FINANCE HEADER \(server-authored/i)
  if (start < 0) return t

  const fromHeader = t.slice(start)
  // Prefer cut after Gaps line (last canonical header field)
  const gapsMatch = fromHeader.match(
    /Gaps \(not_retrieved\)\s*:[^\n]*(?:\n+|$)/i
  )
  if (gapsMatch && gapsMatch.index != null) {
    const after = fromHeader.slice(gapsMatch.index + gapsMatch[0].length)
    const before = t.slice(0, start)
    return `${before}${after}`.replace(/^\s+/, '').trimStart()
  }

  // Collapsed single-paragraph form: banner … Gaps: … then narrative
  const collapsed = fromHeader.match(
    /FINANCE HEADER \(server-authored[^]*?Gaps \(not_retrieved\)\s*:[^.]*?(?=\s{2,}|\n{2,}|[A-Z][a-z].{8,}|$)/i
  )
  if (collapsed && collapsed.index != null) {
    const after = fromHeader.slice(collapsed.index + collapsed[0].length)
    return `${t.slice(0, start)}${after}`.replace(/^\s+/, '').trimStart()
  }

  // Last resort: drop banner through first blank line
  const blank = fromHeader.search(/\n\s*\n/)
  if (blank >= 0) {
    return `${t.slice(0, start)}${fromHeader.slice(blank)}`.replace(/^\s+/, '').trimStart()
  }
  return t.slice(0, start).replace(/^\s+/, '').trimStart()
}

function buildResultsHeaderLine(
  pack: FinanceLivePack | null | undefined,
  message: string
): string {
  if (!messageNeedsResultsSearch(message, { priorEntityHint: pack?.entity })) {
    return 'n/a (ask does not require period-tagged P&L)'
  }
  const rev = packField(pack, 'revenue')
  const ebitda = packField(pack, 'ebitda_or_op')
  const pat = packField(pack, 'pat')
  const period = packField(pack, 'period')
  if (financePackHasResultsFigures(pack)) {
    const bits: string[] = []
    if (isFilled(period)) bits.push(period!.value!.trim())
    if (isFilled(rev)) bits.push(`revenue ${rev!.value!.trim()}`)
    if (isFilled(ebitda)) bits.push(`EBITDA ${ebitda!.value!.trim()}`)
    if (isFilled(pat)) bits.push(`PAT ${pat!.value!.trim()}`)
    return `filled (${bits.join('; ')})`
  }
  return 'not_retrieved (RESULTS MISS — period-tagged P&L missing after search; never infer unpublished)'
}

/**
 * Server-authored header block for finance turns. Every field is deterministic:
 * - Listing/ticker from registry/FACT/pack — never not_retrieved for a listed name.
 * - Mark from compute (market | user_stated | none) — never re-asked.
 * - Independent quote is filled | not_retrieved — a retrieval status, never "unlisted".
 * - EV/EBITDA from computeValuationSnapshot — value or REFUSED.
 */
export function buildFinanceDeterministicHeader(input: {
  message: string
  pack?: FinanceLivePack | null
  /** Session company when the ask omits the name ("Should I hold?") */
  priorEntityHint?: string | null
}): string {
  const message = input.message ?? ''
  const pack = input.pack ?? null
  const priorOpts: ResolveFinanceEntityOpts = {
    priorEntityHint: input.priorEntityHint ?? pack?.entity ?? null,
  }

  const entity = resolveFinanceEntity(message, priorOpts)
  const listing = pack?.raw_evidence?.trim()
    ? reconcileListingWithEvidence(entity.listing, pack.raw_evidence)
    : entity.listing
  const compute = pack ? computeValuationSnapshot(pack, message) : null

  // Listing — registry/FACT/pack owned; unknown stays unknown (≠ unlisted)
  let listingLine: string
  let tickerLine: string
  if (listing.status === 'listed') {
    const exchanges = formatListingExchanges(listing)
    listingLine = `LISTED (${exchanges})${listing.asOfNote ? ` — ${listing.asOfNote}` : ''}`
    tickerLine = exchanges
  } else if (listing.status === 'unlisted') {
    listingLine = `UNLISTED per registry${listing.asOfNote ? ` — ${listing.asOfNote}` : ''}`
    tickerLine = 'n/a (registry unlisted)'
  } else if (listing.status === 'unclear') {
    listingLine = `CONFLICT (${listing.asOfNote ?? 'registry vs evidence'}) — state the conflict, do not resolve from memory`
    tickerLine = formatListingExchanges(listing)
  } else {
    const packListing = packField(pack, 'listing_status')
    const packTicker = packField(pack, 'ticker')
    if (isFilled(packListing)) {
      listingLine = `${packListing!.value!.trim()} (from live pack)`
      tickerLine = isFilled(packTicker)
        ? packTicker!.value!.trim()
        : 'not_retrieved'
    } else {
      listingLine =
        'unknown (not in registry — retrieve exchanges before asserting; never assume private)'
      tickerLine = 'not_retrieved'
    }
  }

  // Mark — value + source (market | user_stated | none); user mark is never re-asked
  const markRaw = compute?.mark.raw ?? extractUserStatedMark(message)
  const markSource: 'market' | 'user_stated' | 'none' =
    markRaw == null
      ? 'none'
      : (compute?.mark.source ?? 'user_stated') === 'user_stated'
        ? 'user_stated'
        : 'market'
  const markLine =
    markRaw == null ? 'none' : `${markRaw.trim()} (source=${markSource})`

  // Independent quote — retrieval status only; filled requires a market-sourced price
  const lastPrice = packField(pack, 'last_price')
  const quoteLine =
    isFilled(lastPrice) && lastPrice!.source === 'market'
      ? `filled (${lastPrice!.value!.trim()})`
      : 'not_retrieved (independent quote missing this turn — retrieval gap only)'

  // EV/EBITDA — computed value or REFUSED, straight from compute
  let evLine: string
  if (compute?.impliedEvEbitda != null) {
    evLine = `~${compute.impliedEvEbitda.toFixed(1)}× (${compute.impliedMethod ?? 'computed'})`
  } else {
    const missing: string[] = []
    if (!compute || compute.marketCapCrore == null) missing.push('market_cap')
    if (!compute || compute.ebitdaCrore == null) missing.push('ebitda')
    if (compute && compute.marketCapCrore != null && compute.netDebtCrore == null) {
      missing.push('net_debt')
    }
    evLine = `REFUSED (${missing.length ? `${missing.join(', ')} not_retrieved` : 'inputs not_retrieved'} — do not invent multiples)`
  }
  const proxyLine =
    compute?.impliedEvEbitda == null && compute?.impliedMcapEbitda != null
      ? `~${compute.impliedMcapEbitda.toFixed(1)}× (${compute.impliedMethod ?? 'mcap/EBITDA proxy'})`
      : null

  const peersLine = isFilled(packField(pack, 'peers'))
    ? `filled (${packField(pack, 'peers')!.value!.trim().slice(0, 120)})`
    : 'not_retrieved'

  const resultsLine = buildResultsHeaderLine(pack, message)

  const gapKeys = pack
    ? pack.fields.filter((f) => f.status === 'not_retrieved').map((f) => f.key)
    : []
  const gapsLine = pack
    ? gapKeys.length
      ? gapKeys.join(', ')
      : 'none'
    : 'live pack not resolved this turn'

  const lines = [
    'FINANCE HEADER (server-authored — deterministic):',
    `Entity: ${entity.legal}`,
    `Listing: ${listingLine}`,
    `Ticker: ${tickerLine}`,
    `Mark: ${markLine}`,
    `Independent quote: ${quoteLine}`,
    `Results: ${resultsLine}`,
    `EV/EBITDA: ${evLine}`,
  ]
  if (proxyLine) lines.push(`MCAP/EBITDA proxy (NOT EV): ${proxyLine}`)
  lines.push(`Peers: ${peersLine}`)
  lines.push(`Gaps (not_retrieved): ${gapsLine}`)
  return lines.join('\n')
}
