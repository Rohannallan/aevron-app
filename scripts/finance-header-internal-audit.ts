/**
 * FINANCE HEADER must stay internal — never user-facing.
 * Run: node --import tsx scripts/finance-header-internal-audit.ts
 */

import {
  buildFinanceDeterministicHeader,
  stripFinanceHeaderFromUserText,
  buildFinanceLivePackStub,
  extractFinanceLiveFields,
  applyListingRegistryToFields,
  listingMetaForAlias,
} from '../lib/agents/finance-domain'

function assert(cond: boolean, name: string): void {
  if (!cond) throw new Error(`FAIL: ${name}`)
  console.log(`PASS: ${name}`)
}

const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'
let { fields } = extractFinanceLiveFields(
  `${ask}\nQ1 FY27 revenue ₹832 crore EBITDA ₹494 crore PAT ₹55 crore`,
  'company',
  { valuationAsk: true, entityHint: 'Clean Max Enviro Energy Solutions' }
)
fields = applyListingRegistryToFields(fields, listingMetaForAlias('cleanmax'))
const pack = {
  ...buildFinanceLivePackStub({
    mode: 'company' as const,
    entity: 'Clean Max Enviro Energy Solutions',
    rawEvidence: '',
  }),
  fields,
  gaps: [] as string[],
}

const header = buildFinanceDeterministicHeader({ message: ask, pack })
assert(/^FINANCE HEADER/.test(header), 'header builds')

const narrative = 'Clean Max Enviro Energy Solutions — Q1 FY27 Results\nRevenue doubled.'
const leaked = `${header}\n\n${narrative}`
const stripped = stripFinanceHeaderFromUserText(leaked)
assert(!/FINANCE HEADER/i.test(stripped), 'strip removes FINANCE HEADER banner')
assert(!/^Entity:/m.test(stripped), 'strip removes Entity line')
assert(stripped.startsWith('Clean Max'), 'strip leaves narrative')
assert(
  stripFinanceHeaderFromUserText(narrative) === narrative,
  'strip is no-op when header absent'
)

console.log('\nHeader-internal audit: complete')
