/**
 * R3 — CORRECTION footer death (user-facing).
 * Run: node --import tsx scripts/finance-results-r3-audit.ts
 */

import {
  applyFinanceOutputGate,
  rewriteFinanceNarrative,
  appendFinanceGateCorrection,
  shouldBufferFinanceTurn,
  extractFinanceLiveFields,
  applyListingRegistryToFields,
  applyUserStatedPriceToFields,
  listingMetaForAlias,
  buildFinanceLivePackStub,
} from '../lib/agents/finance-domain'

function assert(cond: boolean, name: string): void {
  if (!cond) throw new Error(`FAIL: ${name}`)
  console.log(`PASS: ${name}`)
}

const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'
const bad = `Cleanmax is unlisted — no live market quote. Peers like Greenko trade at 6–8x EV/EBITDA.
Q1 doesn’t appear publicly filed yet — go to BSE and pull it.`

console.log('=== R3 FOOTER DEATH AUDIT ===\n')

assert(shouldBufferFinanceTurn(ask), 'buffer: valuation/results ask buffers')

let { fields } = extractFinanceLiveFields(ask, 'company', {
  valuationAsk: true,
  entityHint: 'Clean Max Enviro Energy Solutions',
})
fields = applyListingRegistryToFields(fields, listingMetaForAlias('cleanmax'))
fields = applyUserStatedPriceToFields(fields, ask)
const pack = {
  ...buildFinanceLivePackStub({
    mode: 'company' as const,
    entity: 'Clean Max Enviro Energy Solutions',
    rawEvidence: '',
  }),
  fields,
  gaps: fields.filter((f) => f.status === 'not_retrieved').map((f) => f.key),
}

const gated = applyFinanceOutputGate({ text: bad, message: ask, pack })
assert(!gated.ok, 'gate fails on classic+absence')
assert(gated.gatedText === gated.rewrittenText, 'gatedText === rewrittenText (no footer)')
assert(!/CORRECTION \(finance output gate/i.test(gated.gatedText), 'gatedText has no CORRECTION')
assert(
  gated.correctionFooter != null && /CORRECTION \(finance output gate/i.test(gated.correctionFooter),
  'correctionFooter still built for logs'
)

const narrative = rewriteFinanceNarrative(bad, {
  message: ask,
  pack,
  correctionFooter: gated.correctionFooter,
})
assert(!/CORRECTION \(finance output gate/i.test(narrative), 'narrative helper never appends footer')

const noop = appendFinanceGateCorrection('body only', gated.correctionFooter)
assert(noop === 'body only', 'appendFinanceGateCorrection is no-op (R3)')

console.log('\nR3 audit: complete')
