/**
 * Phase D audit — valuation compute refuse rules.
 * Run: npx tsx scripts/finance-phase-d-audit.ts
 */

import {
  computeValuationSnapshot,
  formatValuationComputeBlock,
  buildFinanceLivePackStub,
  extractFinanceLiveFields,
  applyListingRegistryToFields,
  applyUserStatedPriceToFields,
  listingMetaForAlias,
  type FinanceLivePack,
} from '../lib/agents/finance-domain'

const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'

function packFromEvidence(evidence: string, message: string): FinanceLivePack {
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
  return { ...stub, fields, gaps: fields.filter((f) => f.status === 'not_retrieved').map((f) => f.key) }
}

console.log('=== PHASE D AUDIT ===\n')

const thin = packFromEvidence(
  'Clean Max Enviro Q1 EBITDA ₹494 crore revenue ₹832 crore India enviro',
  ask
)
const thinR = computeValuationSnapshot(thin, ask)
console.log('THIN (user mark + Q1 EBITDA, no mcap/debt):')
console.log('  refuseEvMultiple:', thinR.refuseEvMultiple)
console.log('  refusePeerMultiples:', thinR.refusePeerMultiples)
console.log('  mark:', thinR.mark)
console.log('  ebitda:', thinR.ebitdaCrore, 'runRate:', thinR.ebitdaAnnualizedRunRateCrore)
console.log('  impliedEv:', thinR.impliedEvEbitda, 'mcapProxy:', thinR.impliedMcapEbitda)
console.log('\nBLOCK:\n' + formatValuationComputeBlock(thinR))

const fullEv = packFromEvidence(
  `NSE:CLEANMAX Share price ₹1,312. Market capitalisation ₹15,550 crore. Net debt ₹2,100 crore.
Q1 EBITDA ₹494 crore. Peer EV/EBITDA Adani Green 18x.`,
  ask
)
const fullR = computeValuationSnapshot(fullEv, ask)
console.log('\nFULL (mcap + net debt + Q1 EBITDA):')
console.log('  refuseEvMultiple:', fullR.refuseEvMultiple)
console.log('  impliedEvEbitda:', fullR.impliedEvEbitda)
console.log('  method:', fullR.impliedMethod)

const mcapOnly = packFromEvidence(
  `NSE:CLEANMAX Share price ₹1,312. Market capitalisation ₹15,550 crore.
Q1 EBITDA ₹494 crore.`,
  ask
)
const mcapR = computeValuationSnapshot(mcapOnly, ask)
console.log('\nMCAP ONLY (no net debt):')
console.log('  refuseEvMultiple:', mcapR.refuseEvMultiple)
console.log('  impliedEv:', mcapR.impliedEvEbitda, 'mcapProxy:', mcapR.impliedMcapEbitda)

console.log('\nPhase D audit: complete')
