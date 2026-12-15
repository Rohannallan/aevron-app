/**
 * CleanMax disclosure-table completeness — must not invent "unresolved" when filing tables answer.
 * Run: node --import tsx scripts/finance-cleanmax-disclosure-audit.ts
 */

import assert from 'node:assert/strict'
import {
  extractFinanceFacts,
  extractDisclosureTableFacts,
  projectFinanceFactsToFields,
  attachFinanceFactsToPack,
  attachFinanceCalcsToPack,
  buildFinanceLivePackStub,
  extractFinanceLiveFields,
  buildFinanceHypothesisTable,
  enforceFinanceClaimLedgerContract,
  applyFinanceOutputGate,
  getFinanceCalc,
} from '@/lib/agents/finance-domain'

const DISCLOSURE = `
Clean Max Enviro Energy Solutions Q1 FY27 consolidated results presentation.
Revenue from Operations ₹832 crore ₹402 crore
Adjusted EBITDA ₹494 crore ₹284 crore
Reported EBITDA ₹462.9 crore
Total consolidated PAT ₹55.17 crore
PAT attributable to owners of the company ₹48.52 crore
Non-controlling interests ₹6.66 crore
Standalone PAT ₹350 crore
Standalone revenue ₹2,125 crore finance costs ₹108 crore depreciation ₹14 crore
Consolidated finance costs ₹254.7 crore
Depreciation and impairment ₹114.6 crore
RE Power Sales 76.4% 83.7%
RE Services 8.7% 11.2%
Power Sales revenue ₹528 crore ₹358 crore
RE Services revenue ₹300 crore ₹41 crore
403 MW RE Power Sales commissioned; 127 MW RE Services.
Operational portfolio ~4.2 GW
Net debt ₹11,809 crore
Cost of project debt 8.4%
Asset-level ROIC 13.0%
Board approved NCD issuance of ₹2,500 crore
`

const facts = extractFinanceFacts(DISCLOSURE, { entity: 'Clean Max' })
const tables = extractDisclosureTableFacts(DISCLOSURE, 'Clean Max', 'Q1 FY27')

const owners = facts.find((f) => f.metric === 'pat_owners')
const nci = facts.find((f) => f.metric === 'pat_nci')
assert(owners && Math.abs((owners.value as number) - 48.52) < 0.2, 'owners PAT 48.52')
assert(nci && Math.abs((nci.value as number) - 6.66) < 0.2, 'NCI 6.66')

const sum =
  (owners!.value as number) + (nci!.value as number)
const consol = facts.find((f) => f.metric === 'pat' && f.scope === 'consolidated')
assert(consol && Math.abs((consol.value as number) - 55.17) < 0.5, 'consol PAT ~55.17')
assert(Math.abs(sum - (consol!.value as number)) < 0.5, 'NCI reconciles to consol PAT')

const segM = facts.filter((f) => f.metric === 'ebitda_margin')
assert(segM.some((f) => /power/i.test(f.segment) && f.value != null), 'power sales margin')
assert(segM.some((f) => /services/i.test(f.segment) && f.value != null), 'services margin')

const powerMw = facts.find(
  (f) => f.metric === 'capacity_mw' && /power/i.test(f.segment) && f.value === 403
)
assert(powerMw, '403 MW power sales capacity')

assert(
  facts.some((f) => f.metric === 'net_debt' && f.value != null && f.value >= 11000),
  'net debt ~11809'
)
assert(facts.some((f) => f.metric === 'cost_of_debt' && f.value === 8.4), 'cod 8.4%')
assert(facts.some((f) => f.metric === 'roic' && f.value === 13), 'roic 13%')
assert(facts.some((f) => f.metric === 'finance_cost'), 'finance cost')
assert(tables.length >= 4, 'table extractor non-empty')

const stub = buildFinanceLivePackStub({
  mode: 'company',
  entity: 'Clean Max',
  rawEvidence: DISCLOSURE,
})
const { fields } = extractFinanceLiveFields(DISCLOSURE, 'company', {
  entityHint: 'Clean Max',
  valuationAsk: true,
})
let pack = attachFinanceFactsToPack({ ...stub, fields }, facts, 'company')
pack = attachFinanceCalcsToPack(pack)

const dpp = getFinanceCalc(pack, 'ebitda_margin_delta_pp')
assert(dpp?.result != null && Math.abs(Math.abs(dpp.result) - 11.2) < 2, 'Δpp ~11.2')

const mix = pack.fields.find((f) => f.key === 'business_mix')
assert(mix?.status === 'filled' && /margin/i.test(String(mix.value)), 'business_mix from segments')
assert(/verified reconciliation|NCI/i.test(String(pack.fields.find((f) => f.key === 'pat')?.value)), 'pat field NCI bridge')

const hyps = buildFinanceHypothesisTable(pack)
assert(
  hyps.some((h) => h.id === 'H_segment_mix' && h.status === 'supported'),
  'mix hypothesis supported'
)
assert(
  hyps.some((h) => h.id === 'H_pat_nci_bridge' && h.status === 'supported'),
  'NCI bridge supported'
)
assert(
  hyps.some((h) => h.id === 'H_stand_consol_pat' && h.status === 'rejected'),
  'stand/consol mystery rejected'
)

const bad =
  'Segment-level profitability remains unresolved. The ₹55 crore vs ₹48 crore PAT discrepancy is unresolved. D&A can inflate EBITDA without generating cash.'
const led = enforceFinanceClaimLedgerContract({ text: bad, pack })
assert(led.rewritten, 'ledger rewrites false unresolved')
assert(!/remains unresolved/i.test(led.text), 'segment unresolved stripped')
assert(
  led.violations.some((v) => v.code === 'false_unresolved_disclosure' || v.code === 'false_accounting_claim'),
  'violation codes'
)

const gated = applyFinanceOutputGate({ text: bad, message: 'CleanMax Q1?', pack })
assert(gated.rewritten, 'full gate rewrites')
assert(!/inflate EBITDA/i.test(gated.rewrittenText), 'D&A inflate gone')

const proj = projectFinanceFactsToFields(fields, facts)
assert(proj.some((f) => f.key === 'net_debt' && f.status === 'filled'), 'net debt projected')

console.log('finance-cleanmax-disclosure-audit: ok')
