/**
 * Phase C audit — structured listing/price/mcap/shares/debt extract.
 * Run: npx tsx scripts/finance-phase-c-audit.ts
 */

import {
  extractFinanceLiveFields,
  applyListingRegistryToFields,
  applyUserStatedPriceToFields,
  listingMetaForAlias,
  requiredLiveFieldsForMode,
  messageNeedsValuationSearch,
} from '../lib/agents/finance-domain'

const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'
const livemint = `
Clean Max Enviro Energy Solutions Ltd NSE:CLEANMAX BSE:544717
Share price ₹1,312.15 (-1.16%). Market capitalisation ₹15,550 crore.
Equity capital ₹11.71 crore. Net debt ₹2,100 crore.
Q1 revenue ₹832 crore EBITDA ₹494 crore.
`

console.log('=== PHASE C AUDIT ===\n')
console.log('valuationAsk?', messageNeedsValuationSearch(ask))
console.log(
  'required extras:',
  requiredLiveFieldsForMode('company', { valuationAsk: true }).filter((k) =>
    ['listing_status', 'ticker', 'last_price', 'market_cap', 'shares_outstanding', 'net_debt'].includes(
      k
    )
  )
)

const { fields } = extractFinanceLiveFields(`${ask}\n\n${livemint}`, 'company', {
  valuationAsk: true,
  entityHint: 'Clean Max Enviro Energy Solutions',
})
let merged = applyListingRegistryToFields(fields, listingMetaForAlias('cleanmax'))
merged = applyUserStatedPriceToFields(merged, ask)

const show = (k: string) => {
  const f = merged.find((x) => x.key === k)
  console.log(`  ${k}: [${f?.status}] ${f?.value ?? '—'} source=${f?.source ?? '—'}`)
}

console.log('\nEXTRACT+REGISTRY:')
;[
  'listing_status',
  'ticker',
  'last_price',
  'market_cap',
  'shares_outstanding',
  'net_debt',
  'valuation_anchor',
].forEach(show)

const userOnly = extractFinanceLiveFields(ask, 'company', { valuationAsk: true }).fields
const withUser = applyUserStatedPriceToFields(
  applyListingRegistryToFields(userOnly, listingMetaForAlias('cleanmax')),
  ask
)
console.log('\nUSER MARK ONLY (no market evidence):')
;[
  'listing_status',
  'ticker',
  'last_price',
].forEach((k) => {
  const f = withUser.find((x) => x.key === k)
  console.log(`  ${k}: [${f?.status}] ${f?.value ?? '—'} source=${f?.source ?? '—'}`)
})

console.log('\nPhase C audit: complete')
