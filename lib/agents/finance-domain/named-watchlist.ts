/**
 * Named stock watchlists — user listed specific tickers/companies to check.
 *
 * Distinct from exchange-wide "give me the list matching criteria" asks
 * (isFinanceResultListAsk), which cannot be answered with a live universe.
 */

import {
  FINANCE_COMPANY_ALIASES,
  FINANCE_ENTITY_RESOLVE_STOPWORDS,
  isFinanceEntityStopPhrase,
} from './entity-resolve'
import {
  FINANCE_LISTING_BY_ALIAS,
  listingMetaForAlias,
  type FinanceListingMeta,
} from './listing-registry'
import {
  fetchFinanceQuoteSnapshot,
  formatQuoteSnapshotBlock,
  type FinanceQuoteSnapshot,
} from './market-data'

/** Cap per turn — each name needs a real quote/search. */
export const FINANCE_NAMED_WATCHLIST_CAP = 20

const EXCHANGE_TOKENS = new Set([
  'NSE',
  'BSE',
  'NASDAQ',
  'NYSE',
  'RSI',
  'MACD',
  'SMA',
  'EMA',
  'VWAP',
  'PE',
  'PB',
  'EPS',
  'IPO',
  'FCF',
  'OCF',
  'PAT',
  'EBITDA',
  'USD',
  'INR',
  'CEO',
  'CFO',
  'ATM',
  'ITM',
  'OTM',
])

export type NamedWatchlistEntity = {
  raw: string
  aliasKey: string | null
  legal: string
  ticker: string | null
  listing: FinanceListingMeta
}

export type NamedWatchlistExtraction = {
  entities: NamedWatchlistEntity[]
  truncated: boolean
  /** Raw tokens considered before resolve/cap */
  candidateCount: number
}

function normalizeToken(raw: string): string {
  return raw.replace(/^[,;:|\-–—]+|[,;:|\-–—]+$/g, '').trim()
}

