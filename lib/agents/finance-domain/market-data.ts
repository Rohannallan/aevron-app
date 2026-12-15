/**
 * Market-data vendor abstraction.
 *
 * Fix-3 policy — real quote path for registry-listed / locked tickers:
 * - Configured default stays 'web_search' (env FINANCE_QUOTE_VENDOR unset),
 *   BUT the resolve path auto-attempts the free Yahoo chart endpoint for
 *   listed tickers with a known symbol (see quote-vendor.ts). web_search is
 *   backup evidence for filings — never proof that "no market exists".
 * - FINANCE_QUOTE_VENDOR=yahoo forces the vendor attempt everywhere;
 *   FINANCE_QUOTE_VENDOR=web_search explicitly opts out of live fetches.
 * - Vendor failure is fail-closed: source='unavailable', last_price=null —
 *   NEVER an invented price, NEVER reframed as unlisted.
 */

import type { FinanceLiveField } from './types'
import type { FinanceListingMeta } from './listing-registry'
import {
  getCachedQuote,
  quoteCacheKey,
  setCachedQuote,
} from './quote-cache'

export type FinanceQuoteSnapshot = {
  symbol: string
  last_price: number | null
  currency: string | null
  change_pct: number | null
  as_of: string
  source: 'web_search' | 'polygon' | 'yahoo' | 'unavailable'
  /** Raw market cap in currency units when the vendor meta exposes it */
  market_cap?: number | null
  /** Session volume when the vendor meta exposes it (e.g. Yahoo regularMarketVolume) */
  volume?: number | null
  raw_note?: string
}

/**
 * Parse a quote-like snapshot from web search notes when no paid vendor is configured.
 * Returns unavailable if nothing parseable — never invents a price.
 */
export function quoteSnapshotFromWebEvidence(
  evidence: string,
  symbolHint?: string | null
): FinanceQuoteSnapshot {
  const as_of = new Date().toISOString()
  const priceM = evidence.match(
    /(?:last|latest|current|trades?(?:\s+at)?|price)[^\n₹Rs$]{0,30}(?:₹|Rs\.?|\$)\s*([\d,.]+)/i
  )
  const chgM = evidence.match(/([\-+]?\d+(?:\.\d+)?)\s*%\s*(?:today|session|day)/i)
  const currency = /₹|Rs\.?/i.test(priceM?.[0] ?? '')
    ? 'INR'
    : /\$/.test(priceM?.[0] ?? '')
      ? 'USD'
      : null

  if (!priceM) {
    return {
      symbol: symbolHint ?? 'unknown',
      last_price: null,
      currency,
      change_pct: null,
      as_of,
      source: 'unavailable',
      raw_note: 'No parseable live price in evidence',
    }
  }

  const last_price = Number(String(priceM[1]).replace(/,/g, ''))
  return {
    symbol: symbolHint ?? 'unknown',
    last_price: Number.isFinite(last_price) ? last_price : null,
    currency,
    change_pct: chgM ? Number(chgM[1]) : null,
    as_of,
    source: 'web_search',
    raw_note: priceM[0].slice(0, 120),
  }
}

export function formatQuoteSnapshotBlock(q: FinanceQuoteSnapshot): string {
  if (q.source === 'unavailable' || q.last_price == null) {
    return `QUOTE VENDOR: unavailable — do not invent a live price. as_of=${q.as_of}`
  }
  const vol =
    q.volume != null && Number.isFinite(q.volume) && q.volume > 0
      ? ` volume=${Math.round(q.volume).toLocaleString('en-IN')}`
      : ''
  return `QUOTE SNAPSHOT (${q.source}): ${q.symbol} last=${q.currency ?? ''} ${q.last_price}${q.change_pct != null ? ` (${q.change_pct}%)` : ''}${vol} as_of=${q.as_of}`
}

/**
 * Configured vendor. Default stays 'web_search' when env is unset — but the
 * resolve path still auto-attempts yahoo for registry-listed tickers with a
 * known symbol (shouldAttemptQuoteVendor in quote-vendor.ts). Set
 * FINANCE_QUOTE_VENDOR=web_search explicitly to opt out of live fetches.
 */
export function getConfiguredQuoteVendor(): 'web_search' | 'polygon' | 'yahoo' {
  const v = (process.env.FINANCE_QUOTE_VENDOR ?? 'web_search').toLowerCase()
  if (v === 'polygon' || v === 'yahoo') return v
  return 'web_search'
}

// ── Fix-3: Yahoo free-quote path ──────────────────────────────────────────────

