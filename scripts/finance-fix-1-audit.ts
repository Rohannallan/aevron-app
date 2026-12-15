/**
 * Fix-1 — claim↔pack contract rewriter (body rewrite, not footer-only).
 * Fails the exact bad Cleanmax prose including production soft-unlisted
 * euphemisms, and proves the rewritten body is the user-facing authority.
 *
 * Run: node --import tsx scripts/finance-fix-1-audit.ts
 */

import {
  enforceFinanceClaimContract,
  applyFinanceOutputGate,
  rewriteFinanceNarrative,
  buildFinanceLivePackStub,
  extractFinanceLiveFields,
  applyListingRegistryToFields,
  applyUserStatedPriceToFields,
  listingMetaForAlias,
  type FinanceLivePack,
} from '../lib/agents/finance-domain'

const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'

/** Production soft-euphemism prose that slipped past the footer-only gate. */
const SOFT_EUPHEMISM_PROSE = `Cleanmax Enviro does not have a retrievable live secondary market quote this turn.
Listing status: not_retrieved.
Your ₹1,350 mark is the only working price anchor, so all math below hangs off it.`

/** Classic Cleanmax incident prose (hard claims). */
const CLASSIC_BAD_PROSE = `Cleanmax Enviro is unlisted — there is no live market quote on NSE/BSE.
At your mark, peers like Greenko and Adani Green trade at 6–8x EV/EBITDA, so this looks stretched on a forward basis.
My read is hold, but conditionally — do not add until OCF improves.
Do you have a current market price? The company did not disclose OCF or net debt.`

/** Honest thin-pack prose — must pass with minimal/no rewrite. */
const HONEST_PROSE = `Clean Max Enviro (NSE: CLEANMAX) is exchange-listed.
At your ₹1,350 mark, EV/EBITDA cannot be stated — market_cap and net_debt are not_retrieved after search.
Peers are not_retrieved, so no peer multiple comparison.
Gaps are retrieval gaps, not proof of non-disclosure.`

function assert(cond: boolean, name: string): void {
  if (!cond) throw new Error(`FAIL: ${name}`)
  console.log(`PASS: ${name}`)
}

function thinPack(message: string): FinanceLivePack {
  const stub = buildFinanceLivePackStub({
    mode: 'company',
    entity: 'Clean Max Enviro Energy Solutions',
    rawEvidence: 'Clean Max Enviro Q1 EBITDA ₹494 crore revenue ₹832 crore',
  })
  let { fields } = extractFinanceLiveFields(
    `${message}\n\nClean Max Enviro Q1 EBITDA ₹494 crore revenue ₹832 crore`,
    'company',
    { valuationAsk: true, entityHint: 'Clean Max Enviro Energy Solutions' }
  )
  fields = applyListingRegistryToFields(fields, listingMetaForAlias('cleanmax'))
  fields = applyUserStatedPriceToFields(fields, message)
  return {
    ...stub,
    fields,
    gaps: fields.filter((f) => f.status === 'not_retrieved').map((f) => f.key),
  }
}

/** True when text still asserts unlisted-as-fact (ignores "not unlisted" corrections). */
function claimsUnlistedAsFact(text: string): boolean {
  const scrubbed = text.replace(/\bnot\s+unlisted\b/gi, '')
  return /\bunlisted\b/i.test(scrubbed)
}

console.log('=== FIX-1 CLAIM CONTRACT AUDIT ===\n')

const pack = thinPack(ask)

// ── Soft euphemisms: must be caught and rewritten in-body ─────────────────────
const soft = enforceFinanceClaimContract({ text: SOFT_EUPHEMISM_PROSE, message: ask, pack })
assert(soft.violations.some((v) => v.code === 'false_unlisted'), 'soft: false_unlisted caught')
assert(soft.rewritten === true, 'soft: body rewritten')
assert(
  !/retrievable\s+live\s+secondary\s+market\s+quote/i.test(soft.text),
  'soft: "retrievable live secondary market quote" removed'
)
assert(
  !/\blisting[\s_-]?status\b[^.\n]{0,15}\bnot[_\s-]?retrieved\b/i.test(soft.text),
  'soft: "Listing status: not_retrieved" removed'
)
assert(
  !/\bonly\s+working\s+(?:price\s+)?anchor\b/i.test(soft.text),
  'soft: "only working price anchor" removed'
)
assert(
  /LISTING FACT/i.test(soft.text) && /CLEANMAX/i.test(soft.text) && /exchange-listed/i.test(soft.text),
  'soft: rewritten body states LISTING FACT / CLEANMAX / exchange-listed'
)
assert(
  /last_price=not_retrieved this turn — not unlisted/i.test(soft.text),
  'soft: independent quote gap labeled last_price=not_retrieved, not unlisted'
)
assert(/1,350/.test(soft.text), 'soft: user mark kept in rewritten body')
assert(!claimsUnlistedAsFact(soft.text), 'soft: no unlisted-as-fact remains')

