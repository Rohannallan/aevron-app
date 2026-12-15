/**
 * Expanding-radius finance web search.
 *
 * Radius grows until on-target figure-bearing evidence is found or the budget is spent:
 *   R1 legal/primary + period
 *   R2 national press / wires
 *   R3 IR / PDF / filings
 *   R4 trade press / sector media
 *   R5 alternate names + calendar year
 *   R6 wide net (statement / unaudited / guidance)
 *   R7+ adaptive follow-ups generated from what failed
 */

import type { SearchResult } from '@/app/agents/explorer-types'
import { executeSearch, serializeSearchResults } from '@/app/agents/explorer-search'
import { detectFinanceMode, isFinanceCodeOrMethodologyAsk } from './mode-intent'
import type { FinanceMode } from './types'
import { extractUserStatedMark } from './extract-live-fields'
import {
  buildFinanceListingFactBlock,
  listingMetaForAlias,
  reconcileListingWithEvidence,
  applyListingRegistryToFields,
  formatListingExchanges,
  type FinanceListingMeta,
} from './listing-registry'

import {
  FINANCE_COMPANY_ALIASES,
  resolveFinanceEntityClosest,
  isFinanceEntityStopPhrase,
} from './entity-resolve'

export type { FinanceListingMeta, FinanceListingStatus } from './listing-registry'
export {
  buildFinanceListingFactBlock,
  listingMetaForAlias,
  reconcileListingWithEvidence,
  applyListingRegistryToFields,
  FINANCE_LISTING_BY_ALIAS,
  formatListingExchanges,
} from './listing-registry'

/** Known short names → legal / brand expansions (Fix-0: lives in entity-resolve). */
const COMPANY_ALIASES = FINANCE_COMPANY_ALIASES

/** Known colliding entities — discard when the ask matches the alias key. */
const WRONG_ENTITY_RE: Record<string, RegExp> = {
  cleanmax: /clean energy fuels|\bCLNE\b|nasdaq:\s*clne|nyse:\s*clne/i,
}

/** Right-entity cues for known aliases (must appear for on-target). */
const RIGHT_ENTITY_CUE: Record<string, RegExp> = {
  cleanmax: /enviro|clean\s*max|₹|crore|rs\.?\s*[\d,.]+?\s*cr|india/i,
}

export const FINANCE_MULTI_PASS_MAX = 7
export const FINANCE_MULTI_PASS_RESULTS_PER = 6
export const FINANCE_MULTI_PASS_MERGED_CAP = 14
/** Wall-clock budget for all finance search passes combined (Explorer + Tier-3). */
export const FINANCE_MULTI_PASS_TIMEOUT_MS = 90_000
/** Soft budget before starting adaptive (R7+) follow-ups. */
export const FINANCE_MULTI_PASS_ADAPTIVE_RESERVE_MS = 25_000

const PRESS_OUTLETS =
  'Economic Times OR PTI OR "Business Line" OR Reuters OR Bloomberg OR "CNBC" OR "Mint"'
const TRADE_OUTLETS =
  'SaurEnergy OR SolarQuarter OR Energetica OR "Moneycontrol" OR "Business Standard" OR LiveMint'
const IR_CUES =
  'investor presentation OR "press release" OR "financial results" OR "unaudited results" OR IR PDF'

function indiaFyShortLabel(now = new Date()): string {
  const y = now.getFullYear()
  const m = now.getMonth()
  const fyEndYear = m >= 3 ? y + 1 : y
  return String(fyEndYear).slice(-2)
}

function calendarYear(now = new Date()): number {
  return now.getFullYear()
}

/** True when the ask needs a mark / multiple / valuation search (not just P&L). */
export function messageNeedsValuationSearch(message: string): boolean {
  // Screener / code criteria often mention P/E, market cap, share price as
  // filter fields — that is not a live valuation ask for a named issuer.
  if (isFinanceCodeOrMethodologyAsk(message)) return false
  return (
    extractUserStatedMark(message) != null ||
    /(?:₹|Rs\.?|\$)\s*[\d,.]+/.test(message) ||
    /\b(stretched|fair(?:\s+value)?|overvalued|undervalued|multiple|valuation|EV\/EBITDA|P\/E|share\s+price|market\s+cap|entry(?:\s+price)?|implied\s+EBITDA|cheap|expensive|priced\s+in)\b/i.test(
      message
    ) ||
    /\b(should\s+i\s+(buy|add|sell)|is\s+it\s+fair|worth\s+(buying|holding))\b/i.test(message)
  )
}

/** FY mentioned only as a forward target (vs FY28 / FY28 target) — not a reporting period. */
export function messageHasForwardTargetOnlyFy(message: string): boolean {
  const hasForward =
    /\b(?:vs\.?|versus|against|target|guidance|by|towards|hit)\s+FY\s*\d{2,4}\b/i.test(
      message
    ) || /\bFY\s*\d{2,4}\s+(?:EBITDA\s+)?(?:target|guidance)\b/i.test(message)
  const hasReportingQuarter = /\bQ[1-4]\s*FY?\s*\d{2,4}\b/i.test(message)
  return hasForward && !hasReportingQuarter
}