export type FetchFinanceQuoteSnapshotInput = {
  /** Bare exchange symbol, e.g. NVDA, CLEANMAX */
  symbol?: string | null
  /** Exchange hint when no registry listing: NSE | BSE | NASDAQ | NYSE */
  exchange?: string | null
  /** Registry/locked listing — preferred source of exchange suffixes */
  listing?: FinanceListingMeta | null
  /** Total fetch budget across candidates (default ~5s) */
  timeoutMs?: number
  /** Injectable for offline audits — defaults to global fetch (undici) */
  fetchImpl?: typeof fetch
}

/**
 * Yahoo chart symbols to try, in order: US listings plain (NVDA), NSE with
 * `.NS` (CLEANMAX.NS), BSE numeric codes with `.BO` (544717.BO).
 */
export function yahooSymbolCandidates(input: {
  symbol?: string | null
  exchange?: string | null
  listing?: FinanceListingMeta | null
}): string[] {
  const out: string[] = []
  const push = (s: string | null | undefined) => {
    const t = (s ?? '').trim().toUpperCase()
    if (t && !out.includes(t)) out.push(t)
  }

  const listing = input.listing
  if (listing) {
    push(listing.nasdaq)
    push(listing.nyse)
    if (listing.nse) push(`${listing.nse}.NS`)
    if (listing.bse) push(`${listing.bse}.BO`)
    // Bare registry ticker with no exchange columns — try as-is last
    if (!listing.nasdaq && !listing.nyse && !listing.nse && !listing.bse) {
      push(listing.ticker)
    }
  }

  const sym = (input.symbol ?? '').trim().toUpperCase()
  if (sym) {
    const ex = (input.exchange ?? '').trim().toUpperCase()
    if (ex === 'NSE' && !sym.includes('.')) push(`${sym}.NS`)
    else if (ex === 'BSE' && !sym.includes('.')) push(`${sym}.BO`)
    else push(sym)
  }

  return out.slice(0, 5)
}

function currencyFromYahoo(code: string | null): string | null {
  if (!code) return null
  return code.toUpperCase()
}

/**
 * Pure parse of a Yahoo v8 chart JSON body → snapshot. Exported for offline
 * audits. Returns null when the body has no usable regularMarketPrice.
 */
export function parseYahooChartMeta(
  body: unknown,
  requestedSymbol: string
): FinanceQuoteSnapshot | null {
  const meta = (body as { chart?: { result?: Array<{ meta?: Record<string, unknown> }> } })
    ?.chart?.result?.[0]?.meta
  if (!meta) return null

  const price = typeof meta.regularMarketPrice === 'number' ? meta.regularMarketPrice : null
  if (price == null || !Number.isFinite(price) || price <= 0) return null

  const prevClose =
    typeof meta.chartPreviousClose === 'number' && meta.chartPreviousClose > 0
      ? meta.chartPreviousClose
      : null
  const change_pct =
    prevClose != null ? Number((((price - prevClose) / prevClose) * 100).toFixed(2)) : null

  const asOfSecs = typeof meta.regularMarketTime === 'number' ? meta.regularMarketTime : null
  const as_of = asOfSecs ? new Date(asOfSecs * 1000).toISOString() : new Date().toISOString()

  const volume =
    typeof meta.regularMarketVolume === 'number' &&
    Number.isFinite(meta.regularMarketVolume) &&
    meta.regularMarketVolume > 0
      ? meta.regularMarketVolume
      : null

  return {
    symbol: typeof meta.symbol === 'string' ? meta.symbol : requestedSymbol,
    last_price: price,
    currency: currencyFromYahoo(typeof meta.currency === 'string' ? meta.currency : null),
    change_pct,
    as_of,
    source: 'yahoo',
    market_cap: typeof meta.marketCap === 'number' ? meta.marketCap : null,
    volume,
    raw_note: `yahoo chart ${requestedSymbol}`,
  }
}

