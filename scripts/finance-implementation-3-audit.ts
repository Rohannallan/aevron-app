import assert from 'node:assert/strict'
import {
  applyFinanceOutputGate,
  enforceFinanceFinalQualityContract,
} from '@/lib/agents/finance-domain'
import { attachFinanceCalcsToPack } from '@/lib/agents/finance-domain/calc-service'
import type { FinanceFact, FinanceLiveField, FinanceLivePack } from '@/lib/agents/finance-domain/types'

const field = (key: FinanceLiveField['key'], value?: string): FinanceLiveField => ({
  key,
  status: value ? 'filled' : 'not_retrieved',
  value: value ?? null,
  period: value ? 'Q1 FY27' : null,
  source: value ? 'official fixture' : null,
})

const fact = (input: Partial<FinanceFact> & Pick<FinanceFact, 'metric' | 'label' | 'value'>): FinanceFact => ({
  currency: 'INR', unit: 'crore', period: 'Q1 FY27', period_type: 'quarterly',
  scope: 'consolidated', segment: 'group', accounting_type: 'reported',
  measurement_basis: 'reported', source_quality: 'presentation', source_ref: 'fixture',
  confidence: 'high', restated: false, entity: 'CleanMax', ...input,
})

let pack: FinanceLivePack = {
  mode: 'verdict', entity: 'CleanMax', as_of: '2026-08-04T00:00:00.000Z',
  source_notes: ['frozen official evidence'], search_queries: ['fixture'], gaps: [],
  primary_authority_state: 'primary_parsed_complete', retrieval_trace_id: 'fi3-replay',
  fields: [
    field('revenue', '₹832 crore'), field('ebitda_or_op', '₹494 crore'),
    field('market_cap', '₹15,498 crore'), field('net_debt', '₹11,809 crore'),
    field('pat', '₹55 crore'), field('ocf_fcf'), field('shares_outstanding'),
  ],
  raw_evidence: 'Official Q1 FY27 presentation. FY28 EBITDA guidance ₹3,000 crore. Net debt target ₹16,000 crore. Cost of debt 8.45%. NCD board approval ₹2,500 crore. 42% data-centre concentration. No OCF or CFADS disclosed.',
  facts: [
    fact({ metric: 'net_debt', label: 'Net debt', value: 11809 }),
    fact({ metric: 'ebitda', label: 'Adjusted EBITDA', value: 494, accounting_type: 'adjusted', measurement_basis: 'adjusted' }),
    fact({ metric: 'capacity_mw', label: 'Power Sales operational capacity', value: 3493, unit: 'absolute', currency: 'unknown', scope: 'segment', segment: 'Power Sales' }),
    fact({ metric: 'capacity_mw', label: 'Services operational capacity', value: 682, unit: 'absolute', currency: 'unknown', scope: 'segment', segment: 'Services' }),
    fact({ metric: 'finance_cost', label: 'Quarterly finance cost', value: 254.7 }),
    fact({ metric: 'depreciation', label: 'Depreciation', value: 115 }),
    fact({ metric: 'tax', label: 'Tax', value: 39 }),
    fact({ metric: 'pat', label: 'Consolidated PAT', value: 55 }),
    fact({ metric: 'cost_of_debt', label: 'Project debt cost', value: 8.45, unit: 'percent', currency: 'unknown' }),
    fact({ metric: 'cost_of_debt', label: 'Project debt cost June 2025', value: 9.05, unit: 'percent', currency: 'unknown', period: 'June 2025', comparison_type: 'year_over_year' }),
    fact({ metric: 'cash_sga_ratio', label: 'Cash SG&A / adjusted EBITDA', value: 22.75, unit: 'percent', currency: 'unknown', period: 'Q1 FY26', numerator_metric: 'cash_sga', denominator_metric: 'adjusted_ebitda' }),
    fact({ metric: 'cash_sga_ratio', label: 'Cash SG&A / adjusted EBITDA', value: 12.58, unit: 'percent', currency: 'unknown', numerator_metric: 'cash_sga', denominator_metric: 'adjusted_ebitda' }),
    fact({ metric: 'ownership_percent', label: 'Foreign promoter-group ownership', value: 29.64, unit: 'percent', currency: 'unknown', ownership_category: 'promoter_foreign_entity' }),
    fact({ metric: 'ownership_percent', label: 'Public FPI ownership', value: 11.21, unit: 'percent', currency: 'unknown', ownership_category: 'public_fpi' }),
    fact({ metric: 'ebitda_guidance', label: 'FY28 EBITDA guidance', value: 3000, period: 'FY28', period_type: 'annual', measurement_basis: 'guidance', accounting_type: 'estimated' }),
    fact({ metric: 'net_debt_guidance', label: 'FY28 net debt guidance', value: 16000, period: 'FY28', period_type: 'annual', measurement_basis: 'guidance', accounting_type: 'estimated' }),
  ],
}
pack = attachFinanceCalcsToPack(pack)

assert.equal(pack.calcs?.find((c) => c.metric === 'enterprise_value_crore')?.result, 27307)
assert.equal(pack.calcs?.find((c) => c.metric === 'ev_ebitda')?.result?.toFixed(1), '13.8')

const failedResponse = `
No capital-allocation decision will be issued until the evidence is complete.
Use a staggered entry across the next two quarters with a starter position.
Current EV/EBITDA is 7.8×.
Total operational capacity is 3,493 MW.
₹2,547 crore of annualised project debt explains the gap.
Cash SG&A improved from 22.75% to 12.58% of total income.
FII ownership fell from 29.64% to 11.21%.
Project-debt cost fell from 9.05% to 8.45% sequentially in one quarter.
The FY28 PAT target is achievable without heroic assumptions.
Global renewable operators trade at 10–14×.
The 42% concentration is an accelerant, not a risk.
The ₹2,500 crore NCD will increase net debt by 16%.
The thesis fails if Q2 commissioning is below 350–400 MW.
Standalone and consolidated PAT reconcile because finance cost and depreciation explain the difference.
`
const gated = applyFinanceOutputGate({ text: failedResponse, message: 'Explain CleanMax Q1 FY27.', pack })
const expected = [
  'ev_ebitda_identity_mismatch', 'capacity_scope_label_mismatch', 'finance_cost_as_debt',
  'sga_denominator_mismatch', 'ownership_category_mismatch', 'period_comparison_mismatch',
  'fy28_model_overconfidence', 'unverified_peer_range', 'concentration_risk_denied',
  'ncd_net_debt_automatic_increase', 'arbitrary_quarterly_commissioning_falsifier',
  'incomplete_consolidation_reconciliation', 'decision_evidence_incomplete',
]
for (const code of expected) {
  assert.ok(gated.violations.some((v) => v.code === code), `missing ${code}`)
}
assert.match(gated.gatedText, /13\.8×/)
assert.match(gated.gatedText, /total operational portfolio is approximately 4175 MW/i)
assert.doesNotMatch(gated.gatedText, /staggered entry|starter position|EV\/EBITDA is 7\.8/i)
assert.equal(gated.policyVersion, 'finance-implementation-5')

const allocationConflict = enforceFinanceFinalQualityContract(
  'No capital-allocation decision will be issued.\nUse a staggered entry with a starter position.'
)
assert.ok(allocationConflict.violations.some((v) => v.code === 'allocation_after_decision_withheld'))
assert.doesNotMatch(allocationConflict.text, /staggered entry|starter position/i)

const secondPass = enforceFinanceFinalQualityContract(gated.gatedText)
assert.equal(secondPass.rewritten, false)
assert.equal(secondPass.violations.length, 0)
console.log('finance-implementation-3-audit: ok')