function extractPeriodHints(message: string): string[] {
  const hints: string[] = []
  const qfy = message.match(/\bQ([1-4])\s*FY?\s*(\d{2,4})\b/i)
  if (qfy) {
    const fy = qfy[2].length === 4 ? qfy[2].slice(-2) : qfy[2]
    hints.push(`Q${qfy[1]} FY${fy}`)
  }
  const bareQ = message.match(/\bQ([1-4])\b/i)
  if (bareQ && !qfy) {
    const fy = indiaFyShortLabel()
    hints.push(`Q${bareQ[1]} FY${fy}`, `Q${bareQ[1]} ${calendarYear()}`)
  }
  const fyOnly = message.match(/\bFY\s*(\d{2,4})\b/i)
  // Do not use "vs FY28 EBITDA" as the results search period
  if (fyOnly && !qfy && !messageHasForwardTargetOnlyFy(message)) {
    hints.push(`FY${fyOnly[1].slice(-2)}`)
  }
  if (
    /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/i.test(
      message
    ) &&
    !qfy &&
    !bareQ
  ) {
    hints.push('quarterly results')
  }
  if (/\b(latest|recent|this quarter|last quarter)\b/i.test(message) && hints.length === 0) {
    hints.push('latest quarterly results', `Q1 FY${indiaFyShortLabel()}`)
  }
  return hints
}

