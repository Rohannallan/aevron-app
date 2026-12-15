import assert from 'node:assert/strict'
import matrix from './fixtures/finance-retrieval-service-matrix.json'
import cleanmax from './fixtures/finance-cleanmax-q1-fy27.json'
import {
  buildFinanceRetrievalDiagnostics,
  buildFinanceForwardValuationForPack,
  calculateFinanceRetrievalServiceMetrics,
  financeRetrievalServiceTargetsMet,
  financeSourceClass,
  rankFinanceSourcesByAuthority,
  extractVerifiedFinanceComparables,
  classifyFinanceRegressionFailure,
  planFinanceGapDirectedRetries,
  applyFinanceOutputGate,
} from '@/lib/agents/finance-domain'
import { extractFinanceFacts } from '@/lib/agents/finance-domain/fact-extract'
import { attachFinanceFactsToPack } from '@/lib/agents/finance-domain/fact-project'
import { attachFinanceCalcsToPack } from '@/lib/agents/finance-domain/calc-service'
import type { FinanceLiveField, FinanceLivePack } from '@/lib/agents/finance-domain/types'
import type { FinanceRetrievalRun } from '@/lib/agents/finance-domain/retrieval-run'

const runs: FinanceRetrievalRun[] = matrix.map((fixture, index) => {
  const diagnostics = buildFinanceRetrievalDiagnostics({
    results: [{ title: fixture.entity, url: fixture.officialUrl, content: fixture.evidence }],
    unresolvedFields: [],
    resultsMiss: false,
    authoritativeSourceInspected: true,
  })
  return {
    trace_id: `fixture-${index}`,
    user_id: null,
    idea_id: null,
    entity: fixture.entity,
    mode: 'analysis',
    started_at: '2026-08-04T00:00:00.000Z',
    elapsed_ms: 100,
    queries: [fixture.message],
    source_attempts: [{
      url: fixture.officialUrl,
      source_class: financeSourceClass(fixture.officialUrl),
      outcome: 'extracted',
      extraction_method: 'pdf',
      reporting_period: null,
      publication_date: null,
      error: null,
    }],
    fields_found: fixture.requiredFields,
    fields_unresolved: [],
    search_passes: 1,
    page_fetches: 1,
    pdf_fetches: 1,
    vision_fetches: 0,
    cache_status: 'rebuilt',
    diagnostics,
    pack_version: 'finance-implementation-1',
    evidence_timestamp: '2026-08-04T00:00:00.000Z',
  }
})

const metrics = calculateFinanceRetrievalServiceMetrics(runs)
assert.equal(metrics.official_discovery_rate, 1)
assert.equal(metrics.disclosed_field_extraction_rate, 1)
assert.equal(metrics.typed_miss_rate, 1)
assert.equal(metrics.false_not_disclosed_count, 0)
assert.equal(financeRetrievalServiceTargetsMet(metrics), true)
assert.equal(classifyFinanceRegressionFailure({ diagnostics: runs[0]!.diagnostics, finalAnswerViolationCodes: ['ebitda_as_cash'] }), 'reasoning')
const retrievalMiss = buildFinanceRetrievalDiagnostics({ results: [], unresolvedFields: ['net_debt'], resultsMiss: true })
assert.equal(classifyFinanceRegressionFailure({ diagnostics: retrievalMiss, finalAnswerViolationCodes: [] }), 'retrieval')

