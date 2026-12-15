/**
 * Fix-0 — ChatGPT-class closest-match entity resolve.
 * "cleanmax" / "Clean Max" / "CLEANMAX" / typos / partial brands lock the
 * closest listed match; ambiguous or unknown never invents a listing.
 *
 * Run: node --import tsx scripts/finance-fix-0-audit.ts
 */

import {
  resolveFinanceEntity,
  resolveFinanceEntityClosest,
  formatFinanceEntityClarifyPrompt,
  buildFinanceListingFactBlockForMessage,
  buildFinanceSearchQueryPasses,
  financeEvidenceIsWrongEntity,
  filterWrongEntitySearchResults,
} from '../lib/agents/finance-domain'

function assert(cond: boolean, name: string): void {
  if (!cond) throw new Error(`FAIL: ${name}`)
  console.log(`PASS: ${name}`)
}

console.log('=== FIX-0 CLOSEST-MATCH ENTITY RESOLVE ===\n')

// ── Cleanmax variants: all lock listed CLEANMAX / BSE 544717 ─────────────────
const cleanmaxVariants = [
  'cleanmax',
  'Clean Max',
  'CLEANMAX',
  'clean max enviro',
  'cleenmax results', // typo
]
for (const ask of cleanmaxVariants) {
  const closest = resolveFinanceEntityClosest(ask)
  assert(closest.confidence === 'high', `closest("${ask}") high confidence`)
  assert(closest.aliasKey === 'cleanmax', `closest("${ask}") → cleanmax`)
  assert(
    closest.listing.status === 'listed' &&
      closest.listing.nse === 'CLEANMAX' &&
      closest.listing.bse === '544717',
    `closest("${ask}") → listed NSE:CLEANMAX BSE:544717`
  )
  assert(closest.needsClarification === false, `closest("${ask}") no clarify needed`)

  const ent = resolveFinanceEntity(ask)
  assert(
    ent.aliasKey === 'cleanmax' && ent.listing.bse === '544717',
    `resolveFinanceEntity("${ask}") locks cleanmax`
  )
  assert(
    /Clean Max Enviro/i.test(ent.legal),
    `resolveFinanceEntity("${ask}") legal name`
  )

  const fact = buildFinanceListingFactBlockForMessage(ask)
  assert(
    /exchange-listed/i.test(fact) && /CLEANMAX/i.test(fact),
    `LISTING FACT("${ask}") says exchange-listed CLEANMAX`
  )
}

// Locked entity drives search queries (typo ask still searches legal name + ticker)
const typoPasses = buildFinanceSearchQueryPasses('cleenmax valuation at ₹1,350', 'company')
assert(
  typoPasses.some((q) => /Clean Max Enviro/i.test(q)),
  'Queries: typo ask searches legal name'
)
assert(
  typoPasses.some((q) => /CLEANMAX/i.test(q)),
  'Queries: typo ask searches ticker CLEANMAX'
)

// ── NVDA → nvidia ─────────────────────────────────────────────────────────────
const nvda = resolveFinanceEntityClosest('NVDA')
assert(
  nvda.confidence === 'high' && nvda.aliasKey === 'nvidia',
  'closest("NVDA") → nvidia (ticker match)'
)
assert(nvda.listing.nasdaq === 'NVDA', 'closest("NVDA") → NASDAQ:NVDA')
assert(
  resolveFinanceEntity('NVDA').aliasKey === 'nvidia',
  'resolveFinanceEntity("NVDA") → nvidia'
)

// ── zomato → eternal / ETERNAL ────────────────────────────────────────────────
const zom = resolveFinanceEntityClosest('zomato')
assert(zom.confidence === 'high', 'closest("zomato") high confidence')
assert(zom.listing.ticker === 'ETERNAL', 'closest("zomato") → ticker ETERNAL')
assert(/eternal/i.test(zom.legal ?? ''), 'closest("zomato") → Eternal legal name')
assert(
  zom.needsClarification === false,
  'closest("zomato") not ambiguous (same underlying entity)'
)
assert(
  resolveFinanceEntity('zomato').listing.ticker === 'ETERNAL',
  'resolveFinanceEntity("zomato") → NSE:ETERNAL'
)

// ── Ambiguous: 2+ close registry matches → clarify, no silent lock ───────────
const ambiguous = resolveFinanceEntityClosest('dixon or reliance results')
assert(ambiguous.needsClarification === true, 'ambiguous: needsClarification')
assert(ambiguous.aliasKey === null, 'ambiguous: no silent lock')
assert(ambiguous.listing.status === 'unknown', 'ambiguous: listing stays unknown')
assert(ambiguous.candidates.length >= 2, 'ambiguous: 2+ candidates surfaced')
const clarify = formatFinanceEntityClarifyPrompt(ambiguous)
assert(
  /Dixon Technologies/i.test(clarify) && /Reliance Industries/i.test(clarify),
  'clarify prompt lists both candidates'
)
assert(
  /which company/i.test(clarify) && /will not assume a listing/i.test(clarify),
  'clarify prompt asks, does not assert listing'
)

// ── Unknown brand: never invents listed status ────────────────────────────────
const unknown = resolveFinanceEntityClosest('flurbotron industries quarterly update')
assert(unknown.confidence === 'low', 'unknown brand: low confidence')
assert(unknown.aliasKey === null, 'unknown brand: no lock')
assert(unknown.listing.status === 'unknown', 'unknown brand: listing unknown')
const unknownFact = buildFinanceListingFactBlockForMessage(
  'flurbotron industries quarterly update'
)
assert(
  /status unknown/i.test(unknownFact) && !/is exchange-listed/i.test(unknownFact),
  'unknown brand: LISTING FACT stays unknown (no invented listing)'
)
assert(
  resolveFinanceEntityClosest('Is Acme Widgets fair at ₹100?').aliasKey === null,
  'Acme Widgets: no lock'
)

// ── Wrong-entity collisions still rejected (CLNE ≠ Cleanmax) ──────────────────
assert(
  resolveFinanceEntityClosest('CLNE quarterly numbers').aliasKey !== 'cleanmax',
  'CLNE ask does not fuzzy-lock cleanmax'
)
assert(
  financeEvidenceIsWrongEntity(
    'cleanmax valuation',
    'Clean Energy Fuels NASDAQ: CLNE Q1 revenue $117.6M adjusted EBITDA'
  ) === true,
  'CLNE evidence flagged wrong entity for cleanmax ask'
)
assert(
  financeEvidenceIsWrongEntity(
    'cleenmax valuation', // typo ask still keeps the WRONG_ENTITY filter
    'Clean Energy Fuels NASDAQ: CLNE Q1 revenue $117.6M adjusted EBITDA'
  ) === true,
  'CLNE evidence flagged wrong entity for typo cleanmax ask'
)
assert(
  filterWrongEntitySearchResults('cleanmax Q1', [
    {
      title: 'Clean Energy Fuels Q1',
      url: 'https://example.com/clne',
      excerpt: 'CLNE revenue $117M',
    },
    {
      title: 'Clean Max Enviro posts Rs 55-cr profit',
      url: 'https://economictimes.indiatimes.com/clean-max',
      excerpt: 'Revenue Rs 832 crore PAT Rs 55 crore',
    },
  ]).length === 1,
  'CLNE cards filtered from cleanmax merge'
)

console.log('\nFix-0 audit: complete')