function normalizeCompanyPhrase(raw: string): string {
  return raw
    .replace(/\b(q[1-4]|fy\s*\d{2,4}|results?|financials?|revenue|profit|pat|ebitda)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Phrase fragments / criteria labels that must never become an entity lock
 * (e.g. "The Closing", "NSE that filters on these 6 criteria").
 */
export function isFinanceEntityNoisePhrase(raw: string | null | undefined): boolean {
  if (!raw?.trim()) return true
  const t = raw.trim()
  if (/^the\s+/i.test(t)) return true
  if (
    /\b(that|these|those|which|filters?|criteria|screener|screen(?:ing)?|closing|price|volume|above|below|using|yfinance|python|script|code|function|algorithm|backtest|stocks?|shares?|market\s*cap|average|sma|rsi|macd|pe\b|p\/e)\b/i.test(
      t
    )
  ) {
    return true
  }
  // Exchange-only / exchange+junk — not an issuer name
  if (
    /^(NSE|BSE|NASDAQ|NYSE)(?:\s|$)/i.test(t) &&
    !/\b(limited|ltd\.?|inc\.?|corp\.?|plc)\b/i.test(t)
  ) {
    return true
  }
  // Sentence-length fragments are almost never company names
  if (t.split(/\s+/).filter(Boolean).length > 6) return true
  return false
}

/** Pull a multi-word company phrase from free text (works for lowercase asks). */
export function extractCompanyPhrase(message: string): string | null {
  // Stop at clause boundaries so "for NSE that filters…" does not swallow the sentence.
  const ofMatch = message.match(
    /\b(?:of|for|about|on|analyse|analyze|review)\s+([A-Za-z][A-Za-z0-9&.'-]{1,40}(?:\s+[A-Za-z][A-Za-z0-9&.'-]{1,30}){0,5})(?=\s*[,.;:\n?]|\s+(?:that|which|with|using|based|to\s+filter|and|or|for|on|in|at|who|whose)\b|$)/i
  )
  if (ofMatch) {
    const cleaned = normalizeCompanyPhrase(ofMatch[1]!)
    if (
      !isFinanceEntityStopPhrase(cleaned) &&
      !isFinanceEntityNoisePhrase(cleaned) &&
      (cleaned.split(/\s+/).length >= 2 || cleaned.length >= 5)
    ) {
      return cleaned
    }
  }

  const caps = message.match(
    /\b([A-Z][a-z]+(?:\s+[A-Z][a-z0-9&.'-]+){1,5})\b/
  )
  if (caps) {
    const cleaned = normalizeCompanyPhrase(caps[1]!)
    if (!isFinanceEntityStopPhrase(cleaned) && !isFinanceEntityNoisePhrase(cleaned)) {
      return cleaned
    }
  }

  return null
}

function splitCamel(token: string): string {
  return token.replace(/([a-z])([A-Z])/g, '$1 $2')
}

function defaultMustCueForLegal(legal: string): RegExp {
  return new RegExp(
    legal
      .split(/\s+/)
      .filter((w) => w.length > 3)
      .slice(0, 3)
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|'),
    'i'
  )
}

export type ResolvedFinanceEntity = {
  primary: string
  legal: string
  expansions: string[]
  aliasKey: string | null
  /** Tokens that should appear in on-target evidence. */
  mustCue: RegExp
  /** Deterministic listing prior (Phase A). unknown ≠ unlisted. */
  listing: FinanceListingMeta
}

export type ResolveFinanceEntityOpts = {
  /**
   * Session / prior-turn company (e.g. live-pack entity). Used when the ask is
   * a follow-up verdict ("Should I hold or sell?") with no company name.
   */
  priorEntityHint?: string | null
}

/** True when resolve locked a real company (not "Should" / unknown filler). */
export function financeEntityIsLocked(entity: ResolvedFinanceEntity): boolean {
  if (entity.aliasKey) return true
  if (entity.listing.status === 'listed' || entity.listing.status === 'unlisted') {
    return true
  }
  if (isFinanceEntityStopPhrase(entity.legal)) return false
  if (isFinanceEntityNoisePhrase(entity.legal)) return false
  // Multi-word unknown brand still counts as a lock attempt
  return entity.legal.trim().split(/\s+/).length >= 2 && entity.legal.trim().length >= 6
}

function unknownEntityStub(label = 'unknown'): ResolvedFinanceEntity {
  return {
    primary: label,
    legal: label,
    expansions: [label],
    aliasKey: null,
    mustCue: /a^/, // never matches — forces expand, never false on-target
    listing: { status: 'unknown' },
  }
}

export function resolveFinanceEntity(
  message: string,
  opts?: ResolveFinanceEntityOpts
): ResolvedFinanceEntity {
  const lower = message.toLowerCase()
  const phraseRaw = extractCompanyPhrase(message)
  const phrase =
    phraseRaw &&
    !isFinanceEntityStopPhrase(phraseRaw) &&
    !isFinanceEntityNoisePhrase(phraseRaw)
      ? phraseRaw
      : null
  const compact = `${lower} ${(phrase ?? '').toLowerCase()}`.replace(/[^a-z0-9]+/g, '')

  // Match alias key OR known exchange ticker (NVDA → nvidia, CLEANMAX → cleanmax)
  for (const key of Object.keys(COMPANY_ALIASES)) {
    const listing = listingMetaForAlias(key)
    const tickers = [listing.ticker, listing.nse, listing.nasdaq, listing.nyse]
      .filter(Boolean)
      .map((t) => String(t).toLowerCase())
    const tickerHit = tickers.some(
      (t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(message)
    )
    if (
      lower.includes(key) ||
      tickerHit ||
      (phrase && phrase.toLowerCase().replace(/\s+/g, '').includes(key)) ||
      (compact.includes(key) && key.length >= 4)
    ) {
      const expansions = COMPANY_ALIASES[key]!
      const legal = expansions[0]!
      return {
        primary: phrase && phrase.length > legal.length ? phrase : legal,
        legal,
        expansions: phrase
          ? [...new Set([legal, phrase, ...expansions])]
          : expansions,
        aliasKey: key,
        mustCue: RIGHT_ENTITY_CUE[key] ?? defaultMustCueForLegal(legal),
        listing,
      }
    }
  }

  // Fix-0: closest-match fallback — typos / partial brands that miss exact alias
  // containment. High confidence only; ambiguous asks stay unlocked (clarify path).
  const closest = resolveFinanceEntityClosest(message)
  if (closest.confidence === 'high' && !closest.needsClarification && closest.aliasKey) {
    const key = closest.aliasKey
    const expansions = COMPANY_ALIASES[key] ?? [closest.legal ?? key]
    const legal = expansions[0]!
    return {
      primary: phrase && phrase.length > legal.length ? phrase : legal,
      legal,
      expansions: phrase ? [...new Set([legal, phrase, ...expansions])] : expansions,
      aliasKey: key,
      mustCue: RIGHT_ENTITY_CUE[key] ?? defaultMustCueForLegal(legal),
      listing: closest.listing,
    }
  }

  if (phrase) {
    const spaced = splitCamel(phrase)
    const parts = spaced.split(/\s+/).filter(Boolean)
    const cue = new RegExp(
      parts
        .filter((w) => w.length > 3)
        .slice(0, 4)
        .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('|') || phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
      'i'
    )
    return {
      primary: spaced,
      legal: spaced,
      expansions: [...new Set([spaced, phrase])],
      aliasKey: null,
      mustCue: cue,
      listing: { status: 'unknown' },
    }
  }

  // Caps fallback — skip ask-verbs ("Should I hold…") and noise ("The Closing")
  const caps = message.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,4}|[A-Z]{2,5})\b/g) ?? []
  const token =
    caps.find(
      (c) => !isFinanceEntityStopPhrase(c) && !isFinanceEntityNoisePhrase(c)
    ) ?? null
  if (token) {
    const spaced = splitCamel(token)
    if (!isFinanceEntityStopPhrase(spaced) && !isFinanceEntityNoisePhrase(spaced)) {
      return {
        primary: spaced,
        legal: spaced,
        expansions: [spaced],
        aliasKey: null,
        mustCue: new RegExp(spaced.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'),
        listing: { status: 'unknown' },
      }
    }
  }

  // Follow-up verdict / hold-sell with no company name → inherit session entity
  const prior = opts?.priorEntityHint?.trim()
  if (prior && !isFinanceEntityStopPhrase(prior) && prior.toLowerCase() !== message.toLowerCase()) {
    const inherited = resolveFinanceEntity(prior)
    if (financeEntityIsLocked(inherited) || !isFinanceEntityStopPhrase(inherited.legal)) {
      return inherited
    }
  }

  return unknownEntityStub('unknown')
}

/**
 * Augment a follow-up ask with the locked legal name so search/results tracks
 * stay on the session company ("Should I hold?" → includes Clean Max…).
 */
export function financeAskWithEntityLock(
  message: string,
  opts?: ResolveFinanceEntityOpts
): { message: string; entity: ResolvedFinanceEntity; inherited: boolean } {
  const bare = resolveFinanceEntity(message)
  const entity = resolveFinanceEntity(message, opts)
  const inherited = !financeEntityIsLocked(bare) && financeEntityIsLocked(entity)
  if (!financeEntityIsLocked(entity)) {
    return { message, entity, inherited: false }
  }
  const alreadyNamed =
    (entity.aliasKey != null && message.toLowerCase().includes(entity.aliasKey)) ||
    message.toLowerCase().includes(entity.legal.toLowerCase().slice(0, 10))
  if (alreadyNamed) return { message, entity, inherited }
  return {
    message: `${message.trim()} (${entity.legal})`,
    entity,
    inherited,
  }
}

/** Listing fact block for a user message (resolve entity → inject). */
export function buildFinanceListingFactBlockForMessage(
  message: string,
  evidence?: string
): string {
  const entity = resolveFinanceEntity(message)
  const listing = evidence?.trim()
    ? reconcileListingWithEvidence(entity.listing, evidence)
    : entity.listing
  return buildFinanceListingFactBlock({ legalName: entity.legal, listing })
}

function dedupeQueries(passes: string[], cap: number): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const q of passes) {
    const norm = q.toLowerCase().replace(/\s+/g, ' ').trim()
    if (!norm || seen.has(norm)) continue
    seen.add(norm)
    out.push(q.slice(0, 200))
    if (out.length >= cap) break
  }
  return out
}

export type BuildFinanceSearchQueryPassesOpts = {
  /**
   * R0: Yahoo vendor will supply last_price for a listed ticker — skip burning
   * the multi-pass budget on quote-first passes (keep at most one backup).
   */
  preferVendorQuote?: boolean
}

/**
 * Build expanding-radius search queries for any finance ask.
 * Valuation asks: listing/quote passes FIRST (survive the pass cap),
 * unless preferVendorQuote (R0 split track).
 */
export function buildFinanceSearchQueryPasses(
  message: string,
  mode: FinanceMode,
  opts?: BuildFinanceSearchQueryPassesOpts
): string[] {
  const entity = resolveFinanceEntity(message)
  // No real issuer lock → never invent quote queries from leftover fragments
  // ("The Closing", "NSE that filters…"). Routing should skip this path too.
  if (!financeEntityIsLocked(entity) || entity.legal === 'unknown') {
    return []
  }

  const period = extractPeriodHints(message)
  const periodStr = period[0] ?? 'latest quarterly results'
  const year = calendarYear()
  const { legal, expansions, primary, listing } = entity
  const alt = expansions[1] ?? primary
  const ticker =
    listing.ticker || listing.nse || listing.nasdaq || listing.nyse || null
  const needsValuation = messageNeedsValuationSearch(message)
  const preferVendorQuote = Boolean(opts?.preferVendorQuote)
  const passes: string[] = []

  if (mode === 'technical') {
    passes.push(`"${legal}" live stock price today`)
    passes.push(`${legal} share price NSE BSE OR NASDAQ OR NYSE`)
    if (ticker) passes.push(`${ticker} NSE OR NASDAQ OR NYSE quote market cap`)
    passes.push(`${alt} stock quote price action`)
    passes.push(`${legal} market cap volume today`)
    return dedupeQueries(passes, FINANCE_MULTI_PASS_MAX)
  }

  // R0 — listing / exchange quote FIRST on valuation asks (must survive MAX cap)
  // When vendor quote is expected, keep a single backup only.
  if (needsValuation && preferVendorQuote) {
    if (ticker) {
      passes.push(
        `${ticker} (NSE OR BSE OR NASDAQ OR NYSE) (quote OR "share price" OR "market cap") (Moneycontrol OR LiveMint OR Trendlyne OR "Yahoo Finance")`
      )
    } else {
      passes.push(
        `"${legal}" ("share price" OR "market cap") (Moneycontrol OR LiveMint OR Trendlyne OR "Yahoo Finance")`
      )
    }
  } else if (needsValuation) {
    passes.push(
      `"${legal}" (NSE OR BSE OR NASDAQ OR NYSE) ("share price" OR "live price" OR "stock price" OR "market cap" OR listed)`
    )
    if (ticker) {
      passes.push(
        `${ticker} (NSE OR BSE OR NASDAQ OR NYSE) (quote OR "share price" OR "market cap") (Moneycontrol OR LiveMint OR Trendlyne OR "Yahoo Finance")`
      )
    } else {
      passes.push(
        `"${legal}" ("share price" OR "market cap") (Moneycontrol OR LiveMint OR Trendlyne OR "Yahoo Finance")`
      )
    }
    passes.push(
      `"${legal}" ("shares outstanding" OR "equity capital" OR "net debt" OR borrowings OR "market capitalisation" OR "market capitalization")`
    )
  }

  // R1 — legal / primary + reporting period (not forward-target FY)
  passes.push(`"${legal}" ${periodStr} revenue profit PAT EBITDA results`)

  // R1b — cash-flow bridge
  if (mode === 'fundamental' || mode === 'company' || mode === 'verdict') {
    passes.push(
      `"${legal}" ${periodStr} ("operating cash flow" OR "cash from operations" OR "cash generated from operating" OR OCF OR FCF)`
    )
  }

  // R2 — national press / wires
  passes.push(`"${legal}" ${periodStr} (${PRESS_OUTLETS})`)

  // R3 — IR / PDF / filings
  passes.push(`"${legal}" ${periodStr} ${IR_CUES}`)

  // R4 — trade / sector press
  passes.push(`"${legal}" OR "${alt}" ${periodStr} (${TRADE_OUTLETS})`)

  // R5 — alternate expansions + calendar year
  passes.push(
    `${expansions.slice(0, 3).map((e) => `"${e}"`).join(' OR ')} ${periodStr} ${year} crore OR million OR billion`
  )

  // R6 — wide net
  passes.push(
    `${legal} company statement OR "board approved" OR guidance OR "quarter ended" ${periodStr}`
  )

  // R7 — residual (only if room after listing passes)
  const residual = message
    .replace(new RegExp(legal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), ' ')
    .replace(/\b(i want|the|of|for|please|show|me|get|find)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
  passes.push(
    `${legal} ${residual || periodStr} investor relations financial results ${year}`
  )

  // Unlisted / pre-IPO ONLY when listing is unknown (never first; never for registry-listed)
  if (needsValuation && listing.status === 'unknown') {
    passes.push(
      `"${legal}" ("funding valuation" OR "pre-IPO" OR "unlisted share" OR "secondary market") ${year}`
    )
  }

  return dedupeQueries(passes, FINANCE_MULTI_PASS_MAX)
}

/** Extra queries when the planned radius is still thin / off-target. */
export function buildFinanceAdaptiveExpansionPasses(
  message: string,
  mode: FinanceMode,
  priorEvidence: string
): string[] {
  if (mode === 'technical') {
    const { legal } = resolveFinanceEntity(message)
    return dedupeQueries(
      [
        `${legal} Yahoo Finance quote`,
        `${legal} Google Finance price`,
        `${legal} NSE India quote`,
      ],
      3
    )
  }

  const entity = resolveFinanceEntity(message)
  const { legal, expansions } = entity
  const period = extractPeriodHints(message)
  const periodStr = period[0] ?? `Q1 FY${indiaFyShortLabel()}`
  const year = calendarYear()
  const passes: string[] = []

  // Widen name forms
  for (const exp of expansions.slice(0, 3)) {
    passes.push(`"${exp}" ${periodStr} unaudited consolidated results`)
  }

  // Force India + US press variants (currency-agnostic)
  passes.push(`"${legal}" ${periodStr} "profit after tax" OR PAT OR "net profit"`)
  passes.push(`"${legal}" ${periodStr} revenue "year-on-year" OR YoY ${year}`)
  passes.push(
    `"${legal}" ${periodStr} "operating cash flow" OR "cash from operations" OR OCF OR FCF cash flow statement`
  )
  if (messageNeedsValuationSearch(message)) {
    const ticker =
      entity.listing.ticker ||
      entity.listing.nse ||
      entity.listing.nasdaq ||
      null
    if (!financeEvidenceHasQuoteCue(priorEvidence)) {
      passes.unshift(
        ticker
          ? `${ticker} NSE OR NASDAQ live share price market cap`
          : `"${legal}" NSE OR BSE OR NASDAQ "share price" OR "market cap"`
      )
    }
    if (entity.listing.status === 'unknown') {
      passes.push(
        `"${legal}" share price OR valuation OR "market cap" OR "funding round" ${year}`
      )
    } else {
      passes.push(
        `"${legal}" OR ${ticker ?? legal} share price OR "market cap" Moneycontrol OR LiveMint ${year}`
      )
    }
  }
  passes.push(`"${legal}" earnings release OR "investor update" OR "shareholder letter" PDF`)

  // If prior looked like a US ticker collision, bias India / private developer media
  if (
    /nasdaq|nyse|\bCLNE\b|clean energy fuels|USD|\$\d/i.test(priorEvidence) &&
    !/₹|crore|enviro/i.test(priorEvidence)
  ) {
    passes.push(
      `"${legal}" India renewable OR C&I OR infrastructure ${periodStr} Economic Times`
    )
  }

  // Last resort: quote the user's ask almost verbatim
  passes.push(`${message.trim().slice(0, 100)} press release results`)

  return dedupeQueries(passes, 5)
}

/**
 * Fix-4 — typed search-miss state. When valuation search times out / returns
 * empty for a known entity, this note travels in evidence / pack source_notes
 * so a retrieval gap can never read as "unlisted" / "no market".
 */
export function formatFinanceSearchMissNote(entity: ResolvedFinanceEntity): string {
  const { listing, legal } = entity
  if (listing.status === 'listed') {
    const exchanges = formatListingExchanges(listing)
    return `SEARCH MISS (typed): ${legal} listing remains listed (${exchanges}); independent quote not_retrieved this turn — not unlisted / not "no market".`
  }
  if (listing.status === 'unlisted') {
    return `SEARCH MISS (typed): ${legal} is unlisted per registry; disclosed figures / secondary marks not_retrieved this turn — retrieval gap, not "no numbers exist".`
  }
  if (listing.status === 'unclear') {
    return `SEARCH MISS (typed): ${legal} registry/evidence listing conflict unresolved; independent quote not_retrieved this turn — do not resolve to unlisted from memory.`
  }
  return `SEARCH MISS (typed): ${legal} listing status unknown (not in registry); independent quote not_retrieved this turn — unknown ≠ unlisted / not "no market".`
}

/**
 * Fix-4 — adaptive quote-only retry. When the entity is registry-listed but
 * planned + adaptive passes still carry no quote cue, target ticker/quote
 * pages (Trendlyne / Moneycontrol / NSE) directly. 1–2 queries max.
 */
export function buildFinanceQuoteOnlyPasses(message: string): string[] {
  const entity = resolveFinanceEntity(message)
  const { listing, legal } = entity
  if (listing.status !== 'listed') return []
  const ticker =
    listing.nse || listing.ticker || listing.nasdaq || listing.nyse || null
  const exchange = listing.nse
    ? 'NSE'
    : listing.nasdaq
      ? 'NASDAQ'
      : listing.nyse
        ? 'NYSE'
        : 'NSE OR BSE'
  const passes: string[] = [
    ticker
      ? `${ticker} ${exchange} share price today (Trendlyne OR Moneycontrol OR "NSE India")`
      : `"${legal}" share price today (Trendlyne OR Moneycontrol OR "NSE India")`,
    `"${legal}"${ticker ? ` OR ${ticker}` : ''} live share price market cap (Moneycontrol OR Trendlyne)`,
  ]
  return dedupeQueries(passes, 2)
}

export function financeEvidenceIsWrongEntity(
  message: string,
  evidence: string
): boolean {
  if (!evidence.trim()) return false
  const entity = resolveFinanceEntity(message)
  if (entity.aliasKey && WRONG_ENTITY_RE[entity.aliasKey]) {
    const wrong = WRONG_ENTITY_RE[entity.aliasKey]!.test(evidence)
    const right = entity.mustCue.test(evidence)
    return wrong && !right
  }

  // Generic: evidence names a different well-known ticker collision while missing ask cues
  if (
    /\b(nasdaq|nyse):\s*[A-Z]{1,5}\b/i.test(evidence) &&
    !entity.mustCue.test(evidence) &&
    entity.legal.split(/\s+/).length >= 2
  ) {
    return true
  }
  return false
}

export function financeEvidenceIsOnTarget(
  message: string,
  evidence: string
): boolean {
  if (financeEvidenceLooksThin(evidence)) return false
  if (financeEvidenceIsWrongEntity(message, evidence)) return false
  const entity = resolveFinanceEntity(message)
  return entity.mustCue.test(evidence)
}

export function filterWrongEntitySearchResults(
  message: string,
  results: SearchResult[]
): SearchResult[] {
  const entity = resolveFinanceEntity(message)
  const wrongRe =
    entity.aliasKey && WRONG_ENTITY_RE[entity.aliasKey]
      ? WRONG_ENTITY_RE[entity.aliasKey]!
      : null
  if (!wrongRe) return results

  return results.filter((r) => {
    const blob = `${r.title}\n${r.url}\n${r.excerpt ?? ''}`
    if (!wrongRe.test(blob)) return true
    return entity.mustCue.test(blob)
  })
}

export function mergeFinanceSearchResults(
  batches: SearchResult[][],
  cap = FINANCE_MULTI_PASS_MERGED_CAP
): SearchResult[] {
  const seen = new Set<string>()
  const merged: SearchResult[] = []
  for (const batch of batches) {
    for (const r of batch) {
      const key = (r.url || r.title).toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      merged.push(r)
      if (merged.length >= cap) return merged
    }
  }
  return merged
}

export function financeEvidenceLooksThin(evidence: string): boolean {
  const t = evidence.trim()
  if (t.length < 40) return true
  const hasNumber =
    /\b\d{2,4}(?:\.\d+)?\s*%/.test(t) ||
    /(?:₹|Rs\.?|\$|INR|USD)\s*[\d,.]+/i.test(t) ||
    /\b[\d,.]+\s*(crore|cr\.?|billion|million|GW|MW)\b/i.test(t)
  const hasEarningsCue =
    /\b(revenue|PAT|EBITDA|profit|loss|earnings|results|quarter|guidance|operating\s+cash|OCF|FCF|cash\s+from\s+operat)\b/i.test(
      t
    )
  return !(hasNumber && hasEarningsCue)
}

export function financeEvidenceHasCashCue(evidence: string): boolean {
  return /\b(operating\s+cash\s+flow|OCF|free\s+cash\s+flow|FCF|cash\s+from\s+operat|cash\s+generated\s+from\s+operat)\b/i.test(
    evidence
  )
}

/** Exchange listing / live quote / market-cap cues for valuation sufficiency. */
export function financeEvidenceHasQuoteCue(evidence: string): boolean {
  // Fix-4: a typed SEARCH MISS note carries exchange tickers but is a
  // retrieval-gap marker — it must never count as a retrieved quote.
  const t = evidence.replace(/^.*SEARCH MISS \(typed\).*$/gim, '').trim()
  if (!t) return false
  if (/\b(?:NSE|BSE|NASDAQ|NYSE)\s*:\s*[A-Z0-9]+\b/i.test(t)) return true
  if (
    /\b(?:share\s+price|stock\s+price|live\s+price|last\s+price|closing\s+price|market\s+cap(?:italisation|italization)?)\b/i.test(
      t
    ) &&
    /(?:₹|Rs\.?|\$|INR)\s*[\d,.]+/i.test(t)
  ) {
    return true
  }
  if (/\b(?:trades?|trading)\s+at\s*(?:₹|Rs\.?|\$)\s*[\d,.]+/i.test(t)) return true
  if (/\bCLEANMAX\b/i.test(t) && /(?:₹|Rs\.?)\s*[\d,.]+/.test(t) && /\b(NSE|BSE)\b/i.test(t)) {
    return true
  }
  return false
}

function modeRequiresCashBridge(mode: FinanceMode): boolean {
  return mode === 'fundamental' || mode === 'company' || mode === 'verdict'
}

/**
 * Whether multi-pass may early-stop given evidence so far.
 * Valuation asks require a quote/listing cue — P&L+OCF alone is not enough
 * (unless preferVendorQuote: independent quote comes from Yahoo later).
 * When deferResultsSufficiency, results P&L is owned by the parallel results track.
 */
export function financeSearchShouldEarlyStop(input: {
  message: string
  mode: FinanceMode
  evidenceSoFar: string
  preferVendorQuote?: boolean
  deferResultsSufficiency?: boolean
}): boolean {
  if (!financeEvidenceIsOnTarget(input.message, input.evidenceSoFar)) return false
  if (
    modeRequiresCashBridge(input.mode) &&
    !financeEvidenceHasCashCue(input.evidenceSoFar) &&
    !input.deferResultsSufficiency
  ) {
    return false
  }
  if (
    messageNeedsValuationSearch(input.message) &&
    !financeEvidenceHasQuoteCue(input.evidenceSoFar) &&
    !input.preferVendorQuote
  ) {
    return false
  }
  return true
}

async function runPassBatch(
  message: string,
  mode: FinanceMode,
  queries: string[],
  per: number,
  batches: SearchResult[][],
  usedQueries: string[],
  deadline: number,
  earlyStopOpts?: {
    preferVendorQuote?: boolean
    deferResultsSufficiency?: boolean
  }
): Promise<boolean> {
  for (const q of queries) {
    if (Date.now() >= deadline) {
      console.warn('[finance-multi-pass] deadline reached — stopping expansion')
      return false
    }
    usedQueries.push(q)
    const batch = await executeSearch(q, per, {
      finance: true,
      entityLock: resolveFinanceEntity(message).legal,
    })
    const filtered = filterWrongEntitySearchResults(message, batch)
    batches.push(filtered)
    console.log(
      `[finance-multi-pass] pass=${usedQueries.length} query="${q}" hits=${batch.length} kept=${filtered.length}`
    )

    const mergedSoFar = mergeFinanceSearchResults(batches)
    const evidenceSoFar = serializeSearchResults(
      mergedSoFar,
      usedQueries.join(' | ')
    )
    if (!financeEvidenceIsOnTarget(message, evidenceSoFar)) continue

    if (
      !financeSearchShouldEarlyStop({
        message,
        mode,
        evidenceSoFar,
        preferVendorQuote: earlyStopOpts?.preferVendorQuote,
        deferResultsSufficiency: earlyStopOpts?.deferResultsSufficiency,
      })
    ) {
      continue
    }
    return true
  }
  return false
}

/**
 * Expanding-radius search: planned passes, then adaptive follow-ups while budget remains.
 */
export async function runFinanceMultiPassSearch(input: {
  message: string
  mode: FinanceMode
  maxPasses?: number
  resultsPerPass?: number
  timeoutMs?: number
  /** R0: skip quote-first burn when Yahoo vendor will fill last_price */
  preferVendorQuote?: boolean
  /** R0: results P&L owned by parallel results track — do not block early-stop on cash */
  deferResultsSufficiency?: boolean
}): Promise<{
  results: SearchResult[]
  queries: string[]
  ran: boolean
  passes_run: number
  evidence: string
  expanded: boolean
  /** Fix-4: quote-only retry ran after planned+adaptive passes lacked a quote cue */
  quote_only_retry: boolean
}> {
  const maxPasses = input.maxPasses ?? FINANCE_MULTI_PASS_MAX
  const per = input.resultsPerPass ?? FINANCE_MULTI_PASS_RESULTS_PER
  const timeoutMs = input.timeoutMs ?? FINANCE_MULTI_PASS_TIMEOUT_MS
  const deadline = Date.now() + timeoutMs
  const earlyStopOpts = {
    preferVendorQuote: input.preferVendorQuote,
    deferResultsSufficiency: input.deferResultsSufficiency,
  }
  const planned = buildFinanceSearchQueryPasses(input.message, input.mode, {
    preferVendorQuote: input.preferVendorQuote,
  }).slice(0, maxPasses)
  const batches: SearchResult[][] = []
  const usedQueries: string[] = []

  let hit = await runPassBatch(
    input.message,
    input.mode,
    planned,
    per,
    batches,
    usedQueries,
    deadline,
    earlyStopOpts
  )

  let expanded = false
  if (!hit) {
    const prior = serializeSearchResults(
      mergeFinanceSearchResults(batches),
      usedQueries.join(' | ')
    )
    const remaining = deadline - Date.now()
    if (remaining >= FINANCE_MULTI_PASS_ADAPTIVE_RESERVE_MS * 0.4) {
      expanded = true
      const adaptive = buildFinanceAdaptiveExpansionPasses(
        input.message,
        input.mode,
        prior
      )
      console.log(
        `[finance-multi-pass] expanding radius adaptive=${adaptive.length} remaining_ms=${remaining}`
      )
      hit = await runPassBatch(
        input.message,
        input.mode,
        adaptive,
        per,
        batches,
        usedQueries,
        deadline,
        earlyStopOpts
      )
    }
  }

  // Fix-4: adaptive quote-only retry — registry-listed entity, valuation ask,
  // still no quote cue after planned + adaptive passes, time remains.
  // Skip when preferVendorQuote (Yahoo owns independent quote).
  const entity = resolveFinanceEntity(input.message)
  let quoteOnlyRetry = false
  if (
    !input.preferVendorQuote &&
    messageNeedsValuationSearch(input.message) &&
    entity.listing.status === 'listed' &&
    Date.now() < deadline
  ) {
    const soFar = serializeSearchResults(
      mergeFinanceSearchResults(batches),
      usedQueries.join(' | ')
    )
    if (!financeEvidenceHasQuoteCue(soFar)) {
      const used = new Set(usedQueries.map((q) => q.toLowerCase().trim()))
      const quotePasses = buildFinanceQuoteOnlyPasses(input.message).filter(
        (q) => !used.has(q.toLowerCase().trim())
      )
      if (quotePasses.length > 0) {
        quoteOnlyRetry = true
        console.log(
          `[finance-multi-pass] quote-only retry passes=${quotePasses.length} remaining_ms=${deadline - Date.now()}`
        )
        hit = await runPassBatch(
          input.message,
          input.mode,
          quotePasses,
          per,
          batches,
          usedQueries,
          deadline,
          earlyStopOpts
        )
      }
    }
  }

  const results = filterWrongEntitySearchResults(
    input.message,
    mergeFinanceSearchResults(batches)
  )
  let evidence = serializeSearchResults(results, usedQueries.join(' | '))

  // Fix-4: timeout / thin-quote path emits a typed state — listing still
  // listed, quote not_retrieved — instead of silence that invites "no market".
  // Skip when preferVendorQuote: Yahoo resolve path owns independent quote.
  if (
    !input.preferVendorQuote &&
    entity.listing.status === 'listed' &&
    (!evidence.trim() ||
      (messageNeedsValuationSearch(input.message) &&
        !financeEvidenceHasQuoteCue(evidence)))
  ) {
    const missNote = formatFinanceSearchMissNote(entity)
    evidence = evidence.trim() ? `${evidence}\n\n${missNote}` : missNote
  }

  console.log(
    `[finance-multi-pass] done passes=${usedQueries.length} on_target=${hit} expanded=${expanded} quote_only_retry=${quoteOnlyRetry} chars=${evidence.length}`
  )

  return {
    results,
    queries: usedQueries,
    ran: true,
    passes_run: usedQueries.length,
    evidence,
    expanded,
    quote_only_retry: quoteOnlyRetry,
  }
}

export function buildFinancePrivateCompanyGateBlock(): string {
  return `PRIVATE / UNLISTED DISCLOSURE GATE (hard):
- FINANCE HEADER / LISTING FACT / VALUATION COMPUTE are authoritative over parametric memory — narrate below them; do not restate listing / quote / EV differently.
- Listing status unknown ≠ unlisted; "private company" ≠ no public financials. Never default to unlisted from memory — search exchanges first; until then say not_retrieved/unknown.
- Press statements, IR PDFs, PTI/wire, national and trade press ARE live evidence — prefer quoting period-tagged figures (revenue / EBITDA / PAT).
- Wrong-company / ticker-collision hits prove nothing — expand radius under the legal name; only say search was thin after expanding-radius multi-pass.
- Unlisted ≠ "I cannot pull a price." Search secondary quotes / last funding valuation yourself; if the user already gave a mark, use it — never re-ask.
- When VALUATION COMPUTE says EV_EBITDA REFUSED, do not invent multiples or peer × bands.
- RESULTS MISS / empty P&L = not_retrieved after search — NEVER say "not filed", "not indexed", "not yet public", "disclosure pipeline", or tell the user to pull BSE themselves.`
}

export function buildFinanceTier3SearchHardeningAppendix(): string {
  return `FINANCE SEARCH HARDENING (required — all agents; do not fork):
- Private/unlisted ≠ no public numbers. Search IR/investor PDFs, press releases, PTI/wire, Economic Times, Reuters, Bloomberg, Moneycontrol, trade press.
- Expand short brand names to legal / full names FIRST. Reject ticker collisions (e.g. Cleanmax ≠ Clean Energy Fuels / CLNE).
- Expand search radius if thin: (1) quoted legal name + period (2) national press (3) IR/PDF (4) trade press (5) alternate names (6) adaptive follow-ups.
- Only say figures are unavailable AFTER expanded-radius search — never from private status or a wrong ticker hit.
- When the ask has a price/mark or valuation question, search NSE/BSE/NASDAQ share price / market cap FIRST — do not lead with pre-IPO/unlisted for known listed names; do not ask the user for a price you can search.
- Retrieve listing_status + ticker + share price + market_cap + net_debt / shares_outstanding when valuation is in play.
- unknown ≠ unlisted; LISTING FACT / registry overrides parametric memory of "private".`
}

export function formatFinanceMultiPassEvidenceBlock(input: {
  evidence: string
  queries: string[]
  passes_run: number
}): string {
  const body = input.evidence.trim()
  if (!body) return ''
  return `MULTI-PASS FINANCE SEARCH (${input.passes_run} passes)
Queries: ${input.queries.join(' | ')}

${body}`
}

export function withFinanceSearchHardening(
  prompt: string,
  captureContent: string
): string {
  if (!detectFinanceMode(captureContent).isFinanceDomainAsk) return prompt
  return `${prompt}\n\n${buildFinanceTier3SearchHardeningAppendix()}`
}
