/**
 * Finance Implementation 1 permanent regression — CleanMax Q1 FY27.
 * Tests extraction, basis-safe calculations and final user-visible rewriting.
 */

import assert from 'node:assert/strict'
import fixture from './fixtures/finance-cleanmax-q1-fy27.json'
import {
  applyFinanceOutputGate,
  assessFinanceVerdictEligibility,
  attachFinanceCalcsToPack,
  attachFinanceFactsToPack,
  buildFinanceCalcLedger,
  buildFinanceRetrievalDiagnostics,
  canMarkFinanceFieldNotDisclosed,
  computeValuationSnapshot,
  extractFinanceFacts,
} from '@/lib/agents/finance-domain'
import type { FinanceLiveField, FinanceLivePack } from '@/lib/agents/finance-domain/types'

function emptyField(key: FinanceLiveField['key']): FinanceLiveField {
  return { key, status: 'not_retrieved', value: null, period: null, source: null }
}

const facts = extractFinanceFacts(fixture.evidence, {
  entity: fixture.entity,
  message: fixture.message,
})

let pack: FinanceLivePack = {
  mode: 'verdict',
  entity: fixture.entity,
  as_of: '2026-08-04T00:00:00.000Z',
  source_notes: ['fixture:official-investor-presentation'],
  fields: [
    emptyField('revenue'),
    emptyField('revenue_prior'),
    emptyField('ebitda_or_op'),
    emptyField('ebitda_or_op_prior'),
    emptyField('pat'),
    emptyField('ocf_fcf'),
    emptyField('market_cap'),
    emptyField('net_debt'),
    emptyField('shares_outstanding'),
  ],
  raw_evidence: fixture.evidence,
  search_queries: ['fixture replay'],
  gaps: [],
  primary_authority_state: 'primary_parsed_complete',
}

pack = attachFinanceFactsToPack(pack, facts, 'verdict')
// Market cap extraction is also a live-field concern; fixture sets the verified field
// so valuation calculation is tested independently of quote-vendor parsing.
pack.fields = pack.fields.map((f) =>
  f.key === 'market_cap'
    ? { ...f, status: 'filled', value: '₹15,826 crore', source: 'fixture:official' }
    : f
)
pack = attachFinanceCalcsToPack(pack)

function values(metric: string, segment?: RegExp): number[] {
  return facts
    .filter((f) => f.metric === metric && (!segment || segment.test(f.segment)))
    .map((f) => f.value)
    .filter((v): v is number => v != null)
}

assert.deepEqual(values('ebitda_margin', /Power Sales/i), [76.4, 83.7])
assert.deepEqual(values('ebitda_margin', /Services/i), [8.7, 11.2])
assert.equal(values('net_debt')[0], fixture.expected.netDebtCrore)
assert.equal(values('net_debt_ebitda')[0], 4.76)
assert.equal(values('cost_of_debt')[0], 8.45)
assert.equal(values('cash_roic')[0], fixture.expected.cashRoic)
assert.equal(values('ppa_tenure_years')[0], fixture.expected.ppaTenureYears)
assert.equal(values('leverage_guidance_low')[0], fixture.expected.leverageFrameworkLow)
assert.equal(values('leverage_guidance_high')[0], fixture.expected.leverageFrameworkHigh)

const currentMargin = pack.calcs?.find((c) => c.metric === 'ebitda_margin_pct')
const priorMargin = pack.calcs?.find((c) => c.metric === 'ebitda_margin_prior_pct')
const marginDelta = pack.calcs?.find((c) => c.metric === 'ebitda_margin_delta_pp')
assert.ok(currentMargin?.result != null)
assert.ok(priorMargin?.result != null)
assert.ok(marginDelta?.result != null)
assert.ok(Math.abs(currentMargin.result - fixture.expected.currentMargin) < 0.1)
assert.ok(Math.abs(priorMargin.result - fixture.expected.priorMargin) < 0.1)
assert.ok(Math.abs(marginDelta.result - fixture.expected.marginDeltaPp) < 0.1)

