/**
 * Offline audit — ITC-feedback decision/TA structure gates.
 */
import assert from 'node:assert/strict'
import {
  applyFinanceOutputGate,
  enforceFinanceDecisionStructureContract,
} from '@/lib/agents/finance-domain'
import type { FinanceLivePack, FinanceLiveField } from '@/lib/agents/finance-domain/types'

function field(
  key: FinanceLiveField['key'],
  value: string,
  status: FinanceLiveField['status'] = 'filled',
  source: FinanceLiveField['source'] = 'market',
  period?: string
): FinanceLiveField {
  return { key, value, status, source, period: period ?? null }
}

function pack(fields: FinanceLiveField[], evidence = ''): FinanceLivePack {
  return {
    entity: 'ITC Limited',
    mode: 'verdict',
    as_of: new Date().toISOString(),
    fields,
    gaps: [],
    raw_evidence: evidence,
    search_queries: [],
    source_notes: [],
  }
}

const ask =
  'Tell me about the fundamental analysis of ITC: what is the technical analysis, what is the current price, and should I buy it or let go? At what price?'

// (a) Precise levels without independent quote
{
  const thin = pack([field('listing_status', 'listed NSE:ITC', 'filled', 'registry')])
  const prose = `
Hold existing / accumulate in stages between ₹280–320. Do not chase above ₹380.
Invalidation level — Exit thesis review if stock breaks below ₹270 on heavy volume.
`
  const r = enforceFinanceDecisionStructureContract({ text: prose, message: ask, pack: thin })
  assert(r.violations.some((v) => v.code === 'price_levels_without_quote'), 'a: price levels blocked')
  assert(/PRICE LEVELS REFUSED/i.test(r.text), 'a: refusal line present')
  assert(!/₹280–320/.test(r.text), 'a: entry band stripped')
}

// (b) Fake TA from 52w range
{
  const r = enforceFinanceDecisionStructureContract({
    text: '52-week range: ₹275 – ₹427. Support zone: ₹275–290 has held as a floor in the past year.',
    message: ask,
    pack: pack([]),
  })
  assert(r.violations.some((v) => v.code === 'fake_ta_from_range'), 'b: fake TA blocked')
  assert(/TECHNICAL STRUCTURE NOT ESTABLISHED/i.test(r.text), 'b: TA refusal')
}

// Midpoint arithmetic
{
  const r = enforceFinanceDecisionStructureContract({
    text: '52-week range: ₹275 – ₹427. Key resistance: ₹380–₹400 zone (midpoint of the annual range).',
    message: ask,
    pack: pack([]),
  })
  assert(
    r.violations.some((v) => v.code === 'range_midpoint_mismatch' || v.code === 'fake_ta_from_range'),
    'midpoint or fake-TA caught'
  )
}

// (d) TipRanks upside mismatch
{
  const withQuote = pack([
    field('listing_status', 'listed NSE:ITC', 'filled', 'registry'),
    field('last_price', '₹287 (yahoo ITC.NS)', 'filled', 'market'),
  ])
  const r = enforceFinanceDecisionStructureContract({
    text: 'TipRanks consensus price target: ₹464 (11%+ upside from the current apparent trading level), rated Outperform.',
    message: ask,
    pack: withQuote,
  })
  assert(r.violations.some((v) => v.code === 'target_upside_mismatch'), 'd: upside mismatch')
  assert(/~62% upside|recomputed/i.test(r.text), 'd: recomputed upside')
}

// (e) Stale next proof point
{
  const withQ1 = pack(
    [field('revenue', '₹48211 Cr', 'filled', 'web_search', 'Q1 FY27')],
    'Infosys reported Q1 FY27 — wait, ITC Q1 FY27 results published July 31, 2026'
  )
  // entity.period already Q1 FY27 on pack()
  const r = enforceFinanceDecisionStructureContract({
    text: 'Next proof point — Q1 FY27 results — watch cigarette volume growth.',
    message: ask,
    pack: withQ1,
  })
  assert(r.violations.some((v) => v.code === 'stale_proof_point'), 'e: stale proof point')
  assert(/PROOF POINT STALE/i.test(r.text), 'e: stale refusal')
}

// Full gate path still runs
{
  const thin = pack([field('listing_status', 'listed NSE:ITC', 'filled', 'registry')])
  const gated = applyFinanceOutputGate({
    text: 'Accumulate between ₹280–320. TipRanks target ₹464 with 11% upside at ₹287.',
    message: ask,
    pack: thin,
  })
  assert(!gated.ok || gated.rewritten, 'gate rewrites ITC-style prose')
  assert(
    gated.violations.some((v) =>
      ['price_levels_without_quote', 'target_upside_mismatch'].includes(v.code)
    ),
    'gate surfaces structure codes'
  )
}

console.log('finance-decision-structure-audit: ok')
