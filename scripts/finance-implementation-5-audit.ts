import assert from 'node:assert/strict'
import { applyFinanceOutputGate, enforceFinanceValuationBridgeContract, findFinanceFactConflicts, findSecondaryFinanceFactVariances, selectAuthoritativeFinanceFact } from '@/lib/agents/finance-domain'
import { attachFinanceCalcsToPack } from '@/lib/agents/finance-domain/calc-service'
import { attachFinanceFactsToPack } from '@/lib/agents/finance-domain/fact-project'
import { computeFinanceForwardValuation } from '@/lib/agents/finance-domain/forward-valuation'
import type { FinanceFact, FinanceLiveField, FinanceLivePack } from '@/lib/agents/finance-domain/types'

const field = (key: FinanceLiveField['key'], value?: string, source = 'official'): FinanceLiveField => ({ key, status: value ? 'filled' : 'not_retrieved', value: value ?? null, period: value ? 'Q1 FY27' : null, source: value ? source : null })
const fact = (input: Partial<FinanceFact> & Pick<FinanceFact, 'metric'|'label'|'value'>): FinanceFact => ({ currency: 'INR', unit: 'crore', period: 'Q1 FY27', period_type: 'quarterly', scope: 'consolidated', segment: 'group', accounting_type: 'reported', measurement_basis: 'reported', source_quality: 'presentation', source_ref: 'official', confidence: 'high', restated: false, entity: 'CleanMax', ...input })
const facts: FinanceFact[] = [
  fact({ metric: 'revenue', label: 'Revenue from operations', value: 832 }),
  fact({ metric: 'adjusted_ebitda', label: 'Adjusted EBITDA', value: 494, accounting_type: 'adjusted', measurement_basis: 'adjusted' }),
  fact({ metric: 'net_debt', label: 'Q1 net debt', value: 11809 }),
  fact({ metric: 'net_debt', label: 'Vendor-derived net debt', value: 10400, source_quality: 'vendor', source_ref: 'market vendor' }),
  fact({ metric: 'ebitda_margin', label: 'Reported adjusted EBITDA margin', value: 50, unit: 'percent', currency: 'unknown', accounting_type: 'adjusted', source_quality: 'media', numerator_metric: 'adjusted_ebitda', denominator_metric: 'total_income' }),
  fact({ metric: 'net_debt_ebitda', label: 'Company-disclosed annualised net debt/adjusted EBITDA', value: 4.76, unit: 'absolute', currency: 'unknown', measurement_basis: 'annualized_run_rate' }),
  fact({ metric: 'ocf', label: 'Vendor operating cash flow TTM', value: 1731, period: 'TTM', period_type: 'ttm', source_quality: 'vendor' }),
  fact({ metric: 'fcf', label: 'Vendor levered FCF TTM', value: -2722, period: 'TTM', period_type: 'ttm', source_quality: 'vendor' }),
  fact({ metric: 'ownership_percent', label: 'Foreign promoter group', value: 29.8, unit: 'percent', currency: 'unknown', ownership_category: 'promoter_foreign_entity' }),
  fact({ metric: 'ownership_percent', label: 'Public FPI', value: 11.21, unit: 'percent', currency: 'unknown', ownership_category: 'public_fpi' }),
]
let pack: FinanceLivePack = { mode: 'verdict', entity: 'CleanMax', as_of: '2026-08-04T00:00:00.000Z', source_notes: ['fixture'], fields: [field('revenue'), field('ebitda_or_op'), field('net_debt'), field('ocf_fcf'), field('market_cap', '₹15,791 crore', 'market'), field('last_price', '₹1,327', 'market'), field('shares_outstanding', '11.90 crore shares', 'market')], raw_evidence: 'Official Q1 FY27 presentation. Management disclosed annualised net debt/adjusted EBITDA 4.76x. CNBC reported adjusted EBITDA margin 50% of total income. Vendor OCF and FCF are TTM.', search_queries: ['fixture'], gaps: [], facts: [], primary_authority_state: 'primary_parsed_complete' }
pack = attachFinanceFactsToPack(pack, facts, 'verdict'); pack = attachFinanceCalcsToPack(pack)