async function fetchYahooChartOnce(
  symbol: string,
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<FinanceQuoteSnapshot | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}`,
      {
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      }
    )
    if (!res.ok) return null
    return parseYahooChartMeta(await res.json(), symbol)
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Fetch a live quote for a listed ticker via the free Yahoo chart endpoint.
 * Resilient: bounded total budget, every error swallowed. On failure returns
 * source='unavailable' / last_price=null — never an invented price, and the
 * caller must never read failure as "unlisted" (Fix-2 header owns that).
 */
export async function fetchFinanceQuoteSnapshot(
  input: FetchFinanceQuoteSnapshotInput
): Promise<FinanceQuoteSnapshot> {
  const candidates = yahooSymbolCandidates(input)
  const cacheKey = quoteCacheKey(candidates)
  const cached = getCachedQuote(cacheKey)
  if (cached) {
    console.log(`[finance-quote] cache_hit key=${cacheKey} last=${cached.last_price}`)
    return cached
  }

  const fetchImpl = input.fetchImpl ?? globalThis.fetch
  // PR1: slightly longer budget + more symbol candidates for India NSE/BSE.
  const budgetMs = input.timeoutMs ?? 6000
  const deadline = Date.now() + budgetMs

  if (candidates.length > 0 && typeof fetchImpl === 'function') {
    for (const sym of candidates) {
      const remaining = deadline - Date.now()
      if (remaining <= 250) break
      const snap = await fetchYahooChartOnce(sym, Math.min(4000, remaining), fetchImpl)
      if (snap) {
        setCachedQuote(cacheKey, snap)
        console.log(
          `[finance-quote] vendor_ok symbol=${snap.symbol} last=${snap.last_price} source=${snap.source}`
        )
        return snap
      }
    }
  }

  return {
    symbol: candidates[0] ?? input.symbol ?? 'unknown',
    last_price: null,
    currency: null,
    change_pct: null,
    as_of: new Date().toISOString(),
    source: 'unavailable',
    raw_note: candidates.length
      ? `yahoo fetch failed for ${candidates.join(', ')} — retrieval gap, not unlisted`
      : 'no symbol candidates for vendor fetch',
  }
}

function formatSnapshotPrice(snapshot: FinanceQuoteSnapshot): string {
  const p = snapshot.last_price!
  const rendered = p >= 1000 ? p.toLocaleString('en-IN') : String(p)
  if (snapshot.currency === 'INR') return `₹${rendered}`
  if (snapshot.currency === 'USD') return `$${rendered}`
  return snapshot.currency ? `${rendered} ${snapshot.currency}` : rendered
}

function formatSnapshotMarketCap(snapshot: FinanceQuoteSnapshot): string | null {
  const mc = snapshot.market_cap
  if (mc == null || !Number.isFinite(mc) || mc <= 0) return null
  if (snapshot.currency === 'INR') return `₹${Math.round(mc / 1e7).toLocaleString('en-IN')} crore`
  if (snapshot.currency === 'USD') return `$${(mc / 1e9).toFixed(1)} billion`
  return null
}

/**
 * Pure overlay of a vendor snapshot onto live-pack fields (offline-testable).
 * - source='yahoo' with a price → last_price filled source='market' (market
 *   quote supersedes a user_stated mark), ticker filled if empty, market_cap /
 *   session_change filled if empty and the meta exposed them.
 * - source='unavailable' / null price → fields returned UNCHANGED: listing is
 *   never wiped, a user_stated mark is preserved, no price is invented.
 */
export function applyQuoteSnapshotToFields(
  fields: FinanceLiveField[],
  snapshot: FinanceQuoteSnapshot
): FinanceLiveField[] {
  if (snapshot.source === 'unavailable' || snapshot.last_price == null) {
    return fields
  }

  const next = [...fields]
  const upsert = (
    key: FinanceLiveField['key'],
    value: string,
    opts?: { period?: string | null; onlyIfEmpty?: boolean }
  ) => {
    const idx = next.findIndex((f) => f.key === key)
    const row: FinanceLiveField = {
      key,
      status: 'filled',
      value: value.slice(0, 200),
      period: opts?.period ?? null,
      source: 'market',
    }
    if (idx >= 0) {
      const cur = next[idx]!
      if (opts?.onlyIfEmpty && cur.status === 'filled' && cur.value?.trim()) return
      next[idx] = row
    } else {
      next.push(row)
    }
  }

  upsert('last_price', `${formatSnapshotPrice(snapshot)} (${snapshot.source} ${snapshot.symbol})`, {
    period: 'spot',
  })

  const baseSymbol = snapshot.symbol.replace(/\.(NS|BO)$/i, '')
  if (baseSymbol) upsert('ticker', baseSymbol, { onlyIfEmpty: true })

  const mcap = formatSnapshotMarketCap(snapshot)
  if (mcap) upsert('market_cap', `${mcap} (${snapshot.source})`, { onlyIfEmpty: true })

  if (snapshot.change_pct != null) {
    upsert('session_change', `${snapshot.change_pct}% session`, { onlyIfEmpty: true })
  }

  return next
}
