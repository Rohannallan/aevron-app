/**
 * Hold/sell follow-ups must inherit session entity — never Entity: Should.
 * Run: node --import tsx scripts/finance-hold-sell-entity-audit.ts
 */

import {
  resolveFinanceEntity,
  financeEntityIsLocked,
  financeAskWithEntityLock,
  buildFinanceDeterministicHeader,
  messageNeedsResultsSearch,
  enforceFinanceClaimContract,
  enforceFinanceArithmeticContract,
  extractFinanceLiveFields,
  applyListingRegistryToFields,
  listingMetaForAlias,
  buildFinanceLivePackStub,
  isDecisionAsk,
  detectFinanceMode,
} from '../lib/agents/finance-domain'

function assert(cond: boolean, name: string): void {
  if (!cond) throw new Error(`FAIL: ${name}`)
  console.log(`PASS: ${name}`)
}

console.log('=== HOLD/SELL ENTITY + MATH GATE AUDIT ===\n')

const bare = resolveFinanceEntity('Should I hold or sell?')
assert(bare.legal === 'unknown', 'bare hold/sell → unknown (not Should)')
assert(!financeEntityIsLocked(bare), 'bare hold/sell not locked')

const locked = resolveFinanceEntity('Should I hold or sell?', {
  priorEntityHint: 'Clean Max Enviro Energy Solutions',
})
assert(locked.aliasKey === 'cleanmax', 'prior hint locks cleanmax')
assert(financeEntityIsLocked(locked), 'prior hint is locked')

const aug = financeAskWithEntityLock('Should I hold or sell?', {
  priorEntityHint: 'Clean Max Enviro Energy Solutions',
})
assert(aug.inherited, 'ask augmented as inherited')
assert(/Clean Max/i.test(aug.message), 'augmented message names Clean Max')
assert(isDecisionAsk('Should I hold or sell?'), 'isDecisionAsk')
assert(
  detectFinanceMode('hold or sell?').isFinanceDomainAsk === false,
  'bare hold/sell needs entity (stance alone insufficient)'
)
assert(detectFinanceMode('hold or sell Cleanmax?').mode === 'verdict', 'hold or sell + entity → verdict')

assert(
  messageNeedsResultsSearch('Should I hold or sell?', {
    priorEntityHint: 'Clean Max Enviro Energy Solutions',
  }),
  'results needed once company inherited'
)

let { fields } = extractFinanceLiveFields(
  'Q1 FY27 revenue ₹832 crore adjusted EBITDA ₹494 crore PAT ₹55 crore Clean Max',
  'verdict',
  { valuationAsk: true, entityHint: 'Clean Max Enviro Energy Solutions' }
)
assert(
  fields.some((f) => f.key === 'revenue' && f.status === 'filled'),
  'verdict mode keeps filled revenue (not dropped)'
)
assert(
  fields.some((f) => f.key === 'ebitda_or_op' && f.status === 'filled'),
  'verdict mode keeps filled EBITDA'
)
fields = applyListingRegistryToFields(fields, listingMetaForAlias('cleanmax'))
const pack = {
  ...buildFinanceLivePackStub({
    mode: 'verdict' as const,
    entity: 'Clean Max Enviro Energy Solutions',
    rawEvidence: 'Q1 FY27 revenue ₹832 crore EBITDA ₹494 crore',
  }),
  fields,
  gaps: [] as string[],
}

const header = buildFinanceDeterministicHeader({
  message: 'Should I hold or sell?',
  pack,
  priorEntityHint: pack.entity,
})
assert(/Clean Max/i.test(header), 'header Entity is Clean Max not Should')
assert(!/\bEntity: Should\b/i.test(header), 'header never Entity: Should')
assert(/Results:\s*filled|Results:\s*not_retrieved/i.test(header), 'header Results line present for verdict')

const table = `| Metric | Q1 FY27 | Q1 FY26 | YoY |
| EBITDA Margin | ~59.4% | ~70.6% | −11.2 pp |`
const arith = enforceFinanceArithmeticContract({
  text: table,
  message: 'Should I hold or sell Cleanmax?',
  pack,
})
assert(arith.rewritten, 'margin table rewritten')
assert(!/−11\.2\s*pp|70\.6%/i.test(arith.text), 'pp / prior margin stripped from table')
assert(/pack-implied/i.test(arith.text), 'table carries pack-implied')

const wc = enforceFinanceClaimContract({
  text: 'The consolidated current liabilities exceeding current assets by ₹1,276 Cr is a flag.',
  message: 'Should I hold or sell Cleanmax?',
  pack,
})
assert(
  wc.violations.some((v) => v.code === 'invented_balance_sheet_gap'),
  'WC gap invented → violation'
)
assert(!/1,?276/i.test(wc.text), 'exact ₹1,276 removed')
assert(/not_retrieved/i.test(wc.text), 'WC refusal uses not_retrieved')

console.log('\nHold/sell entity audit: complete')
