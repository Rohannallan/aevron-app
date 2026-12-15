/**
 * Fix-3 — vendor quote enrichment for the shared live-pack resolve path.
 * Registry-listed / locked tickers get a real independent quote attempt
 * (free Yahoo chart endpoint) instead of relying on web_search prose alone.
 * Vendor failure leaves the pack untouched: listing stays listed (Fix-2
 * header owns that), a user_stated mark survives, no price is invented.
 */

import type { FinanceLivePack } from './types'
import type { FinanceListingMeta } from './listing-registry'
import { reconcileListingWithEvidence } from './listing-registry'
import { resolveFinanceEntity } from './multi-pass-search'
import { gapsFromFields } from './extract-live-fields'
import {
  applyQuoteSnapshotToFields,
  fetchFinanceQuoteSnapshot,
  type FinanceQuoteSnapshot,
} from './market-data'

function listingSymbol(listing: FinanceListingMeta): string | null {
  return listing.ticker ?? listing.nse ?? listing.nasdaq ?? listing.nyse ?? listing.bse ?? null
}

/**
 * Attempt the live vendor when the ticker is a known listed name:
 * - FINANCE_QUOTE_VENDOR=web_search → explicit opt-out, never fetch.
 * - Otherwise (unset default OR yahoo/polygon set) → attempt for
 *   listing.status==='listed' with a known symbol. web_search stays the
 *   fallback evidence path, not a reason to skip a real quote.
 */
export function shouldAttemptQuoteVendor(listing: FinanceListingMeta): boolean {
  if (process.env.FINANCE_QUOTE_VENDOR?.toLowerCase() === 'web_search') return false
  return listing.status === 'listed' && Boolean(listingSymbol(listing))
}

export type EnrichPackWithQuoteVendorResult = {
  pack: FinanceLivePack
  /** null when no vendor attempt was made */
  snapshot: FinanceQuoteSnapshot | null
  attempted: boolean
}

/**
 * After entity lock: fetch an independent quote for listed tickers and apply
 * it onto pack fields (last_price source=market, ticker/market_cap if empty).
 * Skips when: entity not listed, no symbol, vendor opted out, or the pack
 * already carries a market-sourced last_price this turn.
 */
export async function enrichPackWithQuoteVendor(
  pack: FinanceLivePack,
  message: string,
  opts?: { fetchSnapshot?: typeof fetchFinanceQuoteSnapshot }
): Promise<EnrichPackWithQuoteVendorResult> {
  const entity = resolveFinanceEntity(message)
  const listing = pack.raw_evidence?.trim()
    ? reconcileListingWithEvidence(entity.listing, pack.raw_evidence)
    : entity.listing

  if (!shouldAttemptQuoteVendor(listing)) {
    return { pack, snapshot: null, attempted: false }
  }

  const lastPrice = pack.fields.find((f) => f.key === 'last_price')
  if (lastPrice?.status === 'filled' && lastPrice.source === 'market' && lastPrice.value?.trim()) {
    return { pack, snapshot: null, attempted: false }
  }

  const fetchSnapshot = opts?.fetchSnapshot ?? fetchFinanceQuoteSnapshot
  let snapshot: FinanceQuoteSnapshot
  try {
    snapshot = await fetchSnapshot({ symbol: listingSymbol(listing), listing })
  } catch {
    // fetchFinanceQuoteSnapshot never throws; belt-and-braces for injected impls
    return { pack, snapshot: null, attempted: true }
  }

  if (snapshot.source === 'unavailable' || snapshot.last_price == null) {
    // Fail-closed: pack unchanged — last_price stays user_stated / not_retrieved,
    // listing stays listed. Never invent a price, never claim unlisted.
    return { pack, snapshot, attempted: true }
  }

  const fields = applyQuoteSnapshotToFields(pack.fields, snapshot)
  const note = `Independent quote (${snapshot.source}): ${snapshot.symbol} ${snapshot.last_price} ${snapshot.currency ?? ''} as_of=${snapshot.as_of}`
  return {
    pack: {
      ...pack,
      fields,
      gaps: gapsFromFields(fields),
      source_notes: [...pack.source_notes, note].slice(-6),
    },
    snapshot,
    attempted: true,
  }
}
