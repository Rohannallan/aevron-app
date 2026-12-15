/**
 * IR hub PDF discovery + thin PDF residual audit (offline).
 * Run: node --import tsx scripts/finance-ir-hub-vision-audit.ts
 */

import assert from 'node:assert/strict'
import {
  extractPdfLinksFromHtml,
  resolveHrefAgainstBase,
  scoreIrDiscoveredPdf,
  selectDiscoveredPdfsFromHtml,
  selectFinanceIrHubUrls,
  looksLikePdfUrl,
} from '@/lib/agents/finance-domain'
import { extractFinanceIrPdfText } from '@/lib/agents/finance-domain/pdf-ir-extract'
import type { SearchResult } from '@/app/agents/explorer-types'

// Relative PDF resolution
const base = 'https://www.cleanmax.com/investors/'
assert.equal(
  resolveHrefAgainstBase('../docs/Q1-FY27-presentation.pdf', base),
  'https://www.cleanmax.com/docs/Q1-FY27-presentation.pdf'
)

const hubHtml = `
<html><body>
  <a href="/files/Code-of-Conduct.pdf">Code of Conduct</a>
  <a href="/files/Q1-FY27-Results-Presentation.pdf">Q1 FY27 Investor Presentation</a>
  <a href="https://ir.cleanmax.com/Q1FY27-earnings.pdf">Earnings deck</a>
  <a href="https://evil.example/steal.pdf">bad</a>
  <a href="#anchor">skip</a>
</body></html>
`

const links = extractPdfLinksFromHtml(hubHtml, 'https://www.cleanmax.com/investors')
assert(links.length >= 2, 'extract pdf anchors')
assert(
  links.every((l) => looksLikePdfUrl(l.url) && !/evil\.example/i.test(l.url)),
  'block bad host'
)
assert(
  links.some((l) => /presentation/i.test(l.url) || /presentation/i.test(l.label)),
  'presentation present'
)

const picked = selectDiscoveredPdfsFromHtml(hubHtml, 'https://www.cleanmax.com/investors', {
  message: 'CleanMax Q1 FY27 results analysis margins',
  max: 2,
})
assert(picked.length >= 1, 'select at least one presentation pdf')
assert(
  /presentation|earnings/i.test(picked[0]!.url + ' ' + picked[0]!.label),
  'top pick is results deck not code of conduct'
)
assert(
  scoreIrDiscoveredPdf({
    url: 'https://www.cleanmax.com/files/Q1-FY27-Results-Presentation.pdf',
    label: 'Q1 FY27 Investor Presentation',
    message: 'CleanMax Q1 FY27',
  }) >
    scoreIrDiscoveredPdf({
      url: 'https://www.cleanmax.com/files/Code-of-Conduct.pdf',
      label: 'Code of Conduct',
      message: 'CleanMax Q1 FY27',
    }),
  'presentation scores above code of conduct'
)

// Hub selection prefers IR + seeds CleanMax known hubs
const results: SearchResult[] = [
  {
    title: 'CleanMax Q1 article',
    url: 'https://www.livemint.com/market/cleanmax-q1/story.html',
    excerpt: 'revenue',
  },
  {
    title: 'CleanMax investors',
    url: 'https://www.cleanmax.com/investors',
    excerpt: 'IR',
  },
]
const hubs = selectFinanceIrHubUrls(results, {
  message: 'CleanMax Q1 FY27 results analysis',
  max: 3,
})
assert(hubs.some((u) => /cleanmax/i.test(u)), 'cleanmax hub selected')
assert(hubs.every((u) => /^https:/i.test(u)), 'https only')

async function main() {
  // Thin empty PDF fails without inventing — vision off to avoid API
  process.env.FINANCE_PDF_VISION = '0'
  try {
    const empty = await extractFinanceIrPdfText(Buffer.alloc(0), { allowVision: false })
    assert(!empty.ok && empty.error === 'pdf_empty', 'empty pdf')
  } finally {
    delete process.env.FINANCE_PDF_VISION
  }

  console.log('finance-ir-hub-vision-audit: ok')
  console.log('  hubs=', hubs.join(' | '))
  console.log('  top pdf=', picked[0]?.url)
}

void main()
