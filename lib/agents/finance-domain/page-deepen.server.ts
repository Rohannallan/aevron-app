/**
 * Server-only IR page/PDF deepen — must never be re-exported from the client barrel.
 * Callers: split-finance-search, results multipass, scripts.
 *
 * Node deps (pdf-parse, canvas via vision) live only here + pdf-ir-extract.
 */

import type { SearchResult } from '@/app/agents/explorer-types'
import {
  FINANCE_PAGE_FETCH_MAX,
  FINANCE_PAGE_FETCH_TIMEOUT_MS,
  FINANCE_PAGE_FETCH_MAX_CHARS,
  FINANCE_PDF_FETCH_TIMEOUT_MS,
  FINANCE_PDF_FETCH_MAX_CHARS,
  isFinancePageUrlAllowed,
  selectFinanceUrlsForDeepen,
  stripHtmlToPlainText,
  formatPageFetchEvidenceBlock,
  type EvidencePageFetchResult,
} from './page-fetch'
import { looksLikePdfUrl } from './pdf-url'
import { extractFinanceIrPdfText } from './pdf-ir-extract'
import {
  selectFinanceIrHubUrls,
  discoverPdfUrlsFromIrHubs,
} from './ir-hub-discover'

async function extractPdfFromResponse(
  url: string,
  finalUrl: string,
  contentType: string | null,
  body: ArrayBuffer
): Promise<EvidencePageFetchResult> {
  try {
    const parsed = await extractFinanceIrPdfText(body, {
      maxChars: FINANCE_PDF_FETCH_MAX_CHARS,
      allowVision: true,
    })
    if (!parsed.ok || !parsed.text.trim()) {
      return {
        ok: false,
        url: finalUrl,
        title: null,
        text: '',
        content_type: contentType || 'application/pdf',
        error: parsed.error ?? 'pdf_extract_failed',
        extract_kind: parsed.source === 'pdf-vision' ? 'pdf-vision' : 'pdf',
      }
    }
    const kind = parsed.source === 'pdf-vision' ? 'pdf-vision' : 'pdf'
    const title =
      kind === 'pdf-vision'
        ? `PDF IR vision (${parsed.pages || '?'} pages)`
        : `PDF IR (${parsed.pages || '?'} pages)`
    const text = `PDF IR (${finalUrl})\n${title}\n\n${parsed.text}`
    return {
      ok: true,
      url: finalUrl,
      title,
      text: text.slice(0, FINANCE_PDF_FETCH_MAX_CHARS + 200),
      content_type: contentType || 'application/pdf',
      extract_kind: kind,
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'pdf_extract_throw'
    return {
      ok: false,
      url: finalUrl || url,
      title: null,
      text: '',
      content_type: contentType || 'application/pdf',
      error: msg.slice(0, 120),
      extract_kind: 'pdf',
    }
  }
}

/**
 * Fetch one allowlisted page (HTML or PDF IR with text/vision extract).
 */
export async function fetchEvidencePage(
  urlString: string,
  opts?: { timeoutMs?: number; maxChars?: number }
): Promise<EvidencePageFetchResult> {
  const expectPdf = looksLikePdfUrl(urlString)
  const timeoutMs =
    opts?.timeoutMs ??
    (expectPdf ? FINANCE_PDF_FETCH_TIMEOUT_MS : FINANCE_PAGE_FETCH_TIMEOUT_MS)
  const maxChars = opts?.maxChars ?? FINANCE_PAGE_FETCH_MAX_CHARS

  if (!isFinancePageUrlAllowed(urlString)) {
    return {
      ok: false,
      url: urlString,
      title: null,
      text: '',
      content_type: null,
      error: 'url_not_allowlisted',
    }
  }

  try {
    const res = await fetch(urlString, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AEVRON-Finance/1.0)',
        Accept: expectPdf
          ? 'application/pdf,application/octet-stream;q=0.9,*/*;q=0.8'
          : 'text/html,application/xhtml+xml,application/pdf;q=0.9,text/plain;q=0.8,*/*;q=0.7',
      },
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'follow',
    })
    if (!res.ok) {
      return {
        ok: false,
        url: urlString,
        title: null,
        text: '',
        content_type: res.headers.get('content-type'),
        error: `http_${res.status}`,
      }
    }

    const contentType = (res.headers.get('content-type') ?? '').toLowerCase()
    const finalUrl = res.url || urlString

    if (!isFinancePageUrlAllowed(finalUrl)) {
      return {
        ok: false,
        url: finalUrl,
        title: null,
        text: '',
        content_type: contentType,
        error: 'redirect_not_allowlisted',
      }
    }

    const isPdf =
      contentType.includes('application/pdf') ||
      looksLikePdfUrl(finalUrl, contentType) ||
      looksLikePdfUrl(urlString, contentType)

    if (isPdf) {
      if (process.env.FINANCE_PDF_IR === '0') {
        return {
          ok: false,
          url: finalUrl,
          title: null,
          text: '',
          content_type: contentType || 'application/pdf',
          error: 'pdf_disabled',
          extract_kind: 'pdf',
        }
      }
      const body = await res.arrayBuffer()
      return extractPdfFromResponse(urlString, finalUrl, contentType, body)
    }

    const html = await res.text()
    const { title, text } = stripHtmlToPlainText(html, maxChars)
    if (!text || text.length < 40) {
      return {
        ok: false,
        url: finalUrl,
        title,
        text: '',
        content_type: contentType,
        error: 'html_empty',
        extract_kind: 'html',
      }
    }
    return {
      ok: true,
      url: finalUrl,
      title,
      text,
      content_type: contentType || 'text/html',
      extract_kind: 'html',
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'fetch_failed'
    return {
      ok: false,
      url: urlString,
      title: null,
      text: '',
      content_type: null,
      error: msg.slice(0, 120),
    }
  }
}

