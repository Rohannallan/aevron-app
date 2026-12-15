/**
 * Fix-2 — deterministic FINANCE HEADER + buffered valuation/verdict turns.
 * The header is server-authored (listing, ticker, mark, quote status, EV
 * refuse, gaps) — the model cannot author these fields — and valuation/verdict
 * Explorer turns are buffered so pre-rewrite prose never reaches the user.
 *
 * Run: node --import tsx scripts/finance-fix-2-audit.ts
 */

import {
  buildFinanceDeterministicHeader,
  shouldBufferFinanceTurn,
  resolveFinanceEntityClosest,
  formatFinanceEntityClarifyPrompt,
  buildFinanceLivePackStub,
  extractFinanceLiveFields,
  applyListingRegistryToFields,
  applyUserStatedPriceToFields,
  listingMetaForAlias,
  type FinanceLivePack,
} from '../lib/agents/finance-domain'

const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'

function assert(cond: boolean, name: string): void {
  if (!cond) throw new Error(`FAIL: ${name}`)
  console.log(`PASS: ${name}`)
}

function packFromEvidence(message: string, evidence: string): FinanceLivePack {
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

function headerLine(header: string, label: string): string {
  return header.split('\n').find((l) => l.startsWith(`${label}:`)) ?? ''
}

console.log('=== FIX-2 DETERMINISTIC HEADER + BUFFERING AUDIT ===\n')

// ── Thin pack: LISTED header, user mark, EV REFUSED, quote not_retrieved ─────
const thinPack = packFromEvidence(ask, 'Clean Max Enviro Q1 EBITDA ₹494 crore revenue ₹832 crore')
const thinHeader = buildFinanceDeterministicHeader({ message: ask, pack: thinPack })

assert(/^FINANCE HEADER/.test(thinHeader), 'header: server-authored banner')
assert(/Clean Max Enviro/i.test(headerLine(thinHeader, 'Entity')), 'header: legal entity')

const thinListing = headerLine(thinHeader, 'Listing')
assert(/LISTED/.test(thinListing), 'header: Cleanmax listing is LISTED')
assert(/CLEANMAX/.test(thinListing) && /544717/.test(thinListing), 'header: NSE:CLEANMAX + BSE:544717')
assert(!/not_retrieved/i.test(thinListing), 'header: listing never not_retrieved for listed name')
assert(
  /CLEANMAX/.test(headerLine(thinHeader, 'Ticker')) && /544717/.test(headerLine(thinHeader, 'Ticker')),
  'header: ticker exchanges from registry'
)

const thinMark = headerLine(thinHeader, 'Mark')
assert(/1,350/.test(thinMark), 'header: mark carries At ₹1,350')
assert(/source=user_stated/.test(thinMark), 'header: mark source user_stated')

const thinQuote = headerLine(thinHeader, 'Independent quote')
assert(/^Independent quote: not_retrieved/.test(thinQuote), 'header: quote not_retrieved on thin pack')
assert(!/unlisted|no market/i.test(thinQuote), 'header: quote gap never framed as unlisted / no market')
assert(!/\bunlisted\b/i.test(thinHeader), 'header: no unlisted anywhere for listed Cleanmax')

assert(/^EV\/EBITDA: REFUSED/.test(headerLine(thinHeader, 'EV/EBITDA')), 'header: EV REFUSED on thin pack')
assert(/market_cap/.test(headerLine(thinHeader, 'EV/EBITDA')), 'header: refuse names missing inputs')
assert(/^Peers: not_retrieved/.test(headerLine(thinHeader, 'Peers')), 'header: peers not_retrieved')
assert(/market_cap/.test(headerLine(thinHeader, 'Gaps (not_retrieved)')), 'header: gaps list not_retrieved keys')

// ── Rich pack: quote filled, EV computed ─────────────────────────────────────
const richPack = packFromEvidence(
  ask,
  'NSE:CLEANMAX BSE:544717 Share price ₹1,312.15. Market capitalisation ₹15,550 crore. Net debt ₹2,100 crore. Q1 EBITDA ₹494 crore.'
)
const richHeader = buildFinanceDeterministicHeader({ message: ask, pack: richPack })
const richQuote = headerLine(richHeader, 'Independent quote')
assert(/^Independent quote: filled/.test(richQuote) && /1,?312/.test(richQuote), 'header: quote filled from market evidence')
assert(/^EV\/EBITDA: ~[\d.]+×/.test(headerLine(richHeader, 'EV/EBITDA')), 'header: EV computed when inputs present')

// Quote status is always filled | not_retrieved — never anything else
for (const h of [thinHeader, richHeader]) {
  assert(
    /^Independent quote: (filled|not_retrieved)/.test(headerLine(h, 'Independent quote')),
    'header: quote status ∈ {filled, not_retrieved}'
  )
}

// ── Unknown entity + no pack: unknown ≠ unlisted, header still deterministic ──
const unknownHeader = buildFinanceDeterministicHeader({ message: 'Is Acme Widgets fair at ₹100?' })
assert(/^Listing: unknown/.test(headerLine(unknownHeader, 'Listing')), 'header: unknown name → listing unknown')
assert(
  !/^Listing:.*\bunlisted\b/i.test(headerLine(unknownHeader, 'Listing').replace(/never assume private/i, '')),
  'header: unknown never asserted as unlisted'
)
assert(/^Independent quote: not_retrieved/.test(headerLine(unknownHeader, 'Independent quote')), 'header: no pack → quote not_retrieved')
assert(/^EV\/EBITDA: REFUSED/.test(headerLine(unknownHeader, 'EV/EBITDA')), 'header: no pack → EV REFUSED')
assert(/1?00/.test(headerLine(unknownHeader, 'Mark')) && /user_stated/.test(headerLine(unknownHeader, 'Mark')), 'header: user mark survives without pack')

// ── Buffering rule: valuation + verdict turns buffer; others stream ──────────
assert(shouldBufferFinanceTurn(ask) === true, 'buffer: valuation ask (At ₹1,350 / stretched) buffers')
assert(shouldBufferFinanceTurn('Should I buy Eternal here?') === true, 'buffer: verdict ask buffers')
assert(shouldBufferFinanceTurn('Is Cleanmax overvalued?') === true, 'buffer: overvalued ask buffers')
assert(shouldBufferFinanceTurn('Explain what EBITDA means to a beginner') === false, 'buffer: concept ask streams')
assert(shouldBufferFinanceTurn('how was practice today') === false, 'buffer: non-finance streams')

// ── Clarify short path: ambiguous ask → question, never invented listing ─────
const ambiguous = resolveFinanceEntityClosest('dixon or reliance results')
assert(ambiguous.needsClarification === true, 'clarify: ambiguous ask flagged')
const clarify = formatFinanceEntityClarifyPrompt(ambiguous)
assert(clarify.trim().length > 0, 'clarify: prompt non-empty')
assert(/which company/i.test(clarify), 'clarify: asks which company')
assert(/will not assume a listing/i.test(clarify), 'clarify: refuses to assume a listing')
assert(!/\bis (?:exchange-)?listed\b/i.test(clarify) && !/\bunlisted\b/i.test(clarify), 'clarify: does not invent listing status')

console.log('\nFix-2 audit: complete')