function collectRawCandidates(message: string): string[] {
  const out: string[] = []
  const push = (raw: string) => {
    const t = normalizeToken(raw)
    if (!t || t.length < 2 || t.length > 48) return
    out.push(t)
  }

  // Slash-separated ticker groups: RELIANCE/TCS/INFY
  for (const m of message.matchAll(
    /\b([A-Za-z][A-Za-z0-9.&-]{1,20}(?:\s*\/\s*[A-Za-z][A-Za-z0-9.&-]{1,20}){1,19})\b/g
  )) {
    for (const part of m[1]!.split(/\s*\/\s*/)) push(part)
  }

  // Comma / "and" lists — after a colon (watchlist / stocks / volume: A, B, C)
  const listChunk =
    message.match(
      /(?:stocks?|tickers?|names?|watchlist|check|for|volume)\s*[:\-–—]\s*([^\n.!?]{8,400})/i
    )?.[1] ??
    message.match(/:\s*([A-Z][A-Z0-9.&-]{1,20}(?:\s*[,;/]\s*[A-Z][A-Z0-9.&-]{1,20}){2,})\b/)?.[1] ??
    null
  if (listChunk) {
    for (const part of listChunk.split(/\s*(?:,|;|\band\b|\n)\s*/i)) push(part)
  }

  // ALLCAPS exchange tickers
  for (const m of message.matchAll(/\b([A-Z]{2,12}(?:-[A-Z]{1,6})?)\b/g)) {
    push(m[1]!)
  }

  // Known alias keys as whole words
  for (const key of Object.keys(FINANCE_COMPANY_ALIASES)) {
    if (new RegExp(`\\b${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(message)) {
      push(key)
    }
  }

  // Title-ish multi-word brands already in aliases (e.g. "HDFC Bank")
  for (const [key, expansions] of Object.entries(FINANCE_COMPANY_ALIASES)) {
    for (const exp of expansions) {
      if (exp.split(/\s+/).length >= 2 && message.toLowerCase().includes(exp.toLowerCase())) {
        push(key)
      }
    }
  }

  return out
}

function resolveCandidate(raw: string): NamedWatchlistEntity | null {
  const cleaned = normalizeToken(raw)
  if (!cleaned) return null
  const upper = cleaned.toUpperCase()
  const lower = cleaned.toLowerCase().replace(/[^a-z0-9]+/g, '')

  if (EXCHANGE_TOKENS.has(upper)) return null
  if (FINANCE_ENTITY_RESOLVE_STOPWORDS.has(cleaned.toLowerCase())) return null

  // Bare ALLCAPS / ticker-like tokens (incl. 2-letter NSE names like LT) —
  // before isFinanceEntityStopPhrase, which treats length≤2 as filler.
  if (/^[A-Z][A-Z0-9-]{1,11}$/.test(upper) && upper.length >= 2 && upper.length <= 12) {
    // Prefer registry match when present
    for (const [alias, listing] of Object.entries(FINANCE_LISTING_BY_ALIAS)) {
      const tickers = [listing.ticker, listing.nse, listing.nasdaq, listing.nyse]
        .filter(Boolean)
        .map((t) => String(t).toUpperCase())
      if (tickers.includes(upper)) {
        return {
          raw: cleaned,
          aliasKey: alias,
          legal: FINANCE_COMPANY_ALIASES[alias]?.[0] ?? upper,
          ticker: listing.ticker ?? listing.nse ?? listing.nasdaq ?? upper,
          listing,
        }
      }
    }
    return {
      raw: cleaned,
      aliasKey: null,
      legal: upper,
      ticker: upper,
      listing: {
        status: 'listed',
        ticker: upper,
        nse: upper,
        asOfNote: `user-named ticker ${upper} (NSE assumed for quote attempt)`,
      },
    }
  }

  if (isFinanceEntityStopPhrase(cleaned)) return null

  // Exact alias key
  if (FINANCE_COMPANY_ALIASES[lower]) {
    const listing = listingMetaForAlias(lower)
    return {
      raw: cleaned,
      aliasKey: lower,
      legal: FINANCE_COMPANY_ALIASES[lower]![0]!,
      ticker: listing.ticker ?? listing.nse ?? listing.nasdaq ?? null,
      listing,
    }
  }

  // Match registry ticker / NSE / NASDAQ codes (mixed-case names already handled above for ALLCAPS)
  for (const [alias, listing] of Object.entries(FINANCE_LISTING_BY_ALIAS)) {
    const tickers = [listing.ticker, listing.nse, listing.nasdaq, listing.nyse]
      .filter(Boolean)
      .map((t) => String(t).toUpperCase())
    if (tickers.includes(upper)) {
      return {
        raw: cleaned,
        aliasKey: alias,
        legal: FINANCE_COMPANY_ALIASES[alias]?.[0] ?? upper,
        ticker: listing.ticker ?? listing.nse ?? listing.nasdaq ?? upper,
        listing,
      }
    }
  }

  // Expansion containment (e.g. "Reliance Industries")
  for (const [alias, expansions] of Object.entries(FINANCE_COMPANY_ALIASES)) {
    if (
      expansions.some(
        (e) =>
          e.toLowerCase() === cleaned.toLowerCase() ||
          (cleaned.length >= 5 && e.toLowerCase().includes(cleaned.toLowerCase()))
      )
    ) {
      const listing = listingMetaForAlias(alias)
      return {
        raw: cleaned,
        aliasKey: alias,
        legal: expansions[0]!,
        ticker: listing.ticker ?? listing.nse ?? null,
        listing,
      }
    }
  }

  return null
}

export function extractNamedFinanceWatchlistEntities(
  message: string,
  opts?: { cap?: number }
): NamedWatchlistExtraction {
  const cap = opts?.cap ?? FINANCE_NAMED_WATCHLIST_CAP
  const candidates = collectRawCandidates(message)
  const seen = new Set<string>()
  const entities: NamedWatchlistEntity[] = []

  for (const raw of candidates) {
    const resolved = resolveCandidate(raw)
    if (!resolved) continue
    const dedupe =
      resolved.aliasKey ??
      resolved.ticker?.toUpperCase() ??
      resolved.legal.toLowerCase()
    if (seen.has(dedupe)) continue
    seen.add(dedupe)
    entities.push(resolved)
    if (entities.length >= cap) {
      return { entities, truncated: true, candidateCount: candidates.length }
    }
  }

  return {
    entities,
    truncated: false,
    candidateCount: candidates.length,
  }
}

/**
 * User named specific issuers to check (watchlist), not "find whoever matches
 * across the exchange". Requires ≥2 resolved names.
 */
export function isFinanceNamedWatchlistAsk(message: string): boolean {
  const { entities } = extractNamedFinanceWatchlistEntities(message)
  return entities.length >= 2
}

export type FinanceCriteriaVerifiability = {
  checkableViaQuoteOrSearch: string[]
  notVerifiableViaSearch: string[]
}

/** Which stated criteria can / cannot be verified without bulk OHLCV history. */
export function classifyFinanceWatchlistCriteria(
  message: string
): FinanceCriteriaVerifiability {
  const checkableViaQuoteOrSearch: string[] = [
    'last/current price (quote or reputable search)',
  ]
  const notVerifiableViaSearch: string[] = []

  if (/\bvolume\b/i.test(message)) {
    checkableViaQuoteOrSearch.push(
      'session volume when the quote vendor exposes it; otherwise only when a cited web_search/fetch_page source states it'
    )
  }
  if (/\b(?:overbought|oversold|RSI|MACD|SMA|EMA|moving\s+averages?|bollinger|stochastic)\b/i.test(message)) {
    notVerifiableViaSearch.push(
      'RSI / MACD / SMA / overbought-oversold — not computable from web_search or fetch_page alone (needs OHLC history)'
    )
  }
  if (/\b(?:P\/E|PE\b|market\s+cap|valuation)\b/i.test(message)) {
    checkableViaQuoteOrSearch.push(
      'P/E or market cap only when explicitly stated by a retrieved source this turn'
    )
  }

  return { checkableViaQuoteOrSearch, notVerifiableViaSearch }
}

export function buildNamedWatchlistPhraseBlock(
  message: string,
  extraction: NamedWatchlistExtraction
): string {
  const criteria = classifyFinanceWatchlistCriteria(message)
  const names = extraction.entities
    .map((e) => e.ticker ?? e.legal)
    .join(', ')
  const lines = [
    'NAMED WATCHLIST ASK (user-named issuers — NOT an exchange-wide screen):',
    `- Named entities this turn (cap ${FINANCE_NAMED_WATCHLIST_CAP}): ${names || '(none resolved)'}`,
    extraction.truncated
      ? `- List truncated to first ${FINANCE_NAMED_WATCHLIST_CAP} names — say so if the user listed more.`
      : null,
    '- Answer with real, current, cited data per named stock. Do NOT emit the exchange-wide live-universe capability disclosure (that disclosure is only for unbounded market screens).',
    '- Do NOT generate Python / screener code unless they explicitly asked for code.',
    '- Use NAMED WATCHLIST QUOTES (if present) + web_search / fetch_page for price and any volume figures a source actually states.',
    `- Checkable this way: ${criteria.checkableViaQuoteOrSearch.join('; ')}`,
    criteria.notVerifiableViaSearch.length
      ? `- NOT verifiable this turn (say so explicitly per stock / once for the batch): ${criteria.notVerifiableViaSearch.join('; ')}`
      : '- No indicator criteria that require OHLC history were detected.',
    '- Never invent RSI/MACD/SMA values. Never silently omit a criterion the user asked about.',
  ]
  return lines.filter(Boolean).join('\n')
}

export async function fetchNamedWatchlistQuotes(
  entities: NamedWatchlistEntity[],
  opts?: { fetchSnapshot?: typeof fetchFinanceQuoteSnapshot }
): Promise<Array<{ entity: NamedWatchlistEntity; snapshot: FinanceQuoteSnapshot }>> {
  const fetchSnapshot = opts?.fetchSnapshot ?? fetchFinanceQuoteSnapshot
  const capped = entities.slice(0, FINANCE_NAMED_WATCHLIST_CAP)
  const rows = await Promise.all(
    capped.map(async (entity) => {
      const snapshot = await fetchSnapshot({
        symbol: entity.ticker,
        listing: entity.listing,
        exchange: entity.listing.nse ? 'NSE' : entity.listing.nasdaq ? 'NASDAQ' : null,
      })
      return { entity, snapshot }
    })
  )
  return rows
}

export function formatNamedWatchlistQuoteEvidence(
  rows: Array<{ entity: NamedWatchlistEntity; snapshot: FinanceQuoteSnapshot }>
): string {
  if (!rows.length) return ''
  const lines = [
    'NAMED WATCHLIST QUOTES (server-fetched — cite these; do not invent competing prices):',
  ]
  for (const { entity, snapshot } of rows) {
    const label = entity.ticker ?? entity.legal
    lines.push(`- ${label}: ${formatQuoteSnapshotBlock(snapshot)}`)
  }
  return lines.join('\n')
}
