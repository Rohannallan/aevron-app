import assert from 'node:assert/strict'
import {
  clearQuoteCache,
  getCachedQuote,
  quoteCacheKey,
  setCachedQuote,
  quoteCacheSize,
} from '@/lib/agents/finance-domain'
import type { FinanceQuoteSnapshot } from '@/lib/agents/finance-domain/market-data'

clearQuoteCache()
const key = quoteCacheKey(['INFY.NS', 'INFY'])
assert.equal(key, 'INFY.NS|INFY')

const snap: FinanceQuoteSnapshot = {
  symbol: 'INFY.NS',
  last_price: 1130.1,
  currency: 'INR',
  change_pct: -1.2,
  as_of: new Date().toISOString(),
  source: 'yahoo',
  raw_note: 'test',
}

assert.equal(getCachedQuote(key), null, 'empty cache')
setCachedQuote(key, snap)
assert.equal(quoteCacheSize(), 1)
const hit = getCachedQuote(key)
assert(hit && hit.last_price === 1130.1, 'cache hit')
assert(/cache/i.test(hit!.raw_note ?? ''), 'cache note')

setCachedQuote(key, {
  ...snap,
  last_price: null,
  source: 'unavailable',
})
assert(getCachedQuote(key)?.last_price === 1130.1, 'unavailable must not overwrite good quote')

clearQuoteCache()
console.log('finance-quote-cache-audit: ok')
