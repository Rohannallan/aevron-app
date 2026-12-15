/**
 * R0 — quote vs results track split.
 * Run: node --import tsx scripts/finance-results-r0-audit.ts
 */

import {
  messageNeedsResultsSearch,
  messageNeedsValuationSearch,
  buildFinanceSearchQueryPasses,
  buildFinanceResultsQueryPasses,
  financeSearchShouldEarlyStop,
  resolveFinanceEntity,
  shouldAttemptQuoteVendor,
} from '../lib/agents/finance-domain'

function assert(cond: boolean, name: string): void {
  if (!cond) throw new Error(`FAIL: ${name}`)
  console.log(`PASS: ${name}`)
}

const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'

console.log('=== R0 SPLIT TRACKS AUDIT ===\n')

assert(messageNeedsValuationSearch(ask), 'ask needs valuation')
assert(messageNeedsResultsSearch(ask), 'ask needs results (P&L sufficiency)')

const entity = resolveFinanceEntity(ask)
assert(entity.listing.status === 'listed', 'entity listed')
assert(shouldAttemptQuoteVendor(entity.listing), 'vendor quote expected')

const fullPasses = buildFinanceSearchQueryPasses(ask, 'company')
const slimPasses = buildFinanceSearchQueryPasses(ask, 'company', {
  preferVendorQuote: true,
})
const quoteish = (q: string) =>
  /share price|live price|market cap|quote OR/i.test(q) &&
  !/revenue|EBITDA|PAT|results|cash flow/i.test(q)
const fullQuote = fullPasses.filter(quoteish).length
const slimQuote = slimPasses.filter(quoteish).length
assert(slimQuote < fullQuote, 'preferVendorQuote shrinks quote-first passes')
assert(slimQuote <= 1, 'at most one quote backup when vendor preferred')
assert(
  slimPasses[0] !== fullPasses[0] || slimQuote <= 1,
  'vendor prefer does not lead with full quote-first block'
)

const resultsPasses = buildFinanceResultsQueryPasses(ask)
assert(resultsPasses.length >= 5, 'results track has own pass list')
assert(
  resultsPasses.some((q) => /CNBC|PTI|Business Line|Economic Times/i.test(q)),
  'results queries hit wire/press'
)
assert(
  resultsPasses.some((q) => /revenue|EBITDA|PAT|results/i.test(q)),
  'results queries ask for P&L'
)

const pnlEvidence =
  'Clean Max Enviro Energy Solutions India Q1 FY27 revenue ₹832 crore adjusted EBITDA ₹494 crore PAT ₹55 crore Economic Times'
assert(
  !financeSearchShouldEarlyStop({
    message: ask,
    mode: 'company',
    evidenceSoFar: pnlEvidence,
    preferVendorQuote: false,
    deferResultsSufficiency: false,
  }),
  'without vendor prefer, valuation early-stop still needs quote cue'
)
assert(
  financeSearchShouldEarlyStop({
    message: ask,
    mode: 'company',
    evidenceSoFar: pnlEvidence,
    preferVendorQuote: true,
    deferResultsSufficiency: true,
  }),
  'vendor prefer + deferResults: P&L on-target can early-stop quote track'
)

console.log('\nR0 audit: complete')
