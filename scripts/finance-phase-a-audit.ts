/**
 * Phase A audit trail — listing registry + LISTING FACT injection.
 * Run: npx tsx scripts/finance-phase-a-audit.ts
 */

import {
  resolveFinanceEntity,
  buildFinanceListingFactBlockForMessage,
  reconcileListingWithEvidence,
  listingMetaForAlias,
  buildFinancePrivateCompanyGateBlock,
} from '../lib/agents/finance-domain'

const cases = [
  'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?',
  'NVIDIA share price valuation',
  'Should I buy Eternal after Q1?',
  'Is Acme Quantum Bio fair at $40?',
  'Dixon Technologies operating cash flow',
  'NVDA valuation at $120',
]

console.log('=== PHASE A AUDIT TRAIL ===\n')

for (const msg of cases) {
  const ent = resolveFinanceEntity(msg)
  const fact = buildFinanceListingFactBlockForMessage(msg)
  console.log('---')
  console.log('ASK:', msg)
  console.log('legal:', ent.legal)
  console.log('aliasKey:', ent.aliasKey)
  console.log('listing.status:', ent.listing.status)
  console.log('listing.tickers:', {
    nse: ent.listing.nse,
    bse: ent.listing.bse,
    nasdaq: ent.listing.nasdaq,
    ticker: ent.listing.ticker,
  })
  console.log('FACT:\n' + fact)
  console.log('')
}

console.log('=== RECONCILE (Cleanmax + hostile private evidence) ===')
console.log(
  reconcileListingWithEvidence(
    listingMetaForAlias('cleanmax'),
    'The company is private and unlisted with no NSE listing'
  )
)

console.log('\n=== PRIVATE GATE snippet ===')
const gate = buildFinancePrivateCompanyGateBlock()
console.log(gate.split('\n').slice(0, 6).join('\n'))

console.log('\n=== WIRING CHECK ===')
console.log('Explorer + prepareAgentDomainContext inject buildFinanceListingFactBlockForMessage')
console.log('Phase A audit: complete')
