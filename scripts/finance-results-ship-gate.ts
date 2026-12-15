/**
 * R5 — finance results retrieval ship gate.
 * Runs R0–R3 audits + Fix permanent gate subset checks.
 *
 * Run: node --import tsx scripts/finance-results-ship-gate.ts
 */

import { spawnSync } from 'node:child_process'
import {
  enforceFinanceClaimContract,
  buildFinanceDeterministicHeader,
  extractFinanceLiveFields,
  applyListingRegistryToFields,
  applyUserStatedPriceToFields,
  listingMetaForAlias,
  buildFinanceLivePackStub,
  financePackHasResultsFigures,
  applyFinanceOutputGate,
  type FinanceLivePack,
} from '../lib/agents/finance-domain'

const scripts = [
  'scripts/finance-results-r0-audit.ts',
  'scripts/finance-results-r1-audit.ts',
  'scripts/finance-results-r2-audit.ts',
  'scripts/finance-results-r3-audit.ts',
]

function assert(cond: boolean, name: string): void {
  if (!cond) throw new Error(`FAIL: ${name}`)
  console.log(`PASS: ${name}`)
}

console.log('=== FINANCE RESULTS SHIP GATE ===\n')

let failed = 0
for (const script of scripts) {
  console.log(`\n>>> ${script}`)
  const r = spawnSync(process.execPath, ['--import', 'tsx', script], {
    cwd: process.cwd(),
    encoding: 'utf8',
    env: process.env,
  })
  if (r.stdout) process.stdout.write(r.stdout)
  if (r.stderr) process.stderr.write(r.stderr)
  if (r.status !== 0) {
    console.error(`\nFAILED: ${script} (exit ${r.status})`)
    failed++
    process.exit(r.status ?? 1)
  }
}

// Cleanmax golden acceptance (offline)
const ask = 'At ₹1,350 is Cleanmax Enviro stretched vs FY28 EBITDA?'
const evidence = `
Clean Max Enviro Energy Solutions Q1 FY27 results (CNBC/PTI):
Revenue of Rs 832 crore. Adj. EBITDA of Rs 494 crore. PAT of Rs 55 crore.
NSE: CLEANMAX
`
let { fields } = extractFinanceLiveFields(`${ask}\n\n${evidence}`, 'company', {
  valuationAsk: true,
  entityHint: 'Clean Max Enviro Energy Solutions',
})
fields = applyListingRegistryToFields(fields, listingMetaForAlias('cleanmax'))
fields = applyUserStatedPriceToFields(fields, ask)
const pack: FinanceLivePack = {
  ...buildFinanceLivePackStub({
    mode: 'company',
    entity: 'Clean Max Enviro Energy Solutions',
    rawEvidence: evidence,
  }),
  fields,
  gaps: fields.filter((f) => f.status === 'not_retrieved').map((f) => f.key),
}

assert(financePackHasResultsFigures(pack), 'Cleanmax: pack has Q1 P&L figures')
const header = buildFinanceDeterministicHeader({ message: ask, pack })
assert(/LISTED/i.test(header) && /CLEANMAX/i.test(header), 'Cleanmax: listed header')
assert(/Results:\s*filled/i.test(header) && /832/.test(header), 'Cleanmax: Results filled with 832')

const absence = `Q1 doesn’t appear publicly filed or indexed yet — go to BSE.`
const thin = {
  ...pack,
  fields: pack.fields.map((f) =>
    f.key === 'revenue' || f.key === 'ebitda_or_op' || f.key === 'pat'
      ? { ...f, status: 'not_retrieved' as const, value: null }
      : f
  ),
}
const gated = applyFinanceOutputGate({ text: absence, message: ask, pack: thin })
assert(!gated.ok, 'Cleanmax thin: false absence fails gate')
assert(!/publicly filed|go to BSE/i.test(gated.gatedText), 'Cleanmax: no not-filed / BSE homework')
assert(!/CORRECTION \(finance output gate/i.test(gated.gatedText), 'Cleanmax: no user-facing CORRECTION')
assert(/RESULTS MISS/i.test(gated.gatedText) || /not_retrieved/i.test(gated.gatedText), 'Cleanmax: typed miss')

const contract = enforceFinanceClaimContract({
  text: 'EV/EBITDA is 12x and peers like Greenko trade at 6–8x.',
  message: ask,
  pack,
})
assert(
  contract.violations.some((v) => v.code === 'invented_ev_multiple' || v.code === 'invented_peer_multiple'),
  'Cleanmax: still refuse invented multiples'
)

console.log('\n=== RESULTS SHIP GATE GREEN ===')
process.exit(failed > 0 ? 1 : 0)