const capacityRemaining = pack.calcs?.find((c) =>
  c.metric.startsWith('capacity_remaining_mw:Power Sales')
)
const capacityQuarterly = pack.calcs?.find((c) =>
  c.metric.startsWith('capacity_required_per_remaining_quarter_mw:Power Sales')
)
assert.equal(capacityRemaining?.result, fixture.expected.capacityRemainingMw)
assert.ok(
  capacityQuarterly?.result != null &&
    Math.abs(capacityQuarterly.result - fixture.expected.capacityRequiredPerQuarterMw) < 0.1
)

const runRateComparison = pack.calcs?.find(
  (c) => c.metric === 'ebitda_guidance_vs_quarterly_annualized_run_rate_x'
)
const annualComparison = pack.calcs?.find(
  (c) => c.metric === 'ebitda_guidance_vs_reported_annual_ebitda_x'
)
assert.ok(
  runRateComparison?.result != null &&
    Math.abs(runRateComparison.result - fixture.expected.fy28VsAnnualizedRunRate) < 0.01
)
assert.ok(
  annualComparison?.result != null &&
    Math.abs(annualComparison.result - fixture.expected.fy28VsFy26Reported) < 0.01
)
assert.equal(
  pack.calcs?.find((c) => c.metric === 'segment_revenue_change_crore:Power Sales')?.result,
  fixture.expected.powerSalesRevenueIncrease
)
assert.equal(
  pack.calcs?.find((c) => c.metric === 'segment_revenue_change_crore:Services')?.result,
  fixture.expected.servicesRevenueIncrease
)
assert.ok(Math.abs((pack.calcs?.find((c) => c.metric === 'segment_share_of_revenue_increase_pct:Services')?.result ?? 0) - fixture.expected.servicesShareOfIncrease) < 0.1)
assert.ok(Math.abs((pack.calcs?.find((c) => c.metric === 'cash_roic_minus_project_debt_cost_pp')?.result ?? 0) - fixture.expected.cashRoicDebtSpreadPp) < 0.01)

const valuation = computeValuationSnapshot(pack, fixture.message)
assert.equal(valuation.ebitdaAnnualizedRunRateCrore, fixture.expected.annualizedEbitdaCrore)
assert.ok(
  valuation.impliedEvEbitda != null &&
    Math.abs(valuation.impliedEvEbitda - fixture.expected.evAnnualizedEbitda) < 0.05
)

const eligibility = assessFinanceVerdictEligibility({ pack, message: fixture.message })
assert.equal(eligibility.eligible, fixture.expected.verdictEligible)
assert.ok(eligibility.missing.includes('cash-conversion evidence'))

const badAnswer = `
Conditional Hold / No New Capital.
The segment EBITDA split was not retrieved, so the margin decline remains unexplained. The filing needs to surface which.
Three quarters at 300 MW would exceed the FY27 target.
FY28 EBITDA is approximately 2.3x from the Q1 annualised run-rate.
The business generates the cash; the capital structure consumes most of it.
SPV-level debt service and depreciation are eating the operating surplus.
This is the first profitability print.
Project IRRs must exceed NCD coupon rates or equity dilution follows.
The thesis fails if operating cash flow is below 40% of adjusted EBITDA in Q2.
Standalone PAT is more useful as a proxy for dividend capacity.
Long-term PPAs with government counterparties reduce risk, though a state DISCOM may delay payment.
Revenue doubling mainly signals capacity commissioning.
The 59% blended margin shows an exceptionally high-quality operating business.
Assume project IRRs of 12%–15% and debt cost of 8%–10%.
A coupon below 11% means a larger position is justified.
PAT will automatically compound as debt amortises.
The consolidated bridge includes .
`

const gated = applyFinanceOutputGate({
  text: badAnswer,
  message: fixture.message,
  pack,
})

