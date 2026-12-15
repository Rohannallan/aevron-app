/**
 * R1 — dedicated earnings fetcher (offline).
 * Run: node --import tsx scripts/finance-results-r1-audit.ts
 */

import {
  buildFinanceResultsQueryPasses,
  financeEvidenceHasResultsCue,
  extractFinanceLiveFields,
  applyListingRegistryToFields,
  listingMetaForAlias,
  formatFinanceResultsMissNote,
  resolveFinanceEntity,
  financePackHasResultsFigures,
  buildFinanceLivePackStub,
  resolveResultsSearchModel,
  shouldEscalateResultsSearch,
} from '../lib/agents/finance-domain'

function assert(cond: boolean, name: string): void {
  if (!cond) throw new Error(`FAIL: ${name}`)
  console.log(`PASS: ${name}`)
}

const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'
const cnbcLike = `
Clean Max Enviro Energy Solutions reported Q1 FY27 results.
Revenue of Rs 832 crore. Adj. EBITDA of Rs 494 crore. PAT of Rs 55 crore.
Source: CNBC-TV18 / PTI wire.
`

console.log('=== R1 RESULTS FETCHER AUDIT ===\n')

const prevModel = process.env.FINANCE_RESULTS_SEARCH_MODEL
delete process.env.FINANCE_RESULTS_SEARCH_MODEL
assert(/haiku/i.test(resolveResultsSearchModel()), 'default results model is Haiku (PR2)')
process.env.FINANCE_RESULTS_SEARCH_MODEL = 'sonnet'
assert(/sonnet/i.test(resolveResultsSearchModel()), 'sonnet override explicit')
process.env.FINANCE_RESULTS_SEARCH_MODEL = 'haiku'
assert(/haiku/i.test(resolveResultsSearchModel()), 'haiku override explicit')
if (prevModel === undefined) delete process.env.FINANCE_RESULTS_SEARCH_MODEL
else process.env.FINANCE_RESULTS_SEARCH_MODEL = prevModel
assert(
  shouldEscalateResultsSearch(ask, true) === true,
  'escalate when miss + valuation ask'
)
assert(
  shouldEscalateResultsSearch('how was practice today', true) === false,
  'no escalate on non-finance'
)
assert(
  shouldEscalateResultsSearch(ask, false) === false,
  'no escalate when results already hit'
)

const queries = buildFinanceResultsQueryPasses(ask)
assert(queries.some((q) => /Clean Max|CLEANMAX/i.test(q)), 'queries include legal/ticker')
assert(queries.some((q) => /Q1|quarterly|FY/i.test(q)), 'queries include period')
assert(queries.some((q) => /CNBC|PTI/i.test(q)), 'queries target CNBC/PTI')

assert(financeEvidenceHasResultsCue(cnbcLike), 'CNBC-like text has results cue')
assert(
  !financeEvidenceHasResultsCue('Cleanmax share price ₹1349 NSE listed'),
  'quote-only text is not results cue'
)

let { fields } = extractFinanceLiveFields(`${ask}\n\n${cnbcLike}`, 'company', {
  valuationAsk: true,
  entityHint: 'Clean Max Enviro Energy Solutions',
})
fields = applyListingRegistryToFields(fields, listingMetaForAlias('cleanmax'))
const rev = fields.find((f) => f.key === 'revenue')
const ebitda = fields.find((f) => f.key === 'ebitda_or_op')
const pat = fields.find((f) => f.key === 'pat')
assert(rev?.status === 'filled' && /832/.test(String(rev.value)), 'extract revenue 832')
assert(ebitda?.status === 'filled' && /494/.test(String(ebitda.value)), 'extract EBITDA 494')
assert(pat?.status === 'filled' && /55/.test(String(pat.value)), 'extract PAT 55')

const stub = buildFinanceLivePackStub({
  mode: 'company',
  entity: 'Clean Max Enviro Energy Solutions',
  rawEvidence: cnbcLike,
})
const pack = { ...stub, fields, gaps: [] }
assert(financePackHasResultsFigures(pack), 'pack has results figures')

const miss = formatFinanceResultsMissNote(resolveFinanceEntity(ask))
assert(/RESULTS MISS \(typed\)/i.test(miss), 'typed RESULTS MISS')
assert(/not_retrieved after dedicated results search/i.test(miss), 'miss is retrieval gap')
assert(/never infer/i.test(miss), 'miss forbids unpublished inference')

console.log('\nR1 audit: complete')
