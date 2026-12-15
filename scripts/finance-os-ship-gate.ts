/**
 * Finance OS full-stack ship gate — P0 through P2 offline acceptance.
 * Run: node --import tsx scripts/finance-os-ship-gate.ts
 */

import assert from 'node:assert/strict'
import {
  extractFinanceFacts,
  attachFinanceFactsToPack,
  attachFinanceCalcsToPack,
  buildFinanceLivePackStub,
  extractFinanceLiveFields,
  runFinanceCompletenessPass,
  runFinanceValidationGates,
  buildFinanceClaimLedger,
  enforceFinanceClaimLedgerContract,
  applyFinanceOutputGate,
  buildFinanceOsInjection,
  resolveFinanceCompanyTemplate,
  buildFinanceHypothesisTable,
  runFinanceAdversarialVerifier,
  filterFinanceGraphConnections,
  adjudicateFinanceContradictions,
  formatFinanceEvidenceStrengthChip,
  buildSharedFinanceHonestyBlocks,
} from '@/lib/agents/finance-domain'

// ── Fixtures ──────────────────────────────────────────────────────────────

const CLEANMAX = `
Clean Max Enviro Energy Solutions Q1 FY27 consolidated results.
Revenue from Operations ₹832 crore ₹402 crore
Adjusted EBITDA ₹494 crore ₹284 crore
Reported PAT (consolidated) ₹55 crore
Standalone PAT ₹350 crore
Board approved NCD issuance of ₹2,500 crore to fund the execution pipeline.
OCF approximately −₹30 crore Q1 FY27.
RE Services revenue ₹120 crore
Free cash flow ₹15 crore
`

const INFOSYS = `
Infosys Q1 results. Operating margin 21.1%.
Operating profit $1,072 million. Revenue $4,500 million.
FCF $800 million this quarter.
`

function packFrom(evidence: string, entity: string, message: string) {
  const stub = buildFinanceLivePackStub({
    mode: 'company',
    entity,
    rawEvidence: evidence,
  })
  const { fields } = extractFinanceLiveFields(evidence, 'company', {
    entityHint: entity,
    valuationAsk: true,
  })
  const facts = extractFinanceFacts(evidence, { entity, message })
  let pack = attachFinanceFactsToPack({ ...stub, fields }, facts, 'company')
  pack = attachFinanceCalcsToPack(pack)
  pack = runFinanceCompletenessPass(pack, { message, mode: 'company' }).pack
  return pack
}

// ── CleanMax ──────────────────────────────────────────────────────────────

const cleanMsg = 'CleanMax Q1 margins and NCD impact?'
const cleanPack = packFrom(CLEANMAX, 'Clean Max', cleanMsg)

// Facts stage A
const rev = cleanPack.facts?.find((f) => f.metric === 'revenue' && f.value === 832)
assert(rev, 'A1: revenue 832 fact')
const ncd = cleanPack.facts?.find((f) => f.metric === 'ncd_facility')
assert.equal(ncd?.corporate_action_status, 'board_approved', 'A2: NCD board_approved')
assert.notEqual(ncd?.corporate_action_status, 'issued', 'A3: NCD not issued')

// Completeness recovers OCF and segments / FCF
const ocf = cleanPack.fields.find((f) => f.key === 'ocf_fcf')
assert(ocf?.status === 'filled', 'P0.5: ocf_fcf filled after completeness')
assert(!/missing/i.test(String(ocf?.value)), 'P0.5: ocf value present')
const mix = cleanPack.fields.find((f) => f.key === 'business_mix')
assert(
  mix?.status === 'filled' || (cleanPack.facts ?? []).some((f) => f.segment === 'RE Services'),
  'P0.5: segment recovered'
)

// Calcs Stage B
const dpp = cleanPack.calcs?.find((c) => c.metric === 'ebitda_margin_delta_pp')
assert(dpp && dpp.result != null, 'B1: Δpp computed')
assert(Math.abs(Math.abs(dpp!.result!) - 11.2) < 2, 'B2: Δpp ~11')

// Validation gates
const val = runFinanceValidationGates(cleanPack, cleanMsg)
assert(
  val.violations.some((v) => v.code === 'corporate_action_unissued_debt'),
  'P0.4: NCD validation'
)
assert(
  val.notes.some((n) => /if fully issued/i.test(n)),
  'P0.4: scenario wording note'
)

// Claim ledger
const claims = buildFinanceClaimLedger(cleanPack)
assert(claims.some((c) => c.metric === 'ncd_facility' && c.claim_type === 'scenario'), 'P0.6: NCD scenario row')
const badNcd =
  'NCD adds ₹2,500 crore to net debt and increases leverage now.'
const led = enforceFinanceClaimLedgerContract({ text: badNcd, pack: cleanPack })
assert(led.rewritten, 'P0.6: NCD debt rewritten')
assert(!/adds ₹2,500 crore to net debt/i.test(led.text), 'P0.6: bad debt claim gone')

