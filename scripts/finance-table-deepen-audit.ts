/**
 * Tables-first deepen trigger audit.
 * Run: node --import tsx scripts/finance-table-deepen-audit.ts
 */

import assert from 'node:assert/strict'
import {
  assessFinanceTableGaps,
  formatFinanceTablesFirstRule,
  financeEvidenceHasResultsCue,
} from '@/lib/agents/finance-domain'

const HEADLINE_ONLY = `
Clean Max Q1 FY27: Revenue from Operations ₹832 crore, Adjusted EBITDA ₹494 crore, PAT ₹55 crore.
Sources say growth was strong.
`

const WITH_TABLES = `
Clean Max Q1 FY27: Revenue ₹832 crore, Adjusted EBITDA ₹494 crore.
PAT attributable to owners ₹48.52 crore. Non-controlling interests ₹6.66 crore.
RE Power Sales 76.4% 83.7%. RE Services 8.7% 11.2%.
Power Sales revenue ₹528 crore. Net debt ₹11,809 crore.
Finance costs ₹254.7 crore. Depreciation ₹114.6 crore.
403 MW Power Sales commissioned.
`

const msg = 'CleanMax Q1 FY27 results analysis margins and PAT?'

assert(financeEvidenceHasResultsCue(HEADLINE_ONLY), 'headline has P&L cues')
const thin = assessFinanceTableGaps(HEADLINE_ONLY, { message: msg })
assert(thin.hasHeadlinePnL, 'headline_pnl')
assert(thin.needsTableDeepen, 'headline-only MUST trigger table deepen')
assert(thin.gaps.includes('nci_pat_bridge'), 'nci gap')
assert(thin.gaps.includes('segment_margin') || thin.gaps.includes('net_debt'), 'table gaps')

const fat = assessFinanceTableGaps(WITH_TABLES, { message: msg })
assert(fat.hasHeadlinePnL, 'fat has pnl')
assert(!fat.needsTableDeepen || fat.gaps.length < 2, 'tables present → no forced deepen')

const nonResults = assessFinanceTableGaps(HEADLINE_ONLY, {
  message: 'What is CleanMax share price today?',
})
assert(!nonResults.needsTableDeepen, 'price ask must not force table deepen')

const rule = formatFinanceTablesFirstRule(thin)
assert(/TABLES-FIRST/i.test(rule) && /missing/i.test(rule), 'rule mentions missing')

console.log('finance-table-deepen-audit: ok')
console.log('  thin gaps:', thin.gaps.join(', '))
console.log('  fat gaps:', fat.gaps.join(', '))
