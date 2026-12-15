/**
 * R2 — false-absence gate + header Results line.
 * Run: node --import tsx scripts/finance-results-r2-audit.ts
 */

import {
  enforceFinanceClaimContract,
  applyFinanceOutputGate,
  buildFinanceDeterministicHeader,
  extractFinanceLiveFields,
  applyListingRegistryToFields,
  applyUserStatedPriceToFields,
  listingMetaForAlias,
  buildFinanceLivePackStub,
  type FinanceLivePack,
} from '../lib/agents/finance-domain'

function assert(cond: boolean, name: string): void {
  if (!cond) throw new Error(`FAIL: ${name}`)
  console.log(`PASS: ${name}`)
}

const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'

function thinPack(evidence: string): FinanceLivePack {
  const stub = buildFinanceLivePackStub({
    mode: 'company',
    entity: 'Clean Max Enviro Energy Solutions',
    rawEvidence: evidence,
  })
  let { fields } = extractFinanceLiveFields(`${ask}\n\n${evidence}`, 'company', {
    valuationAsk: true,
    entityHint: 'Clean Max Enviro Energy Solutions',
  })
  fields = applyListingRegistryToFields(fields, listingMetaForAlias('cleanmax'))
  fields = applyUserStatedPriceToFields(fields, ask)
  return {
    ...stub,
    fields,
    gaps: fields.filter((f) => f.status === 'not_retrieved').map((f) => f.key),
  }
}

console.log('=== R2 FALSE-ABSENCE + HEADER AUDIT ===\n')

const emptyPack = thinPack('Cleanmax CLEANMAX NSE listed share price context only')
const headerEmpty = buildFinanceDeterministicHeader({ message: ask, pack: emptyPack })
assert(/Results:\s*not_retrieved/i.test(headerEmpty), 'header: Results not_retrieved on empty P&L')
assert(/RESULTS MISS/i.test(headerEmpty), 'header: RESULTS MISS language')

const filledPack = thinPack(
  'Q1 FY27 revenue ₹832 crore adjusted EBITDA ₹494 crore PAT ₹55 crore Clean Max Enviro'
)
const headerFilled = buildFinanceDeterministicHeader({ message: ask, pack: filledPack })
assert(/Results:\s*filled/i.test(headerFilled), 'header: Results filled')
assert(/832/.test(headerFilled) && /494/.test(headerFilled), 'header: shows key figures')

const bad = `Q1 FY27 numbers don't appear publicly filed or indexed yet.
Filings may still be in the disclosure pipeline — go to BSE and pull the filing yourself.`
const rewritten = enforceFinanceClaimContract({
  text: bad,
  message: ask,
  pack: emptyPack,
})
assert(rewritten.violations.some((v) => v.code === 'false_absence'), 'contract: false_absence')
assert(
  !/appear publicly filed|disclosure pipeline/i.test(rewritten.text),
  'contract: not-filed / pipeline gone'
)
assert(!/go to BSE/i.test(rewritten.text), 'contract: BSE homework gone')
assert(/RESULTS MISS \(typed\)/i.test(rewritten.text), 'contract: typed RESULTS MISS inserted')

const honest = `Q1 FY27 revenue was ₹832 crore, adj. EBITDA ₹494 crore, PAT ₹55 crore (press). EV/EBITDA cannot be stated — market_cap not_retrieved.`
const honestGate = applyFinanceOutputGate({
  text: honest,
  message: ask,
  pack: filledPack,
})
assert(honestGate.ok || !honestGate.violations.some((v) => v.code === 'false_absence'), 'honest P&L prose: no false_absence')

console.log('\nR2 audit: complete')