for (const fixture of matrix) {
  const thinPack: FinanceLivePack = {
    mode: 'verdict',
    entity: fixture.entity,
    as_of: '2026-08-04T00:00:00.000Z',
    source_notes: ['frozen official fixture'],
    fields: [
      emptyField('revenue'), emptyField('ebitda_or_op'), emptyField('pat'),
      emptyField('market_cap'), emptyField('net_debt'), emptyField('shares_outstanding'),
      emptyField('ocf_fcf'),
    ],
    raw_evidence: fixture.evidence,
    search_queries: [fixture.message],
    gaps: [],
  }
  const gated = applyFinanceOutputGate({
    text: 'Hold.\nEBITDA proves cash generated.',
    message: fixture.message,
    pack: thinPack,
  })
  assert.ok(gated.violations.some((violation) => violation.code === 'decision_evidence_incomplete'))
  assert.ok(gated.violations.some((violation) => violation.code === 'ebitda_as_cash'))
  assert.doesNotMatch(gated.gatedText, /^Hold\./m)
}
const ranked = rankFinanceSourcesByAuthority([
  { url: 'https://www.reuters.com/markets/example' },
  { url: 'https://www.nseindia.com/companies-listing/corporate-filings-results' },
  { url: 'https://finance.yahoo.com/quote/TEST' },
])
assert.match(ranked[0]!.url, /nseindia/)
assert.match(ranked[1]!.url, /yahoo/)

const retryPlan = planFinanceGapDirectedRetries([
  'segment_margin',
  'net_debt',
  'operating_cash_flow',
])
assert.deepEqual(retryPlan.map((item) => item.field), [
  'segment_margin',
  'net_debt',
  'operating_cash_flow',
])
assert.match(retryPlan[2]!.targets.join(' '), /cash-flow statement/i)

function emptyField(key: FinanceLiveField['key']): FinanceLiveField {
  return { key, status: 'not_retrieved', value: null, period: null, source: null }
}
let pack: FinanceLivePack = {
  mode: 'verdict',
  entity: cleanmax.entity,
  as_of: '2026-08-04T00:00:00.000Z',
  source_notes: ['fixture'],
  fields: [
    emptyField('revenue'), emptyField('ebitda_or_op'), emptyField('pat'),
    emptyField('market_cap'), emptyField('net_debt'), emptyField('shares_outstanding'),
    emptyField('ocf_fcf'),
  ],
  raw_evidence: cleanmax.evidence,
  search_queries: ['fixture replay'],
  gaps: [],
}
pack = attachFinanceFactsToPack(pack, extractFinanceFacts(cleanmax.evidence, {
  entity: cleanmax.entity,
  message: cleanmax.message,
}), 'verdict')
pack.fields = pack.fields.map((field) => field.key === 'market_cap'
  ? { ...field, status: 'filled', value: '₹15,826 crore', source: 'fixture' }
  : field)
pack = attachFinanceCalcsToPack(pack)
const forward = buildFinanceForwardValuationForPack(pack, cleanmax.message)
assert.ok(forward)
assert.deepEqual(forward.scenarios.map((scenario) => scenario.name), ['bear', 'base', 'bull'])
assert.ok(forward.scenarios[0]!.equity_value_crore < forward.scenarios[1]!.equity_value_crore)
assert.ok(forward.scenarios[2]!.equity_value_crore > forward.scenarios[1]!.equity_value_crore)
assert.equal(forward.eligible, false)
assert.ok(forward.missing.includes('verified comparable-company observations'))

const peerEvidence = [
  'Peer: Example Infra One; EV/EBITDA: 12.0x; period: FY27E; as_of: 2026-08-04; source: https://finance.yahoo.com/quote/ONE',
  'Comparable: Example Infra Two; EV/EBITDA=14.0×; period=FY27E; as-of=2026-08-04; source=https://www.nseindia.com/quote-equity?symbol=TWO',
].join('\n')
const peers = extractVerifiedFinanceComparables(peerEvidence)
assert.equal(peers.length, 2)
const packWithPeers = { ...pack, raw_evidence: `${pack.raw_evidence}\n${peerEvidence}` }
const forwardWithPeers = buildFinanceForwardValuationForPack(packWithPeers, cleanmax.message)
assert.equal(forwardWithPeers?.eligible, true)
assert.equal(forwardWithPeers?.peer_median_ev_ebitda, 13)

console.log('finance-implementation-1-service-audit: ok')
