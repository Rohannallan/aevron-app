/**
 * Phase E audit — prompt contract aligned to A–D.
 * Run: npx tsx scripts/finance-phase-e-audit.ts
 */

import {
  detectFinanceMode,
  buildExplorerFinancePhraseBlock,
  buildFinanceConceptBlock,
  buildFinancePrivateCompanyGateBlock,
  buildFinanceTier3SearchHardeningAppendix,
  buildFinanceModeOutputShapeBlock,
} from '../lib/agents/finance-domain'
import { runFinanceCapability } from '../lib/agents/capabilities/finance'

const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'
const detection = detectFinanceMode(ask)
const phrase = buildExplorerFinancePhraseBlock(detection, ask)

console.log('=== PHASE E AUDIT ===\n')
console.log('mode:', detection.mode)

const checks: Array<[string, boolean]> = [
  ['LISTING FACT obedience', /LISTING FACT/i.test(phrase)],
  ['VALUATION COMPUTE obedience', /VALUATION COMPUTE/i.test(phrase)],
  ['no hold/add on analysis', /No hold|no hold|Analysis asks/i.test(phrase)],
  ['forbid invented peer ×', /Greenko|peer multiples|REFUSED/i.test(phrase)],
  ['listing_status in checklist', /listing_status/.test(phrase)],
  ['valuation concept hard refuse', /VALUATION COMPUTE|REFUSED|Greenko/i.test(buildFinanceConceptBlock('company'))],
  ['peers forbid invent', /Forbidden: invent peer/i.test(buildFinanceConceptBlock('company'))],
  ['private gate VALUATION COMPUTE', /VALUATION COMPUTE/i.test(buildFinancePrivateCompanyGateBlock())],
  ['Tier3 NSE first', /NSE\/BSE|share price \/ market cap FIRST/i.test(buildFinanceTier3SearchHardeningAppendix())],
  ['company shape no trade essay', /no hold\/add\/sell|VALUATION COMPUTE/i.test(buildFinanceModeOutputShapeBlock('company'))],
]

const cap = runFinanceCapability({
  captureContent: ask,
  pipelineAgent: 'analyst',
  specialistRole: 'finance_investing',
  domainLabel: 'Finance',
})
checks.push([
  'capability LISTING/VALUATION gates',
  /LISTING \/ VALUATION/i.test(cap.promptBlock),
])

for (const [name, ok] of checks) {
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}`)
}

console.log('\n--- Explorer phrase (excerpt) ---')
console.log(phrase.split('\n').slice(0, 22).join('\n'))

const failed = checks.filter(([, ok]) => !ok)
if (failed.length) {
  console.error('\nPhase E audit FAILED:', failed.map(([n]) => n).join(', '))
  process.exit(1)
}
console.log('\nPhase E audit: complete')
