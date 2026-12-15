/**
 * Fix-0 — ChatGPT-class closest-match entity resolve (offline / deterministic).
 *
 * "cleanmax" / "Clean Max" / "CLEANMAX" / typos / partial brands all lock the
 * same listed entity without requiring the exact legal name. Sources: registry
 * alias keys + legal-name expansions + exchange tickers, matched with
 * exact / containment / lightweight fuzzy scoring.
 *
 * High confidence → silent lock (used for LISTING FACT, search queries, pack
 * registry apply via resolveFinanceEntity). 2+ close candidates → clarify
 * question; never invent a listing.
 */

import {
  FINANCE_LISTING_BY_ALIAS,
  listingMetaForAlias,
  formatListingExchanges,
  type FinanceListingMeta,
} from './listing-registry'

/** Known short names → legal / brand expansions (single source; multi-pass imports this). */
export const FINANCE_COMPANY_ALIASES: Record<string, string[]> = {
  cleanmax: [
    'Clean Max Enviro Energy Solutions',
    'CleanMax Enviro Energy Solutions',
    'Clean Max Enviro Energy Solutions Limited',
  ],
  blinkit: ['Blinkit', 'Zomato Blinkit', 'Eternal Blinkit'],
  eternal: ['Eternal Limited', 'Zomato', 'Eternal Zomato'],
  zomato: ['Zomato Limited', 'Eternal Limited'],
  nvidia: ['NVIDIA Corporation', 'NVIDIA', 'NVDA'],
  tesla: ['Tesla Inc', 'Tesla', 'TSLA'],
  reliance: ['Reliance Industries', 'Reliance Industries Limited', 'RIL'],
  adani: ['Adani Enterprises', 'Adani Green', 'Adani Power'],
  tatas: ['Tata Motors', 'Tata Steel', 'Tata Power'],
  dixon: ['Dixon Technologies', 'Dixon Technologies (India)', 'Dixon Technologies Limited'],
  itc: ['ITC Limited', 'ITC Ltd', 'ITC'],
  infosys: ['Infosys Limited', 'Infosys Ltd', 'Infosys', 'INFY'],
  infy: ['Infosys Limited', 'Infosys Ltd', 'Infosys', 'INFY'],
  tcs: ['Tata Consultancy Services', 'TCS Limited', 'TCS'],
  hdfcbank: ['HDFC Bank Limited', 'HDFC Bank', 'HDFCBANK'],
  hdfc: ['HDFC Bank Limited', 'HDFC Bank', 'HDFCBANK'],
  sbin: ['State Bank of India', 'SBI', 'SBIN'],
  wipro: ['Wipro Limited', 'Wipro'],
}

export type FinanceEntityConfidence = 'high' | 'medium' | 'low'

export type FinanceEntityCandidate = {
  aliasKey: string
  legal: string
  ticker: string | null
  listing: FinanceListingMeta
  /** 0..1 — 1.0 exact alias/legal/ticker, ≥0.86 lockable, ≥0.7 plausible */
  score: number
  matchedOn: 'alias' | 'legal' | 'ticker' | 'fuzzy'
}

export type ClosestFinanceEntity = {
  aliasKey: string | null
  legal: string | null
  listing: FinanceListingMeta
  confidence: FinanceEntityConfidence
  candidates: FinanceEntityCandidate[]
  /** 2+ close distinct candidates — ask one clarifying question; do not invent listing. */
  needsClarification: boolean
}

const CLOSEST_HIGH_SCORE = 0.86
const CLOSEST_MEDIUM_SCORE = 0.7
const CLOSEST_CANDIDATE_FLOOR = 0.55
const CLOSEST_RIVAL_FLOOR = 0.72
const CLOSEST_AMBIGUITY_GAP = 0.12

