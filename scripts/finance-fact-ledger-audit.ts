/**
 * OS-1 Stage A fact ledger + Stage B calc ledger audit.
 * Run: node --import tsx scripts/finance-fact-ledger-audit.ts
 */

import assert from 'node:assert/strict'
import {
  extractFinanceFacts,
  extractCorporateActionFacts,
  formatFinanceFactsBlock,
  projectFinanceFactsToFields,
  attachFinanceFactsToPack,
  attachFinanceCalcsToPack,
  buildFinanceCalcLedger,
  formatFinanceCalcLedgerBlock,
  buildFinanceLivePackStub,
  extractFinanceLiveFields,
  enforceFinanceIntegrityContract,
  getFinanceCalc,
} from '@/lib/agents/finance-domain'

const cleanmax = `
Clean Max Enviro Energy Solutions Q1 FY27 consolidated results.
Revenue from Operations ₹832 crore ₹402 crore
Adjusted EBITDA ₹494 crore ₹284 crore
Reported PAT (consolidated) ₹55 crore
Standalone PAT ₹350 crore
Board approved NCD issuance of ₹2,500 crore to fund the execution pipeline.
OCF approximately −₹30 crore Q1 FY27.
RE Services revenue ₹120 crore
`

const facts = extractFinanceFacts(cleanmax, { entity: 'Clean Max Enviro' })
assert(facts.length >= 4, 'extracts multiple facts')

const rev = facts.filter((f) => f.metric === 'revenue' && f.segment === 'group')
assert(rev.some((f) => f.value === 832), 'current revenue 832')
assert(rev.some((f) => f.value === 402), 'prior revenue 402')

const ebitda = facts.filter(
  (f) => f.metric === 'adjusted_ebitda' || f.metric === 'ebitda'
)
assert(ebitda.some((f) => f.value === 494), 'ebitda 494')
assert(ebitda.some((f) => f.value === 284), 'prior ebitda 284')

const pats = facts.filter((f) => f.metric === 'pat')
assert(
  pats.some((f) => f.value === 55 && f.scope === 'consolidated'),
  'consolidated PAT 55'
)
assert(
  pats.some((f) => f.value === 350 && f.scope === 'standalone'),
  'standalone PAT 350'
)

const ncd = extractCorporateActionFacts(cleanmax, 'Clean Max')
assert(ncd.length === 1, 'ncd fact')
assert.equal(ncd[0].value, 2500)
assert.equal(ncd[0].corporate_action_status, 'board_approved')
assert.notEqual(ncd[0].corporate_action_status, 'issued')

const seg = facts.filter((f) => f.segment === 'RE Services')
assert(seg.some((f) => f.value === 120), 'segment revenue')

// USD must not become crore projection
const infosysUsd = extractFinanceFacts(
  'Infosys operating profit $1,072 million Q1. Revenue $4,500 million.',
  { entity: 'Infosys' }
)
const usdOp = infosysUsd.find((f) => f.currency === 'USD')
assert(usdOp, 'USD fact kept as USD')
assert(usdOp!.currency === 'USD', 'not INR')

const stub = buildFinanceLivePackStub({
  mode: 'company',
  entity: 'Clean Max',
  rawEvidence: cleanmax,
})
const { fields } = extractFinanceLiveFields(cleanmax, 'company', {
  entityHint: 'Clean Max',
  valuationAsk: true,
})
const projected = projectFinanceFactsToFields(fields, facts)
const revF = projected.find((f) => f.key === 'revenue')
assert(revF?.status === 'filled' && /832/.test(String(revF.value)), 'project revenue')
const patF = projected.find((f) => f.key === 'pat')
assert(patF && /55/.test(String(patF.value)), 'project consol PAT')
assert(patF && /standalone/i.test(String(patF.value)), 'note standalone')

let pack = attachFinanceFactsToPack({ ...stub, fields }, facts, 'company')
assert(pack.facts && pack.facts.length >= facts.length, 'pack carries facts')
const oneOff = pack.fields.find((f) => f.key === 'one_offs')
assert(
  oneOff?.status === 'filled' &&
    /NCD/i.test(String(oneOff.value)) &&
    /board_approved/.test(String(oneOff.value)),
  'NCD board_approved in one_offs not net_debt'
)
assert(
  !pack.fields.some(
    (f) =>
      f.key === 'net_debt' && f.status === 'filled' && /2500|2,500/.test(String(f.value))
  ),
  'board_approved NCD must not fill net_debt as issued'
)

const block = formatFinanceFactsBlock(facts)
assert(/FACT LEDGER/i.test(block), 'format block')
assert(/ncd_facility|status=board_approved/i.test(block), 'NCD status in block')

// Stage B calc ledger
pack = attachFinanceCalcsToPack(pack)
const calcs = pack.calcs ?? buildFinanceCalcLedger(pack)
assert(calcs.length >= 3, 'calc ledger populated')
const margin = getFinanceCalc(pack, 'ebitda_margin_pct')
assert(margin && margin.result != null, 'margin computed')
// 494/832 ≈ 59.4%
assert(Math.abs((margin!.result as number) - 59.4) < 1, 'margin ~59%')
const dpp = getFinanceCalc(pack, 'ebitda_margin_delta_pp')
assert(dpp && dpp.result != null, 'delta pp from prior')
assert(Math.abs(Math.abs(dpp!.result as number) - 11.2) < 1.5, 'Δpp ~11')
const ncdCalc = getFinanceCalc(pack, 'ncd_debt_impact')
assert(ncdCalc?.refused === 'corporate_action_not_issued', 'NCD calc refused as debt')
const calcBlock = formatFinanceCalcLedgerBlock(pack.calcs)
assert(/CALC LEDGER/i.test(calcBlock) && /Δpp/i.test(calcBlock), 'calc prompt block')

// Integrity: board NCD ≠ automatic net debt
const badBody =
  'The board-approved NCD adds ₹2,500 crore to net debt and increases leverage immediately.'
const gated = enforceFinanceIntegrityContract({
  text: badBody,
  message: 'CleanMax leverage?',
  pack,
})
assert(gated.rewritten, 'NCD net-debt claim rewritten')
assert(
  gated.violations.some((v) => v.code === 'ncd_as_debt_unissued'),
  'ncd_as_debt_unissued violation'
)
assert(!/adds ₹2,500 crore to net debt/i.test(gated.text), 'bad NCD debt claim stripped')
assert(/if fully issued|not issued yet|approval only/i.test(gated.text), 'scenario wording')

console.log('finance-fact-ledger-audit: ok')
