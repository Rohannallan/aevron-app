/**
 * Offline audit — Infosys-feedback integrity (USD→crore, margin conflict, P/B, cash).
 */
import assert from 'node:assert/strict'
import {
  applyFinanceOutputGate,
  enforceFinanceIntegrityContract,
  parseMoneyCrore,
} from '@/lib/agents/finance-domain'
import type { FinanceLiveField, FinanceLivePack } from '@/lib/agents/finance-domain/types'

function field(
  key: FinanceLiveField['key'],
  value: string,
  status: FinanceLiveField['status'] = 'filled',
  source: FinanceLiveField['source'] = 'web_search',
  period?: string
): FinanceLiveField {
  return { key, value, status, source, period: period ?? null }
}

function pack(fields: FinanceLiveField[], evidence = ''): FinanceLivePack {
  return {
    entity: 'Infosys Limited',
    mode: 'fundamental',
    as_of: new Date().toISOString(),
    fields,
    gaps: [],
    raw_evidence: evidence,
    search_queries: [],
    source_notes: [],
  }
}

const ask =
  'Infosys reported Q1 FY27 revenue of ₹48,211 crore, net profit of ₹7,769 crore and a 21.1% operating margin.'

// USD must not parse as INR crore
assert.equal(parseMoneyCrore('$1,072 million operating profit'), null, 'USD million → null')
assert.equal(parseMoneyCrore('USD 1072 mn'), null, 'USD mn → null')
assert.equal(parseMoneyCrore('₹10,163 crore'), 10163, 'INR crore ok')
assert.equal(parseMoneyCrore('operating profit of $1,072 million (₹10,163 crore)'), 10163, 'prefer ₹ in mixed')

// Margin vs bad EBITDA
{
  const prose = `
Infosys reported a 21.1% operating margin.
EBITDA ≈ ₹107.2 crore on revenue of ₹48,211 crore → EBITDA margin ≈ 0.2%.
`
  const r = enforceFinanceIntegrityContract({ text: prose, message: ask, pack: pack([]) })
  assert(r.violations.some((v) => v.code === 'margin_unit_conflict'), 'margin/unit conflict')
  assert(/INTEGRITY:/i.test(r.text), 'integrity line')
  assert(!/₹107\.2/.test(r.text) || /not ₹107/i.test(r.text), 'bad ebitda not left as authority')
}

// False cash gap
{
  const withFcf = pack(
    [field('ocf_fcf', 'FCF ₹9,051 crore (116.4% of PAT)', 'filled', 'web_search', 'Q1 FY27')],
    'Free cash flow: ₹9,051 crore. FCF conversion: 116.4% of net profit.'
  )
  const r = enforceFinanceIntegrityContract({
    text: 'OCF was not retrieved and the cash bridge remains open.',
    message: ask,
    pack: withFcf,
  })
  assert(r.violations.some((v) => v.code === 'false_cash_gap'), 'false cash gap')
  assert(/Cash generation was retrieved/i.test(r.text), 'cash present line')
}

// Absurd P/B
{
  const withMcap = pack(
    [field('market_cap', '₹4,57,650 crore', 'filled', 'web_search')],
    'equity attributable to shareholders ₹91,107 crore at June 30, 2026'
  )
  const r = enforceFinanceIntegrityContract({
    text: 'The P/B ratio of 193.85× looks stretched.',
    message: ask,
    pack: withMcap,
  })
  assert(r.violations.some((v) => v.code === 'absurd_pb_ratio'), 'absurd P/B')
  assert(/P\/B ≈ 5/i.test(r.text) || /INTEGRITY: Stated P\/B/i.test(r.text), 'P/B rewritten')
}

// Full gate: Infosys-style bad upside + margin conflict
{
  const gated = applyFinanceOutputGate({
    text: `
21.1% operating margin. EBITDA of ₹107.2 crore on revenue ₹48,211 crore (≈0.2% margin).
Analyst target ₹1,448 represents around 11% upside from ₹1,168.
OCF was not retrieved.
P/B 193.85×.
`,
    message: ask,
    pack: pack(
      [
        field('ocf_fcf', 'FCF ₹9,051 crore', 'filled'),
        field('market_cap', '₹457650 crore', 'filled'),
        field('last_price', '₹1168', 'filled', 'market'),
      ],
      'equity attributable ₹91,107 crore'
    ),
  })
  assert(gated.rewritten, 'gate rewrites Infosys failure prose')
  assert(
    gated.violations.some((v) =>
      ['margin_unit_conflict', 'false_cash_gap', 'absurd_pb_ratio', 'target_upside_mismatch'].includes(
        v.code
      )
    ),
    'infosys codes present'
  )
}

console.log('finance-integrity-audit: ok')