/** Ask-words that must never lock an entity on their own. */
export const FINANCE_ENTITY_RESOLVE_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'about', 'this', 'that', 'what', 'when', 'where', 'how',
  'why', 'who', 'should', 'would', 'could', 'can', 'will', 'want', 'need', 'give',
  'show', 'tell', 'get', 'pull', 'find', 'please', 'from', 'into', 'than', 'then',
  'buy', 'sell', 'hold', 'add', 'exit', 'fair', 'worth', 'cheap', 'expensive',
  'stretched', 'overvalued', 'undervalued',
  'write', 'python', 'script', 'code', 'screener', 'filter', 'criteria', 'use',
  'stock', 'share', 'shares', 'price', 'quote', 'ticker', 'listed', 'listing', 'ipo',
  'result', 'results', 'revenue', 'profit', 'loss', 'pat', 'ebitda', 'ocf', 'fcf',
  'cash', 'flow', 'valuation', 'market', 'cap', 'earnings', 'quarterly', 'quarter',
  'latest', 'recent', 'today', 'analysis', 'analyse', 'analyze', 'review', 'update',
  'numbers', 'data', 'company', 'target', 'guidance', 'versus', 'versus', 'against',
  'entity', 'listing', 'mark', 'independent', 'gaps', 'peers',
])

/** @deprecated use FINANCE_ENTITY_RESOLVE_STOPWORDS */
const RESOLVE_STOPWORDS = FINANCE_ENTITY_RESOLVE_STOPWORDS

/** True when a token/phrase is an ask-verb / filler — never a company name. */
export function isFinanceEntityStopPhrase(raw: string | null | undefined): boolean {
  if (!raw?.trim()) return true
  const tokens = raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  if (tokens.length === 0) return true
  // Single stopword ("Should") or only stopwords ("hold or sell")
  return tokens.every((t) => t.length <= 2 || FINANCE_ENTITY_RESOLVE_STOPWORDS.has(t))
}

function normalizeEntityToken(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function levenshtein(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (m === 0) return n
  if (n === 0) return m
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j]! + 1,
        cur[j - 1]! + 1,
        prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)
      )
    }
    prev = cur
  }
  return prev[n]!
}

/** Similarity for typo tolerance — short tokens and big length gaps score 0. */
function fuzzySimilarity(a: string, b: string): number {
  if (a.length < 5 || b.length < 5) return 0
  if (Math.abs(a.length - b.length) > Math.max(a.length, b.length) * 0.4) return 0
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length)
}

/** Normalized single tokens + adjacent bigrams/trigrams ("Clean Max" → "cleanmax"). */
function queryVariants(message: string): string[] {
  const tokens = (message.toLowerCase().match(/[a-z0-9]+/g) ?? [])
    .filter((t) => !/^\d+$/.test(t))
    .slice(0, 40)
  const variants = new Set<string>()
  for (const t of tokens) {
    if (t.length >= 3 && !RESOLVE_STOPWORDS.has(t)) variants.add(t)
  }
  for (let i = 0; i + 1 < tokens.length; i++) variants.add(tokens[i]! + tokens[i + 1]!)
  for (let i = 0; i + 2 < tokens.length; i++) {
    variants.add(tokens[i]! + tokens[i + 1]! + tokens[i + 2]!)
  }
  return [...variants]
}

function scoreAliasKey(
  variants: string[],
  key: string
): { score: number; matchedOn: FinanceEntityCandidate['matchedOn'] } {
  const listing = listingMetaForAlias(key)
  const tickers = [listing.ticker, listing.nse, listing.nasdaq, listing.nyse]
    .filter(Boolean)
    .map((t) => normalizeEntityToken(String(t)))
    .filter((t) => t.length >= 3)
  const names = [key, ...(FINANCE_COMPANY_ALIASES[key] ?? [])]
    .map(normalizeEntityToken)
    .filter(Boolean)

  let best = 0
  let matchedOn: FinanceEntityCandidate['matchedOn'] = 'fuzzy'

  for (const v of variants) {
    for (const t of tickers) {
      if (v === t && best < 1) {
        best = 1
        matchedOn = 'ticker'
      }
    }
    for (let i = 0; i < names.length; i++) {
      const n = names[i]!
      const via = i === 0 ? ('alias' as const) : ('legal' as const)
      if (v === n) {
        if (best < 1) {
          best = 1
          matchedOn = via
        }
        continue
      }
      // Query n-gram contains a distinctive name ("cleanmaxenviro" ⊃ "cleanmax")
      if (n.length >= 6 && v.includes(n) && best < 0.95) {
        best = 0.95
        matchedOn = via
        continue
      }
      // Distinctive chunk of a longer legal name ("enviroenergysolutions" ⊂ legal)
      if (
        v.length >= 8 &&
        n.includes(v) &&
        v.length / n.length >= 0.6 &&
        best < 0.9
      ) {
        best = 0.9
        matchedOn = via
        continue
      }
      const sim = fuzzySimilarity(v, n)
      if (sim >= 0.8 && sim > best) {
        best = sim
        matchedOn = 'fuzzy'
      }
    }
  }
  return { score: best, matchedOn }
}

