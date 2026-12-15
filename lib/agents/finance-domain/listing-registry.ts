/**
 * Deterministic exchange-listing priors for known finance aliases.
 * Phase A: listing status is never inferred from model memory — only registry
 * injection and/or later evidence extract (Phase C). Default for unknown = unknown,
 * never "unlisted".
 */

import type { FinanceLiveField } from './types'

export type FinanceListingStatus = 'listed' | 'unlisted' | 'unknown' | 'unclear'

export type FinanceListingMeta = {
  status: FinanceListingStatus
  /** Primary exchange ticker, e.g. CLEANMAX, NVDA */
  ticker?: string | null
  nse?: string | null
  bse?: string | null
  nasdaq?: string | null
  nyse?: string | null
  /** Short human note for prompts */
  asOfNote?: string | null
}

/** Alias key → known listing. Absent key = unknown (not unlisted). */
export const FINANCE_LISTING_BY_ALIAS: Record<string, FinanceListingMeta> = {
  cleanmax: {
    status: 'listed',
    ticker: 'CLEANMAX',
    nse: 'CLEANMAX',
    bse: '544717',
    asOfNote: 'IPO-listed NSE/BSE (2026)',
  },
  nvidia: {
    status: 'listed',
    ticker: 'NVDA',
    nasdaq: 'NVDA',
    asOfNote: 'NASDAQ:NVDA',
  },
  tesla: {
    status: 'listed',
    ticker: 'TSLA',
    nasdaq: 'TSLA',
    asOfNote: 'NASDAQ:TSLA',
  },
  eternal: {
    status: 'listed',
    ticker: 'ETERNAL',
    nse: 'ETERNAL',
    asOfNote: 'NSE:ETERNAL (ex-Zomato)',
  },
  zomato: {
    status: 'listed',
    ticker: 'ETERNAL',
    nse: 'ETERNAL',
    asOfNote: 'NSE:ETERNAL (Zomato / Eternal)',
  },
  reliance: {
    status: 'listed',
    ticker: 'RELIANCE',
    nse: 'RELIANCE',
    asOfNote: 'NSE:RELIANCE',
  },
  dixon: {
    status: 'listed',
    ticker: 'DIXON',
    nse: 'DIXON',
    asOfNote: 'NSE:DIXON',
  },
  itc: {
    status: 'listed',
    ticker: 'ITC',
    nse: 'ITC',
    bse: '500875',
    asOfNote: 'NSE:ITC',
  },
  infosys: {
    status: 'listed',
    ticker: 'INFY',
    nse: 'INFY',
    asOfNote: 'NSE:INFY',
  },
  infy: {
    status: 'listed',
    ticker: 'INFY',
    nse: 'INFY',
    asOfNote: 'NSE:INFY',
  },
  tcs: {
    status: 'listed',
    ticker: 'TCS',
    nse: 'TCS',
    asOfNote: 'NSE:TCS',
  },
  hdfcbank: {
    status: 'listed',
    ticker: 'HDFCBANK',
    nse: 'HDFCBANK',
    asOfNote: 'NSE:HDFCBANK',
  },
  hdfc: {
    status: 'listed',
    ticker: 'HDFCBANK',
    nse: 'HDFCBANK',
    asOfNote: 'NSE:HDFCBANK (HDFC Bank)',
  },
  sbin: {
    status: 'listed',
    ticker: 'SBIN',
    nse: 'SBIN',
    asOfNote: 'NSE:SBIN',
  },
  wipro: {
    status: 'listed',
    ticker: 'WIPRO',
    nse: 'WIPRO',
    asOfNote: 'NSE:WIPRO',
  },
}

export function listingMetaForAlias(aliasKey: string | null | undefined): FinanceListingMeta {
  if (!aliasKey) return { status: 'unknown' }
  return FINANCE_LISTING_BY_ALIAS[aliasKey] ?? { status: 'unknown' }
}

/**
 * Evidence can contradict registry (e.g. delisting). Returns reconciled meta.
 * Does NOT invent "unlisted" from empty evidence.
 */
export function reconcileListingWithEvidence(
  prior: FinanceListingMeta,
  evidence: string
): FinanceListingMeta {
  const t = evidence.trim()
  if (!t) return prior

  const saysUnlisted =
    /\b(unlisted|not\s+listed|pre[\s-]?IPO|privately\s+held|private\s+company|no\s+(?:NSE|BSE|NASDAQ|NYSE)\s+listing)\b/i.test(
      t
    )
  const saysListed =
    /\b(?:NSE|BSE|NASDAQ|NYSE)\s*:\s*[A-Z0-9]+\b/i.test(t) ||
    /\blisted\s+on\s+(?:the\s+)?(?:NSE|BSE|NASDAQ|NYSE)\b/i.test(t) ||
    /\b(?:trades?|trading)\s+on\s+(?:the\s+)?(?:NSE|BSE|NASDAQ|NYSE)\b/i.test(t)

  if (prior.status === 'listed' && saysUnlisted && !saysListed) {
    return {
      ...prior,
      status: 'unclear',
      asOfNote: `${prior.asOfNote ?? 'registry listed'} — evidence conflict (unlisted language vs registry)`,
    }
  }
  if (prior.status === 'unknown' && saysListed) {
    const nse = t.match(/\bNSE\s*:\s*([A-Z0-9]+)\b/i)?.[1]
    const bse = t.match(/\bBSE\s*:\s*(\d+)\b/i)?.[1]
    const nasdaq = t.match(/\bNASDAQ\s*:\s*([A-Z]+)\b/i)?.[1]
    return {
      status: 'listed',
      ticker: nse ?? nasdaq ?? prior.ticker,
      nse: nse ?? prior.nse,
      bse: bse ?? prior.bse,
      nasdaq: nasdaq ?? prior.nasdaq,
      asOfNote: 'inferred from search evidence',
    }
  }
  // Unlisted language alone on unknown → still unknown (do not confirm unlisted)
  if (prior.status === 'unknown' && saysUnlisted && !saysListed) {
    return {
      status: 'unknown',
      asOfNote:
        'unlisted language in evidence — treat as unverified, not confirmed unlisted',
    }
  }
  return prior
}

