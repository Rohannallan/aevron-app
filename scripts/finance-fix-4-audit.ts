/**
 * Fix-4 — typed search-miss state + adaptive quote-only retry + pack listing
 * invariant. A search timeout / thin quote path emits an explicit typed note
 * (listing still listed; quote not_retrieved — never "no market"); registry-
 * listed entities with no quote cue after planned passes get 1–2 quote-only
 * queries (Trendlyne / Moneycontrol / NSE ticker pages); and after resolve the
 * pack can never carry listing_status=not_retrieved for a registry-listed name.
 *
 * Run: node --import tsx scripts/finance-fix-4-audit.ts
 */

import {
  formatFinanceSearchMissNote,
  buildFinanceQuoteOnlyPasses,
  assertFinancePackListingInvariant,
  attachFinanceSearchMissNote,
  resolveFinanceEntity,
  financeEvidenceHasQuoteCue,
  applyListingRegistryToFields,
  applyUserStatedPriceToFields,
  extractFinanceLiveFields,
  buildFinanceLivePackStub,
  buildFinanceDeterministicHeader,
  listingMetaForAlias,
  messageNeedsValuationSearch,
  type FinanceLivePack,
} from '../lib/agents/finance-domain'

const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'

function assert(cond: boolean, name: string): void {
  if (!cond) throw new Error(`FAIL: ${name}`)
  console.log(`PASS: ${name}`)
}

function emptyEvidencePack(message: string): FinanceLivePack {
  const stub = buildFinanceLivePackStub({
    mode: 'company',
    entity: 'Clean Max Enviro Energy Solutions',
    rawEvidence: '',
  })
  const { fields } = extractFinanceLiveFields(message, 'company', {
    valuationAsk: true,
    entityHint: 'Clean Max Enviro Energy Solutions',
  })
  return {
    ...stub,
    fields,
    gaps: fields.filter((f) => f.status === 'not_retrieved').map((f) => f.key),
  }
}

