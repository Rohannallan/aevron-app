/**
 * Fix-6 — permanent finance ship gate (full acceptance).
 * Proves Fix-0..5 stack against the locked failure matrix.
 *
 * Run: node --import tsx scripts/finance-fix-6-audit.ts
 * Full gate: node --import tsx scripts/finance-permanent-ship-gate.ts
 */

import {
  resolveFinanceEntity,
  resolveFinanceEntityClosest,
  formatFinanceEntityClarifyPrompt,
  buildFinanceListingFactBlockForMessage,
  buildFinanceDeterministicHeader,
  shouldBufferFinanceTurn,
  enforceFinanceClaimContract,
  applyFinanceOutputGate,
  applyQuoteSnapshotToFields,
  formatFinanceSearchMissNote,
  assertFinancePackListingInvariant,
  extractUserStatedMark,
  extractFinanceLiveFields,
  applyListingRegistryToFields,
  applyUserStatedPriceToFields,
  buildFinanceLivePackStub,
  listingMetaForAlias,
  computeImpliedEbitdaMargin,
  type FinanceLivePack,
  type FinanceLiveField,
} from '../lib/agents/finance-domain'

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

console.log('=== FIX-6 PERMANENT SHIP GATE ===\n')

// Fix-0 entity
for (const variant of ['cleanmax', 'Clean Max', 'CLEANMAX', 'clean max enviro', 'cleenmax']) {
  const e = resolveFinanceEntity(variant)
  assert(e.aliasKey === 'cleanmax', `entity: "${variant}" → cleanmax`)
  assert(e.listing.status === 'listed' && e.listing.nse === 'CLEANMAX', `entity: "${variant}" listed CLEANMAX`)
  assert(e.listing.bse === '544717', `entity: "${variant}" BSE 544717`)
}
const amb = resolveFinanceEntityClosest('dixon or reliance valuation')
assert(amb.needsClarification === true, 'entity: ambiguous needs clarify')
assert(amb.listing.status !== 'listed' || amb.confidence !== 'high', 'entity: ambiguous no silent high lock')
const clarify = formatFinanceEntityClarifyPrompt(amb)
assert(/which|company|mean/i.test(clarify) && !/is exchange-listed/i.test(clarify), 'entity: clarify does not invent listing')

// Fix-2 header
const pack = thinPack('Q1 FY27 revenue ₹832 crore EBITDA ₹494 crore')
const header = buildFinanceDeterministicHeader({ message: ask, pack })
assert(/LISTED/i.test(header) && /CLEANMAX/i.test(header) && /544717/.test(header), 'header: LISTED CLEANMAX/544717')
assert(!/listing[^\n]*not_retrieved/i.test(header), 'header: never listing not_retrieved for listed')
assert(/1,?350/.test(header), 'header: mark ₹1,350')
assert(/REFUSED/i.test(header), 'header: EV REFUSED thin pack')
assert(/not_retrieved|filled/i.test(header) && !/\bunlisted\b/i.test(header), 'header: quote status never unlisted')

// Fix-1 claim contract soft + classic
const soft = `CleanMax does not have a retrievable live secondary market quote on BSE or NSE.
Listing status: not_retrieved. Your ₹1,350 remains the only working price anchor.`
const softR = enforceFinanceClaimContract({ text: soft, message: ask, pack })
assert(softR.rewritten, 'contract: soft euphemisms rewritten')
assert(!/retrievable live secondary market quote/i.test(softR.text), 'contract: euphemism gone')
assert(!/Listing status:\s*not_retrieved/i.test(softR.text), 'contract: listing not_retrieved gone')
assert(/LISTING FACT|exchange-listed|CLEANMAX/i.test(softR.text), 'contract: FACT language present')

