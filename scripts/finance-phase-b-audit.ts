/**
 * Phase B audit — valuation search control-flow.
 * Run: npx tsx scripts/finance-phase-b-audit.ts
 */

import {
  buildFinanceSearchQueryPasses,
  messageNeedsValuationSearch,
  messageHasForwardTargetOnlyFy,
  financeEvidenceHasQuoteCue,
  financeSearchShouldEarlyStop,
  isFinanceLivePackFresh,
  buildFinanceLivePackStub,
} from '../lib/agents/finance-domain'

const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'
const pnlOnly =
  'Clean Max Enviro Energy Solutions Q1 revenue ₹832 crore PAT ₹55 crore EBITDA ₹494 crore operating cash flow ₹100 crore India enviro'

console.log('=== PHASE B AUDIT TRAIL ===\n')
console.log('ASK:', ask)
console.log('needsValuation:', messageNeedsValuationSearch(ask))
console.log('forwardTargetOnlyFy:', messageHasForwardTargetOnlyFy(ask))

const passes = buildFinanceSearchQueryPasses(ask, 'company')
console.log('\nPLANNED PASSES (' + passes.length + '):')
passes.forEach((q, i) => console.log(`  R${i}: ${q}`))

console.log('\nFIRST PASS IS LISTING/QUOTE?', /NSE|BSE|share price|CLEANMAX/i.test(passes[0] ?? ''))
console.log('HAS CLEANMAX TICKER?', passes.some((q) => /CLEANMAX/i.test(q)))
console.log(
  'HAS UNLISTED/PRE-IPO?',
  passes.some((q) => /pre-IPO|unlisted share/i.test(q))
)
console.log(
  'ANY PASS USES FY28 AS RESULTS PERIOD?',
  passes.filter((q) => /\bFY28\b/i.test(q))
)

console.log('\nEARLY-STOP PREDICATE:')
console.log(
  '  P&L+OCF only → stop?',
  financeSearchShouldEarlyStop({ message: ask, mode: 'company', evidenceSoFar: pnlOnly })
)
console.log('  hasQuoteCue(P&L)?', financeEvidenceHasQuoteCue(pnlOnly))
const withQuote = pnlOnly + ' NSE:CLEANMAX share price ₹1,312'
console.log(
  '  P&L+quote → stop?',
  financeSearchShouldEarlyStop({ message: ask, mode: 'company', evidenceSoFar: withQuote })
)

const pack = buildFinanceLivePackStub({
  mode: 'company',
  entity: 'Clean Max Enviro',
  rawEvidence: pnlOnly,
})
console.log(
  '\nPACK FRESH on valuation ask (P&L-only evidence)?',
  isFinanceLivePackFresh(pack, 'company', { message: ask })
)

console.log('\nPhase B audit: complete')
