/**
 * PR3 page-fetch deepen audit (offline).
 * Run: node --import tsx scripts/finance-page-fetch-audit.ts
 */

import assert from 'node:assert/strict'
import {
  isFinancePageUrlAllowed,
  scoreFinanceEvidenceUrl,
  selectFinanceUrlsForDeepen,
  stripHtmlToPlainText,
  formatPageFetchEvidenceBlock,
  shouldRunFinancePageDeepen,
} from '@/lib/agents/finance-domain'
import { deepenFinanceSearchWithPages } from '@/lib/agents/finance-domain/page-deepen.server'
import type { SearchResult } from '@/app/agents/explorer-types'

assert(
  isFinancePageUrlAllowed('https://www.moneycontrol.com/news/business/earnings/infosys-q1.html'),
  'moneycontrol allowed'
)
assert(
  isFinancePageUrlAllowed('https://www.nseindia.com/get-quotes/equity?symbol=INFY'),
  'nse allowed'
)
assert(
  isFinancePageUrlAllowed('https://www.infosys.com/investors/reports-filings/quarterly-results.html'),
  'infosys IR path allowed'
)
assert(
  isFinancePageUrlAllowed('https://ir.cleanmax.com/results'),
  'ir subdomain pattern'
)
assert(!isFinancePageUrlAllowed('https://evil.example/steal'), 'random host blocked')
assert(!isFinancePageUrlAllowed('http://127.0.0.1/admin'), 'http + localhost blocked')
assert(!isFinancePageUrlAllowed('https://127.0.0.1/admin'), 'https localhost IP blocked')
assert(!isFinancePageUrlAllowed('http://www.moneycontrol.com/x'), 'http (non-https) blocked')

const mc = scoreFinanceEvidenceUrl(
  'https://www.moneycontrol.com/news/business/earnings/infy-q1-results.html',
  'Infosys Q1 results revenue PAT'
)
const yahoo = scoreFinanceEvidenceUrl('https://finance.yahoo.com/quote/INFY.NS', 'INFY quote')
assert(mc > yahoo, 'results page ranks above yahoo quote')
assert(mc >= 90, 'moneycontrol results score high')

const results: SearchResult[] = [
  {
    title: 'Random blog',
    url: 'https://random-blog.example/post',
    excerpt: 'noop',
  },
  {
    title: 'Infosys Q1 FY26 results',
    url: 'https://www.moneycontrol.com/news/business/earnings/infosys.html',
    excerpt: 'revenue',
  },
  {
    title: 'INFY quote',
    url: 'https://finance.yahoo.com/quote/INFY.NS/',
    excerpt: 'price',
  },
  {
    title: 'Duplicate',
    url: 'https://www.moneycontrol.com/news/business/earnings/infosys.html/',
    excerpt: 'dup',
  },
]
const picked = selectFinanceUrlsForDeepen(results, 2)
assert.equal(picked.length, 2, 'select top 2 allowlisted')
assert(/moneycontrol/i.test(picked[0]), 'moneycontrol first')
assert(!picked.some((u) => /random-blog/i.test(u)), 'blocked host excluded')

const stripped = stripHtmlToPlainText(
  `<html><head><title>ITC Q1</title></head><body><script>evil()</script><p>Revenue ₹19,000 crore PAT ₹5,000 crore</p></body></html>`
)
assert(/ITC Q1/i.test(stripped.title ?? ''), 'title extracted')
assert(/Revenue/i.test(stripped.text), 'body kept')
assert(!/evil/i.test(stripped.text), 'script stripped')

const block = formatPageFetchEvidenceBlock([
  {
    ok: true,
    url: 'https://www.moneycontrol.com/x',
    title: 'T',
    text: 'Revenue ₹100 crore EBITDA ₹40 crore PAT ₹20 crore',
    content_type: 'text/html',
  },
  {
    ok: false,
    url: 'https://bad',
    title: null,
    text: '',
    content_type: null,
    error: 'nope',
  },
])
assert(/PAGE FETCH \(1\/1\)/i.test(block), 'format ok pages only')
assert(!/bad/i.test(block), 'failed fetch omitted')

assert(
  shouldRunFinancePageDeepen({ shouldDeepen: true, results }),
  'deepen when gaps + urls'
)
assert(
  !shouldRunFinancePageDeepen({ shouldDeepen: false, results }),
  'no deepen when caller says no'
)

const prev = process.env.FINANCE_PAGE_FETCH
process.env.FINANCE_PAGE_FETCH = '0'
assert(
  !shouldRunFinancePageDeepen({ shouldDeepen: true, results }),
  'env kill switch'
)
if (prev === undefined) delete process.env.FINANCE_PAGE_FETCH
else process.env.FINANCE_PAGE_FETCH = prev

async function main() {
  const skipped = await deepenFinanceSearchWithPages({
    results,
    evidence: 'thin',
    shouldDeepen: false,
  })
  assert.equal(skipped.fetched, 0, 'skip when shouldDeepen false')
  assert.equal(skipped.evidence, 'thin')
  assert.equal(skipped.hub_pdfs ?? 0, 0, 'no hub when skipped')
  console.log('finance-page-fetch-audit: ok')
}

void main()
