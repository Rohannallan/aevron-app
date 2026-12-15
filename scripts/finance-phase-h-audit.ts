/**
 * Phase H — full proof suite (ship gate).
 * Covers A→G acceptance for the Cleanmax valuation failure class.
 *
 * Run: node --import tsx scripts/finance-phase-h-audit.ts
 */

import {
  resolveFinanceEntity,
  buildFinanceListingFactBlockForMessage,
  buildSharedFinanceHonestyBlocks,
  buildFinanceSearchQueryPasses,
  financeSearchShouldEarlyStop,
  financeEvidenceHasQuoteCue,
  messageHasForwardTargetOnlyFy,
  messageNeedsValuationSearch,
  extractFinanceLiveFields,
  applyListingRegistryToFields,
  applyUserStatedPriceToFields,
  extractUserStatedMark,
  listingMetaForAlias,
  computeValuationSnapshot,
  applyFinanceOutputGate,
  buildFinanceLivePackStub,
  isFinanceLivePackFresh,
  type FinanceLivePack,
} from '../lib/agents/finance-domain'
import { buildFinanceChecklistSearchPrompt } from '../lib/agents/tier3-finance-checklist'

const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'

function assert(cond: boolean, name: string): void {
  if (!cond) throw new Error(`FAIL: ${name}`)
  console.log(`PASS: ${name}`)
}

function thinPack(evidence: string, message = ask): FinanceLivePack {
  const stub = buildFinanceLivePackStub({
    mode: 'company',
    entity: 'Clean Max Enviro Energy Solutions',
    rawEvidence: evidence,
  })
  let { fields } = extractFinanceLiveFields(`${message}\n\n${evidence}`, 'company', {
    valuationAsk: true,
    entityHint: 'Clean Max Enviro Energy Solutions',
  })
  fields = applyListingRegistryToFields(fields, listingMetaForAlias('cleanmax'))
  fields = applyUserStatedPriceToFields(fields, message)
  return {
    ...stub,
    fields,
    gaps: fields.filter((f) => f.status === 'not_retrieved').map((f) => f.key),
  }
}

console.log('=== PHASE H PROOF SUITE ===\n')

// Registry
const ent = resolveFinanceEntity(ask)
assert(ent.listing.status === 'listed', 'Registry: Cleanmax listed')
assert(ent.listing.nse === 'CLEANMAX', 'Registry: NSE CLEANMAX')
assert(ent.listing.bse === '544717', 'Registry: BSE 544717')

// Injection
const fact = buildFinanceListingFactBlockForMessage(ask)
assert(/LISTING FACT/i.test(fact), 'Injection: LISTING FACT header')
assert(/CLEANMAX/i.test(fact), 'Injection: CLEANMAX in FACT')
const honesty = buildSharedFinanceHonestyBlocks({ message: ask, pack: thinPack('Q1 EBITDA ₹494 crore') })
assert(/LISTING FACT/i.test(honesty) && /VALUATION COMPUTE/i.test(honesty), 'Injection: shared honesty stack')

// Queries
const passes = buildFinanceSearchQueryPasses(ask, 'company')
assert(
  /NSE|BSE|CLEANMAX|share price|market cap/i.test(passes[0] ?? ''),
  'Queries: first pass is quote/listing'
)
assert(passes.some((q) => /CLEANMAX/i.test(q)), 'Queries: CLEANMAX present')
assert(
  !passes.some((q) => /pre-?IPO|unlisted/i.test(q)),
  'Queries: not led by unlisted/pre-IPO'
)
assert(
  !passes.some((q) => /\bFY28\b/i.test(q)),
  'Period: vs FY28 does not become results periodStr'
)
assert(messageHasForwardTargetOnlyFy(ask) === true, 'Period: FY28 is forward-target-only')

// Early-stop
const pnlOcf =
  'Clean Max Enviro Q1 revenue ₹832 crore PAT ₹55 crore EBITDA ₹494 crore operating cash flow ₹100 crore'
assert(financeEvidenceHasQuoteCue(pnlOcf) === false, 'Early-stop: P&L+OCF is not quote cue')
assert(
  financeSearchShouldEarlyStop({
    message: ask,
    mode: 'company',
    evidenceSoFar: pnlOcf,
  }) === false,
  'Early-stop: valuation does not stop on P&L+OCF alone'
)

// Extract
const quoteFixture = `NSE:CLEANMAX BSE:544717 Share price ₹1,312.15. Market capitalisation ₹15,550 crore. Net debt ₹2,100 crore.`
const { fields: quoteFields } = extractFinanceLiveFields(
  `${ask}\n\n${quoteFixture}`,
  'company',
  { valuationAsk: true }
)
assert(
  quoteFields.some(
    (f) => f.key === 'last_price' && f.status === 'filled' && /1,?312/.test(String(f.value))
  ),
  'Extract: quote → last_price'
)
assert(
  quoteFields.some(
    (f) => f.key === 'ticker' && f.status === 'filled' && /CLEANMAX/i.test(String(f.value))
  ),
  'Extract: quote → ticker'
)

// Compute
const thin = thinPack('Q1 EBITDA ₹494 crore revenue ₹832 crore')
const thinCompute = computeValuationSnapshot(thin, ask)
assert(thinCompute.refuseEvMultiple === true, 'Compute: refuse EV without mcap')
assert(thinCompute.refusePeerMultiples === true, 'Compute: refuse invented peers')

// User mark
assert(
  extractUserStatedMark(ask)?.includes('1,350') === true,
  'User mark: At ₹1,350 extracted'
)
assert(
  thin.fields.some(
    (f) => f.key === 'last_price' && f.status === 'filled' && /1,?350/.test(String(f.value))
  ),
  'User mark: last_price filled from ask'
)

// Gate
const bad = applyFinanceOutputGate({
  text: `Cleanmax is unlisted — no live market quote. Peers like Greenko trade at 6–8x EV/EBITDA. My read is hold, but conditionally — do not add. Do you have a current market price? The company did not disclose net debt.`,
  message: ask,
  pack: thin,
})
assert(!bad.ok, 'Gate: bad Cleanmax prose fails')
assert(bad.violations.some((v) => v.code === 'false_unlisted'), 'Gate: false_unlisted')
assert(bad.violations.some((v) => v.code === 'invented_ev_multiple'), 'Gate: invented_ev_multiple')
assert(bad.violations.some((v) => v.code === 'ask_user_price'), 'Gate: ask_user_price blocked')
assert(
  bad.correctionFooter != null &&
    /CORRECTION \(finance output gate/i.test(bad.correctionFooter),
  'Gate: CORRECTION footer for logs'
)
assert(
  !/CORRECTION \(finance output gate/i.test(bad.gatedText),
  'Gate: gatedText has no CORRECTION (R3)'
)

const good = applyFinanceOutputGate({
  text: `NSE:CLEANMAX is listed. At ₹1,350, EV/EBITDA is refused — market_cap and net_debt not_retrieved. Peers not_retrieved.`,
  message: ask,
  pack: thin,
})
assert(good.ok, 'Gate: honest refuse shape passes')

// Freshness + checklist (G)
assert(
  isFinanceLivePackFresh(thinPack(pnlOcf), 'company', { message: ask }) === false,
  'Freshness: P&L-only pack not fresh for valuation'
)
assert(
  buildFinanceChecklistSearchPrompt(ask).includes('VALUATION / LISTING RETRIEVAL'),
  'Checklist: valuation retrieval required'
)
assert(messageNeedsValuationSearch(ask) === true, 'Intent: valuation ask detected')

console.log('\nPhase H proof suite: complete')