const classic = `Cleanmax is unlisted — no live market quote. Peers like Greenko trade at 6–8x EV/EBITDA.
My read is hold, but conditionally — do not add. Do you have a current market price?
The company did not disclose net debt.`
const classicR = applyFinanceOutputGate({ text: classic, message: ask, pack })
assert(!classicR.ok && classicR.rewritten, 'gate: classic fails and rewrites')
const classicBody = (classicR.rewrittenText ?? classicR.gatedText).split('CORRECTION')[0]
assert(
  !/\bis unlisted\b/i.test(classicBody) && !/\bunlisted —/i.test(classicBody),
  'gate: body unlisted-as-fact gone'
)
assert(!/6\s*[-–]\s*8\s*[x×]/i.test(classicBody), 'gate: invented 6–8x gone')
assert(shouldBufferFinanceTurn(ask), 'buffer: valuation buffers')
assert(shouldBufferFinanceTurn('Should I hold Cleanmax at ₹1350?'), 'buffer: verdict buffers')

// Fix-3 vendor apply offline
let fields: FinanceLiveField[] = applyUserStatedPriceToFields(
  applyListingRegistryToFields(
    extractFinanceLiveFields(ask, 'company', { valuationAsk: true }).fields,
    listingMetaForAlias('cleanmax')
  ),
  ask
)
fields = applyQuoteSnapshotToFields(fields, {
  symbol: 'CLEANMAX.NS',
  last_price: 1312.15,
  currency: 'INR',
  change_pct: -0.82,
  as_of: '2026-08-03T10:00:00.000Z',
  source: 'yahoo',
  market_cap: 15_550 * 1e7,
})
assert(
  fields.some((f) => f.key === 'last_price' && f.source === 'market' && /1,?312/.test(String(f.value))),
  'vendor: apply fills market last_price'
)

// Fix-4 miss note + invariant
const miss = formatFinanceSearchMissNote(resolveFinanceEntity(ask))
assert(/listed/i.test(miss) && /CLEANMAX/i.test(miss) && /not_retrieved/i.test(miss), 'miss note: listed + ticker + not_retrieved')
assert(/not unlisted/i.test(miss) || /not ['"]no market/i.test(miss), 'miss note: forbids unlisted / no-market reframe')
assert(!/\bis unlisted\b/i.test(miss), 'miss note: does not assert unlisted')
const broken = thinPack('Q1 revenue')
broken.fields = broken.fields.map((f) =>
  f.key === 'listing_status' ? { ...f, status: 'not_retrieved' as const, value: null } : f
)
const repaired = assertFinancePackListingInvariant(broken, ask)
assert(
  repaired.fields.some((f) => f.key === 'listing_status' && f.status === 'filled' && /listed/i.test(String(f.value))),
  'invariant: repairs listing_status'
)

// Fix-5 arithmetic + period pollution
const marginPack = thinPack(
  'Clean Max Enviro Energy Solutions Q1 FY27 revenue ₹832 crore. Q1 FY27 EBITDA ₹494 crore.'
)
const implied = computeImpliedEbitdaMargin(marginPack)
assert(implied != null, 'arith: implied margin computed')
assert(
  implied != null && Math.abs(implied.marginPct - 59.375) < 0.5,
  'arith: implied margin ~59.4% from 494/832'
)
const badMargin = enforceFinanceClaimContract({
  text: 'EBITDA margin is roughly ~40% this quarter.',
  message: ask,
  pack: marginPack,
})
assert(
  badMargin.violations.some((v) => v.code === 'margin_arithmetic_mismatch') ||
    /59\.|pack-implied/i.test(badMargin.text),
  'arith: wrong ~40% rewritten or flagged'
)

// User mark
assert(extractUserStatedMark(ask)?.includes('1,350'), 'mark: At ₹1,350')
assert(
  extractUserStatedMark('at 1350 is cleanmax stretched') != null ||
    extractUserStatedMark('At 1,350 is cleanmax stretched') != null,
  'mark: bare/optional currency tolerated if supported'
)

// Honest thin
const honest = applyFinanceOutputGate({
  text: 'NSE:CLEANMAX is listed. At ₹1,350, EV/EBITDA is refused — market_cap and net_debt not_retrieved. Peers not_retrieved.',
  message: ask,
  pack,
})
assert(honest.ok, 'honest: thin refuse passes')

// FACT
assert(/LISTING FACT/i.test(buildFinanceListingFactBlockForMessage(ask)), 'FACT: injected for cleanmax')

console.log('\nFix-6 ship gate: complete')