async function main(): Promise<void> {
  console.log('=== FIX-4 SEARCH MISS / QUOTE RETRY / PACK INVARIANT AUDIT ===\n')

  // ── 1. Typed SEARCH MISS note ────────────────────────────────────────────
  const cleanmaxEntity = resolveFinanceEntity(ask)
  const missNote = formatFinanceSearchMissNote(cleanmaxEntity)
  assert(/SEARCH MISS \(typed\)/.test(missNote), 'miss note: typed banner')
  assert(/\blisted\b/i.test(missNote), 'miss note: says listing remains listed')
  assert(/CLEANMAX/i.test(missNote), 'miss note: carries CLEANMAX ticker')
  assert(/NSE:CLEANMAX/i.test(missNote), 'miss note: NSE:CLEANMAX exchange form')
  assert(/not_retrieved/.test(missNote), 'miss note: quote labeled not_retrieved')
  assert(/not unlisted/i.test(missNote), 'miss note: explicitly not unlisted')
  assert(/no market/i.test(missNote), 'miss note: forbids the "no market" reframe')

  const unknownNote = formatFinanceSearchMissNote(
    resolveFinanceEntity('Is Acme Widgets fair at ₹100?')
  )
  assert(
    /unknown/i.test(unknownNote) && /unlisted/i.test(unknownNote),
    'miss note: unknown listing says unknown ≠ unlisted'
  )
  assert(
    !/remains listed/i.test(unknownNote),
    'miss note: unknown listing never claims listed'
  )

  // The note itself must never count as a retrieved quote (it carries NSE:…)
  assert(
    financeEvidenceHasQuoteCue(missNote) === false,
    'miss note: never satisfies the quote cue (retrieval-gap marker only)'
  )
  assert(
    financeEvidenceHasQuoteCue(
      `${missNote}\n\nNSE:CLEANMAX share price ₹1,312 market cap ₹15,550 crore`
    ) === true,
    'miss note: real quote evidence alongside the note still counts'
  )

  // ── 2. Adaptive quote-only passes ────────────────────────────────────────
  assert(messageNeedsValuationSearch(ask) === true, 'retry: ask is a valuation ask')
  const quotePasses = buildFinanceQuoteOnlyPasses(ask)
  assert(
    quotePasses.length >= 1 && quotePasses.length <= 2,
    'retry: 1–2 quote-only passes for listed entity'
  )
  assert(
    quotePasses.some((q) => /CLEANMAX/i.test(q)),
    'retry: passes target CLEANMAX ticker'
  )
  assert(
    quotePasses.every((q) => /Trendlyne|Moneycontrol|NSE/i.test(q)),
    'retry: passes target Trendlyne / Moneycontrol / NSE pages only'
  )
  assert(
    quotePasses.some((q) => /share price/i.test(q)),
    'retry: passes ask for share price'
  )
  assert(
    buildFinanceQuoteOnlyPasses('Is Acme Widgets fair at ₹100?').length === 0,
    'retry: unknown listing gets no quote-only passes (nothing to lock onto)'
  )
  assert(
    buildFinanceQuoteOnlyPasses('NVDA valuation').some((q) => /NVDA/i.test(q)),
    'retry: US-listed NVDA gets ticker-targeted pass'
  )

  // ── 3. Pack invariant: empty evidence + cleanmax ask → listing filled ────
  const emptyFields = extractFinanceLiveFields('', 'company', { valuationAsk: true }).fields
  assert(
    emptyFields.some((f) => f.key === 'listing_status' && f.status === 'not_retrieved'),
    'invariant: raw empty extract starts listing_status=not_retrieved'
  )
  const regFilled = applyListingRegistryToFields(emptyFields, listingMetaForAlias('cleanmax'))
  assert(
    regFilled.some(
      (f) =>
        f.key === 'listing_status' &&
        f.status === 'filled' &&
        /listed/i.test(String(f.value)) &&
        /CLEANMAX/i.test(String(f.value))
    ),
    'invariant: applyListingRegistry fills listed (CLEANMAX) from empty evidence'
  )

  const brokenPack = emptyEvidencePack(ask)
  assert(
    brokenPack.fields.some((f) => f.key === 'listing_status' && f.status === 'not_retrieved'),
    'invariant: fixture pack has listing_status not_retrieved pre-repair'
  )
  const repaired = assertFinancePackListingInvariant(brokenPack, ask)
  const repairedListing = repaired.fields.find((f) => f.key === 'listing_status')
  assert(
    repairedListing?.status === 'filled' &&
      /listed/i.test(String(repairedListing.value)) &&
      /CLEANMAX/i.test(String(repairedListing.value)),
    'invariant: helper repairs not_retrieved listing → listed (CLEANMAX)'
  )
  assert(
    repaired.fields.some((f) => f.key === 'ticker' && f.status === 'filled'),
    'invariant: repair also fills ticker from registry'
  )
  assert(
    !repaired.gaps.includes('listing_status'),
    'invariant: listing_status out of gaps after repair'
  )
  assert(
    assertFinancePackListingInvariant(repaired, ask) === repaired,
    'invariant: healthy pack passes through untouched (idempotent)'
  )
  assert(
    assertFinancePackListingInvariant(
      emptyEvidencePack('Is Acme Widgets fair at ₹100?'),
      'Is Acme Widgets fair at ₹100?'
    ).fields.every((f) => f.key !== 'listing_status' || f.status !== 'filled'),
    'invariant: unknown listing never force-filled (no invented listing)'
  )

  // ── 4. Typed note lands on the pack via the resolve-side helper ──────────
  let notedPack = attachFinanceSearchMissNote(
    assertFinancePackListingInvariant(applyMark(emptyEvidencePack(ask), ask), ask),
    ask
  )
  assert(
    notedPack.source_notes.some(
      (n) =>
        /SEARCH MISS \(typed\)/.test(n) && /listed/i.test(n) && /not_retrieved/.test(n)
    ),
    'pack note: thin quote path attaches typed SEARCH MISS source note'
  )
  notedPack = attachFinanceSearchMissNote(notedPack, ask)
  assert(
    notedPack.source_notes.filter((n) => /SEARCH MISS/.test(n)).length === 1,
    'pack note: attach is idempotent (single note)'
  )
  const header = buildFinanceDeterministicHeader({ message: ask, pack: notedPack })
  assert(
    /Listing: LISTED/.test(header) && /Independent quote: not_retrieved/.test(header),
    'pack note: header still LISTED + quote not_retrieved after Fix-4 helpers'
  )
  assert(!/\bunlisted\b/i.test(header), 'pack note: header never unlisted for Cleanmax')

  const marketPack: FinanceLivePack = {
    ...notedPack,
    source_notes: [],
    raw_evidence: 'NSE:CLEANMAX share price ₹1,312 market cap ₹15,550 crore',
    fields: notedPack.fields.map((f) =>
      f.key === 'last_price'
        ? { ...f, status: 'filled' as const, value: '₹1,312.15', source: 'market' }
        : f
    ),
  }
  assert(
    attachFinanceSearchMissNote(marketPack, ask).source_notes.length === 0,
    'pack note: market-filled quote gets no miss note'
  )

  console.log('\nFix-4 audit: complete')
}

function applyMark(pack: FinanceLivePack, message: string): FinanceLivePack {
  return { ...pack, fields: applyUserStatedPriceToFields(pack.fields, message) }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
