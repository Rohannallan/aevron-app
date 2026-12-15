/**
 * Horizon asks must get a direct answer first — not an essay that reframes the question.
 * Run: node --import tsx scripts/finance-horizon-answer-audit.ts
 */

import {
  isHorizonAsk,
  isDecisionAsk,
  detectFinanceMode,
  enforceFinanceClaimContract,
  extractFinanceLiveFields,
  applyListingRegistryToFields,
  listingMetaForAlias,
  buildFinanceLivePackStub,
  buildExplorerFinancePhraseBlock,
} from '../lib/agents/finance-domain'

function assert(cond: boolean, name: string): void {
  if (!cond) throw new Error(`FAIL: ${name}`)
  console.log(`PASS: ${name}`)
}

const ask = 'With the Q1 FY 27 results, how long should I hold this stock?'

console.log('=== HORIZON ANSWER-FIRST AUDIT ===\n')

assert(isHorizonAsk(ask), 'detects horizon ask')
assert(isDecisionAsk(ask), 'horizon is a decision ask')
assert(detectFinanceMode(ask).mode === 'verdict', 'mode = verdict')

const phrase = buildExplorerFinancePhraseBlock(detectFinanceMode(ask), ask)
assert(/HORIZON ASK/i.test(phrase), 'explorer phrase injects HORIZON ASK contract')
assert(/Sentence 1 must be a direct/i.test(phrase), 'requires sentence-1 direct answer')

let { fields } = extractFinanceLiveFields(
  `${ask}\nQ1 FY27 revenue ₹832 crore adjusted EBITDA ₹494 crore PAT ₹55 crore`,
  'verdict',
  { valuationAsk: true, entityHint: 'Clean Max Enviro Energy Solutions' }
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

const essay = `The question you're actually asking — "how long" — is a different question from "should I hold."
You've been sitting with the Eternal/Blinkit arc for a while.
When the full BSE 544717 quarterly filing is available, find two numbers.
What do you already know about the project-level IRR or the expected NCD coupon?`

const gated = enforceFinanceClaimContract({ text: essay, message: ask, pack })
assert(
  gated.violations.some((v) => v.code === 'evaded_direct_answer'),
  'evaded_direct_answer flagged'
)
assert(/^Direct answer:/i.test(gated.text.trim()), 'opens with Direct answer')
assert(/\d+\s*[–-]\s*\d+\s+year|provisional multi-quarter/i.test(gated.text), 'gives a time band')
assert(!/What do you already know/i.test(gated.text), 'fishing closer stripped')
assert(!/find two numbers/i.test(gated.text), 'BSE homework stripped')

const good = enforceFinanceClaimContract({
  text: `Without OCF and the NCD coupon, any specific number I give you is a guess dressed up as analysis — and that doesn't serve you.

What I can say cleanly: if the thesis holds — OCF conversion reasonable, debt cost below project IRR — this is a 3–5 year infrastructure compounder, not a quarterly trade. If the cash flow statement shows equity returns structurally subordinated to debt service, the holding period collapses regardless of EBITDA growth.

Two numbers from the next filing close this. Until then, 3–5 years is the frame, contingent on those falsifiers.`,
  message: ask,
  pack,
})
assert(
  !good.violations.some((v) => v.code === 'evaded_direct_answer'),
  'clean contingent 3–5 year answer passes (no forced Direct answer prepend)'
)
assert(!/^Direct answer:/i.test(good.text.trim()), 'does not double-prepend Direct answer')

console.log('\nHorizon answer audit: complete')
