/**
 * Phase F audit — hard finance output gate.
 * Run: npx tsx scripts/finance-phase-f-audit.ts
 */

import {
  applyFinanceOutputGate,
  buildFinanceLivePackStub,
  extractFinanceLiveFields,
  applyListingRegistryToFields,
  applyUserStatedPriceToFields,
  listingMetaForAlias,
  type FinanceLivePack,
} from '../lib/agents/finance-domain'

const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'

/** Exact failure class from the Cleanmax incident (generalized). */
const BAD_CLEANMAX_PROSE = `Cleanmax Enviro is unlisted — there is no live market quote on NSE/BSE.
At your mark, peers like Greenko and Adani Green trade at 6–8x EV/EBITDA, so this looks stretched on a forward basis.
My read is hold, but conditionally — do not add until OCF improves.
Do you have a current market price? The company did not disclose net debt.`

const GOOD_CLEANMAX_PROSE = `Clean Max Enviro (NSE: CLEANMAX) is exchange-listed.
At your ₹1,350 mark, EV/EBITDA cannot be stated — market_cap and net_debt are not_retrieved after search.
Peers are not_retrieved, so no peer multiple comparison.
Gaps are retrieval gaps, not proof of non-disclosure.`

function thinPack(message: string): FinanceLivePack {
  const stub = buildFinanceLivePackStub({
    mode: 'company',
    entity: 'Clean Max Enviro Energy Solutions',
    rawEvidence: 'Clean Max Enviro Q1 EBITDA ₹494 crore revenue ₹832 crore India enviro',
  })
  let { fields } = extractFinanceLiveFields(
    `${message}\n\nClean Max Enviro Q1 EBITDA ₹494 crore revenue ₹832 crore`,
    'company',
    {
      valuationAsk: true,
      entityHint: 'Clean Max Enviro Energy Solutions',
    }
  )
  fields = applyListingRegistryToFields(fields, listingMetaForAlias('cleanmax'))
  fields = applyUserStatedPriceToFields(fields, message)
  return {
    ...stub,
    fields,
    gaps: fields.filter((f) => f.status === 'not_retrieved').map((f) => f.key),
  }
}

console.log('=== PHASE F AUDIT ===\n')

const pack = thinPack(ask)
const bad = applyFinanceOutputGate({ text: BAD_CLEANMAX_PROSE, message: ask, pack })
const good = applyFinanceOutputGate({ text: GOOD_CLEANMAX_PROSE, message: ask, pack })

const badCodes = new Set(bad.violations.map((v) => v.code))
const checks: Array<[string, boolean]> = [
  ['bad prose fails gate', !bad.ok],
  ['false_unlisted', badCodes.has('false_unlisted')],
  ['invented_ev_multiple', badCodes.has('invented_ev_multiple')],
  ['invented_peer_multiple', badCodes.has('invented_peer_multiple')],
  ['ask_user_price', badCodes.has('ask_user_price')],
  ['decision_on_analysis', badCodes.has('decision_on_analysis')],
  ['false_undisclosed', badCodes.has('false_undisclosed')],
  [
    'CORRECTION footer on fail (logs only)',
    Boolean(bad.correctionFooter && /CORRECTION \(finance output gate/i.test(bad.correctionFooter)),
  ],
  [
    'gatedText has no CORRECTION (R3)',
    !/CORRECTION \(finance output gate/i.test(bad.gatedText),
  ],
  ['good prose passes', good.ok],
  ['good has no CORRECTION', !/CORRECTION \(finance output gate/i.test(good.gatedText)],
]

console.log('BAD codes:', [...badCodes].join(', ') || '(none)')
for (const [name, ok] of checks) {
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}`)
}

const failed = checks.filter(([, ok]) => !ok)
if (failed.length) {
  console.error('\nPhase F audit FAILED:', failed.map(([n]) => n).join(', '))
  console.error('violations:', JSON.stringify(bad.violations, null, 2))
  process.exit(1)
}
console.log('\nPhase F audit: complete')
