import assert from 'node:assert/strict'
import fixture from './fixtures/finance-cleanmax-q1-fy27.json'
import {
  applyFinanceOutputGate,
  buildFinanceRetrievalDiagnostics,
  enforceFinanceFinalQualityContract,
  resolveFinanceCompanyTemplate,
} from '@/lib/agents/finance-domain'
import { extractFinanceFacts } from '@/lib/agents/finance-domain/fact-extract'
import { attachFinanceFactsToPack } from '@/lib/agents/finance-domain/fact-project'
import { attachFinanceCalcsToPack } from '@/lib/agents/finance-domain/calc-service'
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
  source_notes: ['frozen official investor presentation'],
  fields: [
    emptyField('revenue'), emptyField('revenue_prior'),
    emptyField('ebitda_or_op'), emptyField('ebitda_or_op_prior'),
    emptyField('pat'), emptyField('ocf_fcf'), emptyField('market_cap'),
    emptyField('net_debt'), emptyField('shares_outstanding'),
  ],
  raw_evidence: fixture.evidence,
  search_queries: ['fixture replay'],
  gaps: [],
  primary_authority_state: 'primary_parsed_complete',
  retrieval_trace_id: 'fi2-replay',
}
pack = attachFinanceFactsToPack(pack, facts, 'verdict')
pack.fields = pack.fields.map((field) => field.key === 'market_cap'
  ? { ...field, status: 'filled', value: '₹15,826 crore', source: 'fixture' }
  : field)
pack = attachFinanceCalcsToPack(pack)

assert.equal(resolveFinanceCompanyTemplate(fixture.message, pack).id, 'cleanmax_cni_renewables')
assert.equal(facts.find((fact) => fact.metric === 'cash_roic')?.value, 13.03)
assert.equal(facts.find((fact) => fact.metric === 'ppa_tenure_years')?.value, 22.85)
assert.equal(pack.calcs?.find((calc) => calc.metric === 'cash_roic_minus_project_debt_cost_pp')?.result?.toFixed(2), '4.58')
assert.equal(pack.calcs?.find((calc) => calc.metric === 'segment_share_of_revenue_increase_pct:Services')?.result?.toFixed(1), '60.4')

const extractionFailure = buildFinanceRetrievalDiagnostics({
  results: [{ title: 'Official Q1 FY27 presentation', url: 'https://www.cleanmax.com/investors/q1-fy27.pdf', excerpt: 'Q1 FY27' }],
  unresolvedFields: ['net_debt'],
  resultsMiss: false,
  pageErrors: [{ url: 'https://www.cleanmax.com/investors/q1-fy27.pdf', error: 'pdf_parse_failed' }],
  authoritativeSourceInspected: false,
  primaryDiscovered: true,
  primaryParsed: false,
})
assert.equal(extractionFailure.primary_authority_state, 'primary_extract_failed')

const failedResponse = `
Conditional hold; accumulate slowly.
The consolidated bridge includes .
Standalone PAT is a proxy for dividend capacity.
Long-term PPAs with government counterparties reduce risk; a state DISCOM may delay payment.
Revenue growth primarily signals commissioning.
The 59% blended margin shows an exceptionally high-quality operating business.
Use project IRRs of 12%–15% and debt cost of 8%–10%.
A coupon below 11% means a larger position is justified.
PAT will automatically compound as debt amortises.
`
const gated = applyFinanceOutputGate({
  text: failedResponse,
  message: 'Explain CleanMax Q1 FY27.',
  pack: { ...pack, primary_authority_state: extractionFailure.primary_authority_state },
})
for (const code of [
  'decision_evidence_incomplete',
  'malformed_empty_clause',
  'standalone_pat_as_dividend_capacity',
  'wrong_counterparty_model',
  'commissioning_only_growth_claim',
  'blended_margin_quality_overclaim',
  'generic_return_assumption_over_disclosure',
  'arbitrary_coupon_position_threshold',
  'automatic_pat_compounding',
]) {
  assert.ok(gated.violations.some((violation) => violation.code === code), `missing ${code}`)
}
assert.match(gated.gatedText, /Fresh retrieval failed despite the official filing being available/i)
assert.doesNotMatch(gated.gatedText, /accumulate slowly|larger position is justified|includes\s*\./i)
assert.ok(gated.gateRunId)
assert.equal(gated.policyVersion, 'finance-implementation-5')

const secondPass = enforceFinanceFinalQualityContract(gated.gatedText)
assert.equal(secondPass.rewritten, false)
assert.equal(secondPass.violations.length, 0)

console.log('finance-implementation-2-audit: ok')
