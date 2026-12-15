/**
 * Fix-3 — real quote path for registry-listed / locked tickers.
 * Vendor (Yahoo chart) fills last_price source=market; failure is fail-closed:
 * pack untouched, user mark preserved, listing never downgraded, no invented
 * price. Offline by design — vendor calls are exercised via the pure apply
 * helper and an injected fake fetcher. Live probe only with FINANCE_QUOTE_LIVE=1.
 *
 * Run: node --import tsx scripts/finance-fix-3-audit.ts
 */

import {
  applyQuoteSnapshotToFields,
  fetchFinanceQuoteSnapshot,
  getConfiguredQuoteVendor,
  yahooSymbolCandidates,
  parseYahooChartMeta,
  shouldAttemptQuoteVendor,
  enrichPackWithQuoteVendor,
  buildFinanceDeterministicHeader,
  buildFinanceLivePackStub,
  extractFinanceLiveFields,
  applyListingRegistryToFields,
  applyUserStatedPriceToFields,
  listingMetaForAlias,
  type FinanceLivePack,
  type FinanceQuoteSnapshot,
} from '../lib/agents/finance-domain'

const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'

function assert(cond: boolean, name: string): void {
  if (!cond) throw new Error(`FAIL: ${name}`)
  console.log(`PASS: ${name}`)
}

function thinPack(message: string): FinanceLivePack {
  const stub = buildFinanceLivePackStub({
    mode: 'company',
    entity: 'Clean Max Enviro Energy Solutions',
    rawEvidence: 'Clean Max Enviro Q1 EBITDA ₹494 crore revenue ₹832 crore',
  })
  let { fields } = extractFinanceLiveFields(
    `${message}\n\nClean Max Enviro Q1 EBITDA ₹494 crore revenue ₹832 crore`,
    'company',
    { valuationAsk: true, entityHint: 'Clean Max Enviro Energy Solutions' }
  )
  fields = applyListingRegistryToFields(fields, listingMetaForAlias('cleanmax'))
  fields = applyUserStatedPriceToFields(fields, message)
  return {
    ...stub,
    fields,
    gaps: fields.filter((f) => f.status === 'not_retrieved').map((f) => f.key),
  }
}

const FAKE_YAHOO: FinanceQuoteSnapshot = {
  symbol: 'CLEANMAX.NS',
  last_price: 1312.15,
  currency: 'INR',
  change_pct: -0.82,
  as_of: '2026-08-03T10:00:00.000Z',
  source: 'yahoo',
  market_cap: 15_550 * 1e7,
}

const FAKE_FAIL: FinanceQuoteSnapshot = {
  symbol: 'CLEANMAX.NS',
  last_price: null,
  currency: null,
  change_pct: null,
  as_of: '2026-08-03T10:00:00.000Z',
  source: 'unavailable',
  raw_note: 'yahoo fetch failed — retrieval gap, not unlisted',
}