function unresolved(
  confidence: FinanceEntityConfidence,
  candidates: FinanceEntityCandidate[],
  needsClarification: boolean
): ClosestFinanceEntity {
  return {
    aliasKey: null,
    legal: null,
    listing: { status: 'unknown' },
    confidence,
    candidates,
    needsClarification,
  }
}

/**
 * Closest listed match for a free-text ask. Deterministic, no network.
 * high → safe to silently lock. needsClarification → surface candidates instead.
 */
export function resolveFinanceEntityClosest(message: string): ClosestFinanceEntity {
  const variants = queryVariants(message)
  const keys = [
    ...new Set([
      ...Object.keys(FINANCE_COMPANY_ALIASES),
      ...Object.keys(FINANCE_LISTING_BY_ALIAS),
    ]),
  ]

  const candidates: FinanceEntityCandidate[] = []
  for (const key of keys) {
    const { score, matchedOn } = scoreAliasKey(variants, key)
    if (score < CLOSEST_CANDIDATE_FLOOR) continue
    const listing = listingMetaForAlias(key)
    candidates.push({
      aliasKey: key,
      legal: FINANCE_COMPANY_ALIASES[key]?.[0] ?? key,
      ticker: listing.ticker ?? listing.nse ?? listing.nasdaq ?? listing.nyse ?? null,
      listing,
      score,
      matchedOn,
    })
  }
  candidates.sort((a, b) => b.score - a.score)

  const top = candidates[0]
  if (!top) return unresolved('low', [], false)

  // Same-ticker aliases (zomato/eternal) are the same entity — not rivals.
  const rival = candidates.find(
    (c) =>
      c.aliasKey !== top.aliasKey &&
      (c.ticker == null || top.ticker == null || c.ticker !== top.ticker) &&
      c.score >= CLOSEST_RIVAL_FLOOR &&
      top.score - c.score < CLOSEST_AMBIGUITY_GAP
  )
  if (rival) return unresolved('medium', candidates, true)

  const confidence: FinanceEntityConfidence =
    top.score >= CLOSEST_HIGH_SCORE
      ? 'high'
      : top.score >= CLOSEST_MEDIUM_SCORE
        ? 'medium'
        : 'low'
  if (confidence === 'low') return unresolved('low', candidates, false)

  return {
    aliasKey: top.aliasKey,
    legal: top.legal,
    listing: top.listing,
    confidence,
    candidates,
    needsClarification: false,
  }
}

/** One clarifying question for ambiguous / unresolved asks — never invents a listing. */
export function formatFinanceEntityClarifyPrompt(
  resolved: ClosestFinanceEntity
): string {
  const opts = resolved.candidates.slice(0, 3).map((c, i) => {
    const exch =
      c.listing.status === 'listed' ? ` (${formatListingExchanges(c.listing)})` : ''
    return `${i + 1}) ${c.legal}${exch}`
  })
  if (opts.length === 0) {
    return 'Which company do you mean? I could not match that name to a known entity — please give the full company name or ticker, and I will not assume a listing until then.'
  }
  return [
    `Quick check before I pull numbers — which company do you mean: ${opts.join('  ')}?`,
    'Reply with the number or name. I will not assume a listing until you confirm.',
  ].join(' ')
}
