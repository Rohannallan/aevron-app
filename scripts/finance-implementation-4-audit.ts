import assert from 'node:assert/strict'
import { applyFinanceOutputGate, findFinanceFactConflicts } from '@/lib/agents/finance-domain'
import { extractFinanceFacts } from '@/lib/agents/finance-domain/fact-extract'
import { attachFinanceFactsToPack } from '@/lib/agents/finance-domain/fact-project'
import { attachFinanceCalcsToPack } from '@/lib/agents/finance-domain/calc-service'
import { enforceFinanceDecisionStructureContract } from '@/lib/agents/finance-domain/decision-structure-contract'
import type { FinanceLiveField, FinanceLivePack } from '@/lib/agents/finance-domain/types'

const evidence = `Official CleanMax Q1 FY27 investor presentation and results.
Revenue from operations ₹832 crore; ₹402 crore (Q1 FY27 vs Q1 FY26).
Adjusted EBITDA ₹494 crore; ₹284 crore (Q1 FY27 vs Q1 FY26).
Reported EBITDA ₹463 crore Q1 FY27.
RE Services revenue ₹413.23 million; ₹3,001.47 million (Q1 FY26 vs Q1 FY27).
PAT attributable to owners Q1 FY27 ₹485.17 million.
PAT attributable to owners Q1 FY26 −₹141.99 million.
PAT attributable to owners FY26 ₹94.13 crore.
Q1 FY27 PAT attributable to NCI ₹6.66 crore.
Consolidated PAT ₹55.17 crore.
Net debt ₹11,809 crore Q1 FY27; annualised net debt / adjusted EBITDA 4.76×.
FY26 annualised net debt / adjusted EBITDA 4.75×.
Finance costs ₹2,547 million. Depreciation and impairment ₹115 crore.
52-week price range ₹727–₹1,536.
No operating cash flow, FCF or CFADS was disclosed in the retrieved evidence.`

const empty = (key: FinanceLiveField['key']): FinanceLiveField => ({ key, status: 'not_retrieved', value: null, period: null, source: null })
const facts = extractFinanceFacts(evidence, { entity: 'CleanMax', message: 'Analyse CleanMax Q1 FY27' })
let pack: FinanceLivePack = {
  mode: 'verdict', entity: 'CleanMax', as_of: '2026-08-04T00:00:00.000Z', source_notes: ['official fixture'],
  fields: [empty('revenue'), empty('revenue_prior'), empty('ebitda_or_op'), empty('ebitda_or_op_prior'), empty('pat'), empty('ocf_fcf'), empty('net_debt'),
    { key: 'market_cap', status: 'filled', value: '₹14,684 crore', period: '2026-08-04', source: 'market' },
    { key: 'last_price', status: 'filled', value: '₹1,262', period: '2026-08-04', source: 'market' }, empty('shares_outstanding')],
  raw_evidence: evidence, search_queries: ['fixture'], gaps: [], facts: [], primary_authority_state: 'primary_parsed_complete', retrieval_trace_id: 'fi4-end-to-end',
}
pack = attachFinanceFactsToPack(pack, facts, 'verdict')
pack = attachFinanceCalcsToPack(pack)

const services = facts.filter((f) => f.metric === 'segment_revenue' && /services/i.test(f.segment))
assert.ok(services.some((f) => f.unit === 'million' && f.value === 3001.47))
assert.match(pack.fields.find((f) => f.key === 'business_mix')?.value ?? '', /₹300\.147 crore/)
assert.equal(pack.fields.find((f) => f.key === 'revenue')?.value, '₹832 crore')
assert.equal(pack.fields.find((f) => f.key === 'ebitda_or_op')?.value, '₹494 crore')
assert.equal(pack.fields.find((f) => f.key === 'net_debt')?.value, '₹11809 crore')
assert.equal(pack.calcs?.find((c) => c.metric === 'ttm_pat_attributable_to_owners_crore')?.result?.toFixed(2), '156.85')
assert.equal(pack.calcs?.find((c) => c.metric === 'price_to_ttm_owner_earnings_x')?.result?.toFixed(1), '93.6')
assert.ok(Math.abs(pack.calcs?.find((c) => c.metric === 'pat_owner_nci_reconciliation_difference_crore')?.result ?? 99) < 0.02)
assert.equal(pack.calcs?.find((c) => c.metric === 'price_position_in_52_week_range_pct')?.result?.toFixed(0), '66')
assert.equal(pack.calcs?.find((c) => c.metric === 'ev_ebitda')?.result?.toFixed(1), '13.4')
const netDebtFact = facts.find((f) => f.metric === 'net_debt')!
assert.equal(findFinanceFactConflicts([netDebtFact, { ...netDebtFact, value: 118090, unit: 'million' }]).length, 0)
assert.equal(findFinanceFactConflicts([netDebtFact, { ...netDebtFact, value: 2, unit: 'crore' }]).length, 1)

const bad = `
PAT attributable to owners: −₹8 crore, so shareholders remained in loss.
EBITDA margin is 21.1%, calculated as ₹494 crore divided by ₹2,343 crore, down 13.9 percentage points.
RE Services revenue was ₹3,001 crore versus ₹413 crore.
Net debt used in valuation is ₹2 crore.
EV/EBITDA is 7.4×.
TTM P/E is 19.14×.
Net debt is growing faster than EBITDA.
The stock is in the lower third of its 52-week range, already in a depressed zone.
The filing fully reconciles standalone and consolidated PAT through finance cost, depreciation and NCI.
₹2,547 crore annualised project debt at 8.45% explains the difference.
The business earns cash, but it does not yet compound to equity holders.
No capital-allocation decision will be issued until the model is corrected.
Accumulate in the ₹1,100–₹1,200 entry zone.
`
const gated = applyFinanceOutputGate({ text: bad, message: 'Analyse CleanMax Q1 FY27.', pack })
for (const code of ['owner_pat_mismatch', 'margin_arithmetic_mismatch', 'segment_money_unit_mismatch', 'net_debt_claim_mismatch', 'ev_ebitda_identity_mismatch', 'pe_mismatch', 'unsupported_debt_outgrowing_ebitda', 'range_position_mismatch', 'incomplete_consolidation_reconciliation', 'finance_cost_as_debt', 'ebitda_as_cash', 'decision_evidence_incomplete']) {
  assert.ok(gated.violations.some((v) => v.code === code), `missing ${code}`)
}
assert.match(gated.gatedText, /positive ₹48\.52 crore/i)
assert.match(gated.gatedText, /59\.4%/)
assert.match(gated.gatedText, /₹300\.15 crore versus ₹41\.32 crore/i)
assert.match(gated.gatedText, /13\.4×/)
assert.match(gated.gatedText, /93\.6×/)
assert.match(gated.gatedText, /66% of the way/i)
assert.doesNotMatch(gated.gatedText, /₹1,100|₹1,200|business earns cash|EV\/EBITDA is 7\.4/i)
const priceGate = enforceFinanceDecisionStructureContract({ text: 'Accumulate in the ₹1,100–₹1,200 entry zone.', message: 'Analyse CleanMax.', pack })
assert.ok(priceGate.violations.some((v) => v.code === 'price_levels_without_model_basis'))
assert.doesNotMatch(priceGate.text, /₹1,100|₹1,200/)
console.log('finance-implementation-4-audit: ok')