async function main(): Promise<void> {
  console.log('=== FIX-3 QUOTE VENDOR AUDIT ===\n')

  // ── applyQuoteSnapshotToFields: fake yahoo snapshot fills market fields ─────
  const pack = thinPack(ask)
  const userMarkBefore = pack.fields.find((f) => f.key === 'last_price')
  assert(
    userMarkBefore?.source === 'user_stated' && /1,?350/.test(String(userMarkBefore.value)),
    'apply: thin pack starts with user_stated ₹1,350 mark'
  )

  const applied = applyQuoteSnapshotToFields(pack.fields, FAKE_YAHOO)
  const appliedPrice = applied.find((f) => f.key === 'last_price')
  assert(
    appliedPrice?.status === 'filled' && appliedPrice.source === 'market',
    'apply: last_price filled source=market from yahoo snapshot'
  )
  assert(/1,?312/.test(String(appliedPrice?.value)), 'apply: market price carries 1,312.15')
  assert(
    applied.some((f) => f.key === 'ticker' && f.status === 'filled' && /CLEANMAX/i.test(String(f.value))),
    'apply: ticker kept/filled'
  )
  assert(
    applied.some((f) => f.key === 'market_cap' && /15,?550/.test(String(f.value))),
    'apply: market_cap filled from yahoo meta (₹15,550 crore)'
  )
  assert(
    applied.some((f) => f.key === 'listing_status' && /listed/i.test(String(f.value))),
    'apply: listing_status stays listed after vendor fill'
  )

  // ── Vendor fail snapshot: no wipe, no invention, user mark preserved ────────
  const failed = applyQuoteSnapshotToFields(pack.fields, FAKE_FAIL)
  assert(failed === pack.fields, 'fail: unavailable snapshot leaves fields untouched')
  const failedPrice = failed.find((f) => f.key === 'last_price')
  assert(
    failedPrice?.source === 'user_stated' && /1,?350/.test(String(failedPrice.value)),
    'fail: user_stated ₹1,350 mark preserved when vendor unavailable'
  )
  assert(
    failed.some((f) => f.key === 'listing_status' && /listed/i.test(String(f.value))),
    'fail: listing not wiped by vendor failure'
  )
  assert(!failed.some((f) => f.key === 'last_price' && /1,?312/.test(String(f.value))), 'fail: no invented price')

  // ── Header: market-filled pack shows Independent quote: filled ──────────────
  const marketPack: FinanceLivePack = { ...pack, fields: applied }
  const header = buildFinanceDeterministicHeader({ message: ask, pack: marketPack })
  const quoteLine = header.split('\n').find((l) => l.startsWith('Independent quote:')) ?? ''
  assert(/^Independent quote: filled/.test(quoteLine), 'header: Independent quote: filled with market price')
  assert(/1,?312/.test(quoteLine), 'header: quote line carries vendor price')
  assert(/Mark: [^\n]*source=market/.test(header), 'header: mark source=market when vendor filled')
  assert(!/\bunlisted\b/i.test(header), 'header: never unlisted for Cleanmax')

  const failHeader = buildFinanceDeterministicHeader({ message: ask, pack })
  assert(
    /Independent quote: not_retrieved/.test(failHeader) && /Mark: [^\n]*user_stated/.test(failHeader),
    'header: vendor fail → quote not_retrieved, user mark kept (Fix-2 framing)'
  )

  // ── getConfiguredQuoteVendor / shouldAttemptQuoteVendor policy ──────────────
  const envBefore = process.env.FINANCE_QUOTE_VENDOR
  delete process.env.FINANCE_QUOTE_VENDOR
  assert(getConfiguredQuoteVendor() === 'web_search', 'vendor: env unset → web_search (documented default)')
  assert(
    shouldAttemptQuoteVendor(listingMetaForAlias('cleanmax')) === true,
    'vendor: env unset still auto-attempts yahoo for listed ticker'
  )
  assert(
    shouldAttemptQuoteVendor({ status: 'unknown' }) === false,
    'vendor: unknown listing never fetched'
  )
  process.env.FINANCE_QUOTE_VENDOR = 'yahoo'
  assert(getConfiguredQuoteVendor() === 'yahoo', 'vendor: env yahoo honored')
  process.env.FINANCE_QUOTE_VENDOR = 'web_search'
  assert(
    shouldAttemptQuoteVendor(listingMetaForAlias('cleanmax')) === false,
    'vendor: explicit web_search opts out of live fetch'
  )
  process.env.FINANCE_QUOTE_VENDOR = 'nonsense'
  assert(getConfiguredQuoteVendor() === 'web_search', 'vendor: invalid env falls back to web_search')
  if (envBefore === undefined) delete process.env.FINANCE_QUOTE_VENDOR
  else process.env.FINANCE_QUOTE_VENDOR = envBefore

  // ── Symbol candidates + pure yahoo parse ────────────────────────────────────
  const cmSyms = yahooSymbolCandidates({ listing: listingMetaForAlias('cleanmax') })
  assert(cmSyms.includes('CLEANMAX.NS') && cmSyms.includes('544717.BO'), 'symbols: NSE .NS + BSE .BO')
  assert(
    yahooSymbolCandidates({ listing: listingMetaForAlias('nvidia') })[0] === 'NVDA',
    'symbols: US listing plain NVDA'
  )
  assert(
    yahooSymbolCandidates({ symbol: 'CLEANMAX', exchange: 'NSE' })[0] === 'CLEANMAX.NS',
    'symbols: exchange hint NSE → .NS'
  )
  const parsed = parseYahooChartMeta(
    {
      chart: {
        result: [
          {
            meta: {
              currency: 'INR',
              symbol: 'CLEANMAX.NS',
              regularMarketPrice: 1312.15,
              chartPreviousClose: 1323,
              regularMarketTime: 1754215200,
            },
          },
        ],
      },
    },
    'CLEANMAX.NS'
  )
  assert(
    parsed?.source === 'yahoo' && parsed.last_price === 1312.15 && parsed.currency === 'INR',
    'parse: yahoo chart meta → price/currency/source'
  )
  assert(parsed?.change_pct != null && parsed.change_pct < 0, 'parse: change_pct from previous close')
  assert(parseYahooChartMeta({ chart: { result: [] } }, 'X') === null, 'parse: empty body → null, never invented')

  // ── enrichPackWithQuoteVendor: injected fake fetcher (offline) ──────────────
  const enriched = await enrichPackWithQuoteVendor(thinPack(ask), ask, {
    fetchSnapshot: async () => FAKE_YAHOO,
  })
  assert(enriched.attempted === true && enriched.snapshot?.source === 'yahoo', 'enrich: vendor attempted for locked listed ticker')
  assert(
    enriched.pack.fields.some((f) => f.key === 'last_price' && f.source === 'market'),
    'enrich: pack last_price source=market'
  )
  assert(!enriched.pack.gaps.includes('last_price'), 'enrich: last_price out of gaps')
  assert(
    enriched.pack.source_notes.some((n) => /Independent quote \(yahoo\)/.test(n)),
    'enrich: typed source note appended'
  )

  const enrichFail = await enrichPackWithQuoteVendor(thinPack(ask), ask, {
    fetchSnapshot: async () => FAKE_FAIL,
  })
  assert(enrichFail.attempted === true && enrichFail.snapshot?.source === 'unavailable', 'enrich: fail attempt reported')
  assert(
    enrichFail.pack.fields.some(
      (f) => f.key === 'last_price' && f.source === 'user_stated' && /1,?350/.test(String(f.value))
    ),
    'enrich: vendor fail keeps user_stated mark'
  )
  assert(
    enrichFail.pack.fields.some((f) => f.key === 'listing_status' && /listed/i.test(String(f.value))),
    'enrich: vendor fail keeps listing listed'
  )

  const enrichUnknown = await enrichPackWithQuoteVendor(
    buildFinanceLivePackStub({ mode: 'company', entity: 'Acme Widgets', rawEvidence: '' }),
    'Is Acme Widgets fair at ₹100?',
    { fetchSnapshot: async () => FAKE_YAHOO }
  )
  assert(enrichUnknown.attempted === false, 'enrich: unknown entity never fetches vendor')

  // ── Optional live probe (network) — FINANCE_QUOTE_LIVE=1 only ───────────────
  if (process.env.FINANCE_QUOTE_LIVE === '1') {
    const live = await fetchFinanceQuoteSnapshot({
      symbol: 'NVDA',
      listing: listingMetaForAlias('nvidia'),
    })
    console.log(`live probe: source=${live.source} last=${live.last_price} ${live.currency ?? ''}`)
    assert(live.source === 'yahoo' || live.source === 'unavailable', 'live: source ∈ {yahoo, unavailable}')
    if (live.source === 'unavailable') {
      assert(live.last_price === null, 'live: unavailable never carries a price')
    } else {
      assert(live.last_price != null && live.last_price > 0, 'live: yahoo success has real price')
    }
  } else {
    console.log('live probe: skipped (set FINANCE_QUOTE_LIVE=1 to run)')
  }

  console.log('\nFix-3 audit: complete')
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