assert.equal(selectAuthoritativeFinanceFact(facts.filter((f) => f.metric === 'net_debt'))?.value, 11809)
assert.equal(findFinanceFactConflicts(facts.filter((f) => f.metric === 'net_debt')).length, 0)
assert.equal(findSecondaryFinanceFactVariances(facts.filter((f) => f.metric === 'net_debt')).length, 1)
assert.equal(pack.fields.find((f) => f.key === 'net_debt')?.value, '₹11809 crore')
assert.equal(pack.calcs?.find((c) => c.metric === 'ebitda_margin_pct')?.result?.toFixed(1), '59.4')
assert.equal(pack.calcs?.find((c) => c.metric === 'ebitda_margin_disclosed_pct')?.result, 50)
assert.equal(pack.calcs?.find((c) => c.metric === 'net_debt_ebitda_disclosed_x')?.result, 4.76)
assert.equal(pack.calcs?.find((c) => c.metric === 'net_debt_to_quarterly_annualized_ebitda_x')?.result?.toFixed(2), '5.98')

const forward = computeFinanceForwardValuation({ pack, scenarios: [
  { name: 'bear', ebitda_crore: 1800, net_debt_crore: 11809, ev_ebitda: 8, rationale: [] },
  { name: 'base', ebitda_crore: 2100, net_debt_crore: 11809, ev_ebitda: 10, rationale: [] },
  { name: 'bull', ebitda_crore: 2333.33, net_debt_crore: 11809, ev_ebitda: 12, rationale: [] },
] })
assert.equal(forward.scenarios[0]?.enterprise_value_crore, 14400)
assert.equal(forward.scenarios[0]?.equity_value_crore, 2591)
assert.equal(forward.scenarios[0]?.implied_share_price?.toFixed(0), '218')

const bad = `
Current EV is ₹15,793 crore using net debt of ₹2 crore; EV/EBITDA is 8.0×.
Bear scenario: EV ₹14,400 crore; implied share price ₹1,190.
Base scenario: EV ₹21,000 crore; implied share price ₹1,740.
Bull scenario: EV ₹28,000 crore; implied share price ₹2,320.
The company-reported adjusted EBITDA margin is 59.4%; the reported 50% is wrong.
Net debt/adjusted EBITDA is 4.76× using ₹11,809 crore divided by ₹494 crore × 4.
OCF FY26 was ₹1,731 crore and FCF FY26 was negative ₹2,722 crore.
FII exodus from 29.80% to 11.21% confirms institutional selling.
`
const gated = applyFinanceOutputGate({ text: bad, message: 'Analyse CleanMax valuation.', pack })
for (const code of ['ev_ebitda_identity_mismatch', 'scenario_equity_bridge_mismatch', 'margin_definition_conflict', 'leverage_definition_mismatch', 'cash_flow_period_mismatch', 'ownership_category_mismatch']) assert.ok(gated.violations.some((v) => v.code === code), `missing ${code}`)
assert.match(gated.gatedText, /EV\/annualised EBITDA is approximately 14\.0×/)
assert.match(gated.gatedText, /approximately ₹218 per share/)
assert.match(gated.gatedText, /Disclosed EBITDA margin is 50\.0%.*recomputes to 59\.4%/)
assert.match(gated.gatedText, /4\.76×.*5\.98×/)
assert.match(gated.gatedText, /OCF is TTM-labelled/)
assert.doesNotMatch(gated.gatedText, /₹1,190|₹1,740|₹2,320|FII exodus/i)

const evaluatorMath = enforceFinanceValuationBridgeContract({ text: 'EV ₹27,243 crore and EBITDA ₹12,800 crore imply EV/EBITDA of 21×.', message: '', pack })
assert.ok(evaluatorMath.violations.some((v) => v.code === 'valuation_formula_mismatch'))
assert.match(evaluatorMath.text, /2\.1×/)
console.log('finance-implementation-5-audit: ok')
