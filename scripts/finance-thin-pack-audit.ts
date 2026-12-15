/**
 * PR4 thin-pack + status-line audit (offline).
 * Run: node --import tsx scripts/finance-thin-pack-audit.ts
 */

import assert from 'node:assert/strict'
import {
  isFinancePackThinForAsk,
  buildFinanceThinPackShapeBlock,
  financePackHasUsableQuote,
  thinPackExplorerTokenCap,
  packChipSummary,
  buildFinanceLivePackStub,
  buildFinanceModeOutputShapeBlock,
} from '@/lib/agents/finance-domain'
import type { FinanceLivePack } from '@/lib/agents/finance-domain'
import {
  encodeTurnStreamStatusLine,
  extractLatestTurnStreamStatus,
  stripTurnStreamStatusLines,
  sanitizeTurnStreamText,
  TURN_STATUS_PREFIX,
} from '@/lib/exploration/turn-stream'

function withFields(
  pack: FinanceLivePack,
  fields: FinanceLivePack['fields']
): FinanceLivePack {
  return { ...pack, fields }
}

const empty = buildFinanceLivePackStub({
  mode: 'verdict',
  entity: 'ITC Limited',
  rawEvidence: '',
})

const decision = 'Should I accumulate ITC here or wait?'
assert(isFinancePackThinForAsk(empty, decision), 'empty pack thin for decision')
assert(isFinancePackThinForAsk(null, decision), 'null pack thin')

const thinBlock = buildFinanceThinPackShapeBlock(empty, decision)
assert(thinBlock && /THIN PACK/i.test(thinBlock), 'thin shape block')
assert(/cannot give a precise/i.test(thinBlock!), 'must refuse precise call')

const quoted = withFields(empty, [
  {
    key: 'last_price',
    status: 'filled',
    value: '₹287',
    period: 'spot',
    source: 'market',
  },
  {
    key: 'revenue',
    status: 'not_retrieved',
    value: null,
    period: null,
    source: null,
  },
  {
    key: 'ebitda_or_op',
    status: 'not_retrieved',
    value: null,
    period: null,
    source: null,
  },
  {
    key: 'pat',
    status: 'not_retrieved',
    value: null,
    period: null,
    source: null,
  },
])
assert(financePackHasUsableQuote(quoted), 'market quote usable')
assert(isFinancePackThinForAsk(quoted, decision), 'quote without P&L still thin for decision')

const full = withFields(quoted, [
  ...quoted.fields.filter((f) => f.key === 'last_price'),
  {
    key: 'revenue',
    status: 'filled',
    value: '₹19,000 crore',
    period: 'Q1 FY27',
    source: 'disclosure',
  },
  {
    key: 'pat',
    status: 'filled',
    value: '₹5,000 crore',
    period: 'Q1 FY27',
    source: 'disclosure',
  },
  {
    key: 'ebitda_or_op',
    status: 'filled',
    value: '₹6,000 crore',
    period: 'Q1 FY27',
    source: 'disclosure',
  },
])
assert(!isFinancePackThinForAsk(full, decision), 'full pack not thin')
assert.equal(buildFinanceThinPackShapeBlock(full, decision), null)

const modeShape = buildFinanceModeOutputShapeBlock('verdict', {
  message: decision,
  pack: empty,
})
assert(/THIN PACK/i.test(modeShape), 'mode shape prefers thin')

assert.equal(thinPackExplorerTokenCap(4500), 1400)
assert(/Quote ✗/.test(packChipSummary(empty)), 'chip quote miss')
assert(/Quote ✓/.test(packChipSummary(full)), 'chip quote hit')
assert(/Results ✓/.test(packChipSummary(full)), 'chip results hit')

const line = encodeTurnStreamStatusLine({
  v: 1,
  label: 'Checking current information…',
  step: 'results',
})
assert(line.startsWith(TURN_STATUS_PREFIX), 'status prefix')
assert(
  extractLatestTurnStreamStatus(`${line}hello`) ===
    'Checking current information…',
  'extract status'
)
assert.equal(stripTurnStreamStatusLines(`${line}hello`).trim(), 'hello')
assert.equal(
  sanitizeTurnStreamText(`${line}Visible prose`).trim(),
  'Visible prose'
)

console.log('finance-thin-pack-audit: ok')