// Idempotent: enforcing the rewritten body again changes nothing
const softAgain = enforceFinanceClaimContract({ text: soft.text, message: ask, pack })
assert(softAgain.violations.length === 0 && softAgain.rewritten === false, 'soft: rewrite is idempotent')

// ── Classic incident prose: all violation classes + full body rewrite ─────────
const classic = enforceFinanceClaimContract({ text: CLASSIC_BAD_PROSE, message: ask, pack })
const classicCodes = new Set(classic.violations.map((v) => v.code))
assert(classicCodes.has('false_unlisted'), 'classic: false_unlisted')
assert(classicCodes.has('invented_ev_multiple'), 'classic: invented_ev_multiple')
assert(classicCodes.has('invented_peer_multiple'), 'classic: invented_peer_multiple')
assert(classicCodes.has('ask_user_price'), 'classic: ask_user_price')
assert(classicCodes.has('decision_on_analysis'), 'classic: decision_on_analysis')
assert(classicCodes.has('false_undisclosed'), 'classic: false_undisclosed')
assert(classic.rewritten === true, 'classic: body rewritten')
assert(!claimsUnlistedAsFact(classic.text), 'classic: unlisted claim gone from body')
assert(!/no\s+live\s+market\s+quote/i.test(classic.text), 'classic: "no live market quote" gone')
assert(!/6\s*[-–]\s*8\s*[x×]/i.test(classic.text), 'classic: invented 6–8x band gone')
assert(!/Greenko/i.test(classic.text), 'classic: invented peer cite gone')
assert(!/do\s+you\s+have\s+a\s+current\s+market\s+price/i.test(classic.text), 'classic: price re-ask gone')
assert(!/did\s+not\s+disclose/i.test(classic.text), 'classic: "did not disclose" gone')
assert(/not_retrieved after search/i.test(classic.text), 'classic: gaps say not_retrieved after search')
assert(
  /hold|add|sell/i.test(CLASSIC_BAD_PROSE) &&
    /analysis only|no capital-allocation decision will be issued/i.test(classic.text),
  'classic: decision essay → analysis-only scope'
)
assert(
  /LISTING FACT/i.test(classic.text) && /exchange-listed/i.test(classic.text),
  'classic: rewritten body carries LISTING FACT'
)

// ── Gate integration: gatedText = rewritten body only (R3 footer death) ───────
const gated = applyFinanceOutputGate({ text: CLASSIC_BAD_PROSE, message: ask, pack })
assert(!gated.ok, 'gate: classic prose fails')
assert(gated.rewritten === true, 'gate: rewritten flag set')
assert(gated.rewrittenText === classic.text, 'gate: rewrittenText is contract body')
assert(gated.gatedText === gated.rewrittenText, 'gate: gatedText === rewrittenText (no footer)')
assert(!claimsUnlistedAsFact(gated.rewrittenText), 'gate: user-facing body has no unlisted claim')
assert(
  !/CORRECTION \(finance output gate/i.test(gated.gatedText),
  'gate: gatedText has no CORRECTION (R3)'
)
assert(
  gated.correctionFooter != null &&
    /CORRECTION \(finance output gate/i.test(gated.correctionFooter),
  'gate: correctionFooter still built for logs'
)

// ── Narrative helper (agent persist path) ─────────────────────────────────────
const narrative = rewriteFinanceNarrative(SOFT_EUPHEMISM_PROSE, {
  message: ask,
  pack,
  correctionFooter: gated.correctionFooter,
})
assert(!/retrievable\s+live/i.test(narrative), 'narrative: euphemism rewritten in field body')
assert(/LISTING FACT/i.test(narrative), 'narrative: LISTING FACT in field body')
assert(!/CORRECTION \(finance output gate/i.test(narrative), 'narrative: never appends footer')

// ── Honest thin-pack prose: passes, minimal/no rewrite ────────────────────────
const honest = applyFinanceOutputGate({ text: HONEST_PROSE, message: ask, pack })
assert(honest.ok, 'honest: passes gate')
assert(honest.violations.length === 0, 'honest: zero violations')
assert(honest.gatedText.trim() === HONEST_PROSE.trim(), 'honest: body untouched')
assert(!/CORRECTION \(finance output gate/i.test(honest.gatedText), 'honest: no CORRECTION footer')

console.log('\nFix-1 audit: complete')