// Post-write full gate
const gated = applyFinanceOutputGate({
  text: 'EBITDA margin compressed by ~25pp. The board NCD adds ₹2500 crore to net debt.',
  message: cleanMsg,
  pack: cleanPack,
})
assert(gated.rewritten, 'gate rewrites bad CleanMax body')
assert(!/25\s*pp/i.test(gated.rewrittenText) || /11/.test(gated.rewrittenText), 'pp fixed or stripped')

// OS injection present
const os = buildFinanceOsInjection({ message: cleanMsg, pack: cleanPack })
assert(/FACT LEDGER/i.test(os.block) && /CALC LEDGER/i.test(os.block), 'P0.7: OS injects ledgers')
assert(/CLAIM LEDGER/i.test(os.block), 'P0.7: claim ledger inject')
assert(/COMPANY TEMPLATE/i.test(os.block), 'P1.1: template inject')

const tpl = resolveFinanceCompanyTemplate(cleanMsg, cleanPack)
assert.equal(tpl.id, 'infra_renewables', 'P1.1: CleanMax → infra')

const hyps = buildFinanceHypothesisTable(cleanPack)
assert(hyps.some((h) => h.id === 'H_segment_mix'), 'P1.2: segment hypothesis')
assert(
  !hyps.some((h) => /unresolved mystery/i.test(h.evidence) && h.status === 'supported'),
  'P1.2: no free unresolved when segments exist'
)

// Evidence chip
assert(/Verified/i.test(formatFinanceEvidenceStrengthChip(cleanPack)), 'P1.3 chip')

// Contradictions (scope stand+consol)
const contr = adjudicateFinanceContradictions(cleanPack)
assert(contr.some((c) => c.code === 'scope'), 'P1.5: scope adjudication')

// Verifier blocks bad TA without quote on empty
const thinStub = buildFinanceLivePackStub({
  mode: 'technical',
  entity: 'ITC',
  rawEvidence: '',
})
const vTa = runFinanceAdversarialVerifier({
  text: 'Accumulate near support ₹420 with invalidation at ₹400.',
  message: 'ITC support levels?',
  pack: thinStub,
})
assert(
  vTa.findings.some((f) => f.code === 'ta_without_quote') || vTa.verdict !== 'pass',
  'P2: TA without quote fails verifier'
)

// Graph suppress
const kept = filterFinanceGraphConnections(
  [
    { label: 'Tesla', reason: 'cool EV company' },
    { label: 'another solar EPC peer', reason: 'peer valuation competitive risk' },
  ],
  { entity: 'Clean Max', message: cleanMsg, evidenceSnippet: CLEANMAX }
)
assert(
  !kept.some((k) => /Tesla/i.test(k.label)),
  'P2: Tesla decorative suppressed'
)

// Shared honesty stack includes OS
const honesty = buildSharedFinanceHonestyBlocks({
  message: cleanMsg,
  pack: cleanPack,
  evidence: CLEANMAX,
})
assert(/FACT LEDGER|CLAIM LEDGER/i.test(honesty), 'honesty includes OS ledgers')

// ── Infosys USD ───────────────────────────────────────────────────────────

const infoMsg = 'Infosys operating profit and cash?'
const infoPack = packFrom(INFOSYS, 'Infosys', infoMsg)
const usd = infoPack.facts?.find((f) => f.currency === 'USD')
assert(usd, 'Infosys keeps USD fact')
const ebitdaField = infoPack.fields.find((f) => f.key === 'ebitda_or_op')
if (ebitdaField?.status === 'filled') {
  assert(
    !/107\.2|₹107/i.test(String(ebitdaField.value)),
    'never ₹107.2 Cr from $1072m'
  )
}

// Completeness: cash language present — ocf should fill when possible
const cash = infoPack.fields.find((f) => f.key === 'ocf_fcf')
const falseCashBody =
  'Operating cash flow and FCF remain missing and not available for Infosys this quarter.'
if (cash?.status === 'filled') {
  const gatedCash = applyFinanceOutputGate({
    text: falseCashBody,
    message: infoMsg,
    pack: infoPack,
  })
  assert(
    !/remain missing and not available/i.test(gatedCash.rewrittenText) ||
      gatedCash.violations.some((v) => v.code === 'false_cash_gap'),
    'Infosys FCF in pack cannot leave cash-missing narrative unscathed'
  )
}

// ── ITC no quote ──────────────────────────────────────────────────────────

const itcPack = buildFinanceLivePackStub({
  mode: 'technical',
  entity: 'ITC',
  rawEvidence: 'ITC listed on NSE. No live print in this pack.',
})
const itcGate = applyFinanceOutputGate({
  text: 'Accumulate ITC in the ₹420–440 band with support at ₹410.',
  message: 'Should I accumulate ITC here?',
  pack: itcPack,
})
assert(
  itcGate.rewritten ||
    itcGate.violations.some(
      (v) =>
        v.code === 'price_levels_without_quote' ||
        v.code === 'ta_without_quote' ||
        v.code === 'decision_without_framework'
    ),
  'ITC no-quote: no free accumulate band'
)

console.log('finance-os-ship-gate: ok')