export function formatListingExchanges(meta: FinanceListingMeta): string {
  const bits: string[] = []
  if (meta.nse) bits.push(`NSE:${meta.nse}`)
  if (meta.bse) bits.push(`BSE:${meta.bse}`)
  if (meta.nasdaq) bits.push(`NASDAQ:${meta.nasdaq}`)
  if (meta.nyse) bits.push(`NYSE:${meta.nyse}`)
  if (bits.length === 0 && meta.ticker) bits.push(meta.ticker)
  return bits.join(' | ') || 'exchanges not in registry'
}

/**
 * Hard injection for every finance turn. Authoritative vs parametric memory.
 */
export function buildFinanceListingFactBlock(input: {
  legalName: string
  listing: FinanceListingMeta
}): string {
  const { legalName, listing } = input
  const exchanges = formatListingExchanges(listing)

  if (listing.status === 'listed') {
    return [
      'LISTING FACT (authoritative — do not contradict from memory):',
      `${legalName} is exchange-listed (${exchanges})${listing.asOfNote ? ` — ${listing.asOfNote}` : ''}.`,
      'Forbidden: claim unlisted / private / no stock listing / grey-market-only / "cannot pull a live quote because unlisted".',
      'Independent quote: retrieve via search; if thin → label last_price not_retrieved — never reframe as unlisted.',
    ].join('\n')
  }

  if (listing.status === 'unlisted') {
    return [
      'LISTING FACT (authoritative — do not contradict from memory):',
      `${legalName} is unlisted / privately held per registry${listing.asOfNote ? ` — ${listing.asOfNote}` : ''}.`,
      'Still search IR/press for disclosed figures and any secondary/funding valuation. Unlisted ≠ no public numbers.',
      'Do not invent an NSE/BSE ticker.',
    ].join('\n')
  }

  if (listing.status === 'unclear') {
    return [
      'LISTING FACT (conflict — do not resolve from memory alone):',
      `${legalName}: registry/evidence conflict (${exchanges}; ${listing.asOfNote ?? 'unclear'}).`,
      'State the conflict. Do not confidently claim listed or unlisted until evidence settles it.',
    ].join('\n')
  }

  // unknown — default for names not in registry
  return [
    'LISTING FACT (status unknown — do not invent):',
    `${legalName}: listing status not in registry.`,
    'Forbidden: defaulting to "unlisted" / "private" / "no live market price" from memory.',
    'Required: search NSE/BSE/NASDAQ/NYSE listing + share price / market cap. Until retrieved, say listing_status=not_retrieved / unknown — never unlisted.',
  ].join('\n')
}

function filledField(
  key: FinanceLiveField['key'],
  value: string,
  source: string
): FinanceLiveField {
  return {
    key,
    status: 'filled',
    value: value.slice(0, 500),
    period: null,
    source,
  }
}

/**
 * Overlay registry listing/ticker onto fields when evidence extract left them empty.
 * Does not invent unlisted for unknown.
 */
export function applyListingRegistryToFields(
  fields: FinanceLiveField[],
  listing: FinanceListingMeta
): FinanceLiveField[] {
  let next = [...fields]

  const upsert = (key: FinanceLiveField['key'], value: string) => {
    const idx = next.findIndex((f) => f.key === key)
    const row = filledField(key, value, 'registry')
    if (idx >= 0) {
      const cur = next[idx]!
      if (cur.status === 'filled' && cur.value?.trim()) return
      next[idx] = row
    } else {
      next.push(row)
    }
  }

  if (listing.status === 'listed') {
    const exchanges = formatListingExchanges(listing)
    upsert('listing_status', `listed (${exchanges})`)
    if (listing.ticker || listing.nse || listing.nasdaq) {
      upsert('ticker', String(listing.ticker || listing.nse || listing.nasdaq))
    }
  } else if (listing.status === 'unlisted') {
    upsert('listing_status', 'unlisted')
  } else if (listing.status === 'unclear') {
    upsert('listing_status', `unclear — ${listing.asOfNote ?? 'registry/evidence conflict'}`)
  }
  // unknown: leave not_retrieved / absent — do not write "unlisted"

  return next
}