/**
 * Fetch top allowlisted URLs (HTML + PDF IR). Crawls IR hubs for PDF anchors.
 */
export async function deepenFinanceSearchWithPages(input: {
  results: SearchResult[]
  evidence: string
  shouldDeepen: boolean
  maxPages?: number
  message?: string
}): Promise<{
  evidence: string
  fetched: number
  urls: string[]
  pages: EvidencePageFetchResult[]
  pdf_fetched: number
  hub_pdfs: number
  hub_attempts: Array<{ url: string; ok: boolean; error?: string }>
}> {
  if (process.env.FINANCE_PAGE_FETCH === '0' || !input.shouldDeepen) {
    return {
      evidence: input.evidence,
      fetched: 0,
      urls: [],
      pages: [],
      pdf_fetched: 0,
      hub_pdfs: 0,
      hub_attempts: [],
    }
  }

  const maxPages = input.maxPages ?? FINANCE_PAGE_FETCH_MAX
  const urls = selectFinanceUrlsForDeepen(input.results, maxPages)
  const seen = new Set(urls.map((u) => u.replace(/\/$/, '').toLowerCase()))

  let hubPdfs = 0
  const hubAttempts: Array<{ url: string; ok: boolean; error?: string }> = []
  if (process.env.FINANCE_IR_HUB !== '0') {
    try {
      const hubs = selectFinanceIrHubUrls(input.results, {
        message: input.message,
        max: 2,
      })
      if (hubs.length > 0) {
        const discovered = await discoverPdfUrlsFromIrHubs({
          hubUrls: hubs,
          message: input.message,
          maxPdfs: 2,
          onAttempt: (attempt) => hubAttempts.push(attempt),
        })
        for (const d of discovered) {
          const key = d.url.replace(/\/$/, '').toLowerCase()
          if (seen.has(key)) continue
          seen.add(key)
          urls.push(d.url)
          hubPdfs += 1
          if (urls.length >= maxPages + 2) break
        }
        console.log(
          `[finance-page-fetch] hub_crawl hubs=${hubs.length} pdfs_added=${hubPdfs}`
        )
      }
    } catch (err) {
      console.error('[finance-page-fetch] hub discover failed:', err)
    }
  }

  if (urls.length === 0) {
    return {
      evidence: input.evidence,
      fetched: 0,
      urls: [],
      pages: [],
      pdf_fetched: 0,
      hub_pdfs: 0,
      hub_attempts: hubAttempts,
    }
  }

  console.log(`[finance-page-fetch] deepen urls=${urls.length} ${urls.join(' | ')}`)

  const pages: EvidencePageFetchResult[] = []
  for (const url of urls) {
    const page = await fetchEvidencePage(url)
    pages.push(page)
    console.log(
      `[finance-page-fetch] url=${url} ok=${page.ok} kind=${page.extract_kind ?? '-'} chars=${page.text.length} err=${page.error ?? '-'}`
    )
  }

  const block = formatPageFetchEvidenceBlock(pages)
  const fetched = pages.filter((p) => p.ok).length
  const pdf_fetched = pages.filter(
    (p) => p.ok && (p.extract_kind === 'pdf' || p.extract_kind === 'pdf-vision')
  ).length
  if (!block) {
    return {
      evidence: input.evidence,
      fetched: 0,
      urls,
      pages,
      pdf_fetched: 0,
      hub_pdfs: hubPdfs,
      hub_attempts: hubAttempts,
    }
  }

  const evidence = input.evidence.trim()
    ? `${input.evidence.trim()}\n\n${block}`
    : block

  return { evidence, fetched, urls, pages, pdf_fetched, hub_pdfs: hubPdfs, hub_attempts: hubAttempts }
}