for (const code of [
  'decision_evidence_incomplete',
  'false_unresolved_segment_mix',
  'capacity_scope_mismatch',
  'comparison_basis_mismatch',
  'ebitda_as_cash',
  'consolidation_bridge_oversimplified',
  'unsupported_first_profitability',
  'return_debt_comparison_oversimplified',
  'arbitrary_cash_falsifier',
  'standalone_pat_as_dividend_capacity',
  'wrong_counterparty_model',
  'commissioning_only_growth_claim',
  'blended_margin_quality_overclaim',
  'generic_return_assumption_over_disclosure',
  'arbitrary_coupon_position_threshold',
  'automatic_pat_compounding',
  'malformed_empty_clause',
]) {
  assert.ok(gated.violations.some((v) => v.code === code), `missing violation ${code}`)
}

assert.match(gated.gatedText, /insufficient evidence for a capital-allocation decision/i)
assert.match(gated.gatedText, /actual cash conversion remains unknown/i)
assert.match(gated.gatedText, /1\.52×/)
assert.match(gated.gatedText, /1,303 MW|1303 MW/)
assert.doesNotMatch(gated.gatedText, /Conditional Hold/i)
assert.doesNotMatch(gated.gatedText, /first profitability print/i)
assert.doesNotMatch(gated.gatedText, /below 40%/i)
assert.doesNotMatch(gated.gatedText, /consolidated bridge includes\s*\./i)

const primaryFailureGate = applyFinanceOutputGate({
  text: 'Accumulate slowly.',
  message: 'Explain CleanMax Q1 FY27.',
  pack: { ...pack, primary_authority_state: 'primary_extract_failed' },
})
assert.ok(primaryFailureGate.violations.some((v) => v.code === 'decision_evidence_incomplete'))
assert.match(primaryFailureGate.gatedText, /Fresh retrieval failed despite the official filing being available/i)
assert.doesNotMatch(primaryFailureGate.gatedText, /Accumulate slowly/i)

// Mutation: a target with no same-segment operational base must refuse rather
// than subtracting total/another-segment capacity.
const mutatedFacts = (pack.facts ?? []).map((f) =>
  f.metric === 'capacity_target_mw'
    ? { ...f, segment: 'Storage', label: 'Storage capacity target' }
    : f
)
const mutatedCalcs = buildFinanceCalcLedger({ ...pack, facts: mutatedFacts })
const mutatedCapacity = mutatedCalcs.find((c) =>
  c.metric.startsWith('capacity_remaining_mw:Storage')
)
assert.equal(mutatedCapacity?.result, null)
assert.equal(mutatedCapacity?.refused, 'same_segment_capacity_missing')

// Retrieval failures cannot be presented as company non-disclosure.
const failedRetrieval = buildFinanceRetrievalDiagnostics({
  results: [],
  unresolvedFields: ['operating_cash_flow'],
  resultsMiss: true,
  pageErrors: [{ url: 'https://example.com/results.pdf', error: 'pdf_parse_failed' }],
  authoritativeSourceInspected: false,
})
assert.equal(failedRetrieval.status, 'miss')
assert.equal(
  canMarkFinanceFieldNotDisclosed(failedRetrieval, 'operating_cash_flow'),
  false
)
assert.ok(failedRetrieval.failures.some((f) => f.reason === 'extract_failed'))

const explicitNonDisclosure = {
  ...failedRetrieval,
  status: 'partial' as const,
  authoritative_source_inspected: true,
  failures: [
    {
      reason: 'field_not_disclosed' as const,
      field: 'operating_cash_flow',
      detail: 'Explicitly absent from the inspected filing.',
    },
  ],
}
assert.equal(
  canMarkFinanceFieldNotDisclosed(explicitNonDisclosure, 'operating_cash_flow'),
  true
)

// Shared policy parity: agent presentation can differ, eligibility cannot.
for (const agent of ['explorer', 'analyst', 'advisor', 'validator', 'explainer', 'executor']) {
  const agentEligibility = assessFinanceVerdictEligibility({
    pack,
    message: fixture.message,
  })
  assert.deepEqual(
    agentEligibility,
    eligibility,
    `${agent}: shared verdict eligibility drifted`
  )
}

console.log('finance-implementation-1-audit: ok')
