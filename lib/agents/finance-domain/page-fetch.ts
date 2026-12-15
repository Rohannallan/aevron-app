/**
 * Allowlisted URL scoring / HTML strip helpers for finance deepen.
 *
 * Intentionally free of Node-only deps (no pdf-parse / canvas / dns).
 * Actual HTTP fetch + PDF extract live in page-deepen.server.ts only —
 * that module must never be re-exported from the client-reachable barrel.
 */

import type { SearchResult } from '@/app/agents/explorer-types'
import { looksLikePdfUrl } from './pdf-url'

export const FINANCE_PAGE_FETCH_MAX = 2
export const FINANCE_PAGE_FETCH_TIMEOUT_MS = 5_000
export const FINANCE_PAGE_FETCH_MAX_CHARS = 24_000
export const FINANCE_PDF_FETCH_TIMEOUT_MS = 12_000
export const FINANCE_PDF_FETCH_MAX_CHARS = 48_000

/** Host suffixes we will HTTP-get (plus IR subdomain / IR path heuristics). */
const ALLOWED_HOST_SUFFIXES = [
  'moneycontrol.com',
  'screener.in',
  'economictimes.indiatimes.com',
  'reuters.com',
  'bloomberg.com',
  'livemint.com',
  'business-standard.com',
  'thehindubusinessline.com',
  'cnbc.com',
  'cnbctv18.com',
  'nseindia.com',
  'bseindia.com',
  'finance.yahoo.com',
  'yahoo.com',
  'itcportal.com',
  'infosys.com',
  'tcs.com',
  'hdfcbank.com',
  'wipro.com',
  'reliance.com',
  'ril.com',
  'sbicard.com',
  'sbi.co.in',
  'cleanmax.com',
  'trendlyne.com',
  'marketscreener.com',
  'businesswire.com',
  'prnewswire.com',
  'globenewswire.com',
]

const IR_PATH_RE =
  /\/(investor(?:s|-relations)?|financial(?:s|-results)?|quarterly-results|press-release|earnings|annual-report|ir\/)/i

export type EvidencePageFetchResult = {
  ok: boolean
  url: string
  title: string | null
  text: string
  content_type: string | null
  error?: string
  /** html | pdf | pdf-vision when extract succeeded */
  extract_kind?: 'html' | 'pdf' | 'pdf-vision'
}

function hostMatchesSuffix(hostname: string, suffix: string): boolean {
  const h = hostname.toLowerCase()
  const s = suffix.toLowerCase()
  return h === s || h.endsWith(`.${s}`)
}

/** Sync SSRF guard — no DNS. Blocks localhost / private IP literals. */
export function isSafeFinanceFetchHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (!host || host === 'localhost' || host.endsWith('.localhost')) return false
  if (host === '0.0.0.0' || host === '::' || host === '::1') return false

  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    const parts = host.split('.').map(Number)
    if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false
    const [a, b] = parts
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return false
    }
  }

  if (host.includes(':')) {
    if (host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80')) {
      return false
    }
  }

  return true
}

export function isFinancePageUrlAllowed(urlString: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(urlString)
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:') return false
  const host = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (!isSafeFinanceFetchHostname(host)) return false

  if (ALLOWED_HOST_SUFFIXES.some((s) => hostMatchesSuffix(host, s))) return true

  if (/^(ir|investors?|shareholders?)\./i.test(host)) return true
  if (IR_PATH_RE.test(parsed.pathname)) return true

  return false
}

/** Higher = prefer for deepen. 0 = skip. */
export function scoreFinanceEvidenceUrl(urlString: string, title = ''): number {
  if (!isFinancePageUrlAllowed(urlString)) return 0
  let parsed: URL
  try {
    parsed = new URL(urlString)
  } catch {
    return 0
  }
  const host = parsed.hostname.toLowerCase()
  const path = parsed.pathname.toLowerCase()
  const blob = `${title} ${path}`
  let score = 40
  const isPdf = looksLikePdfUrl(urlString) || /\bpdf\b/i.test(blob)
  const isIrHost =
    /^(ir|investors?)\./i.test(host) ||
    IR_PATH_RE.test(path) ||
    hostMatchesSuffix(host, 'cleanmax.com') ||
    hostMatchesSuffix(host, 'bseindia.com') ||
    hostMatchesSuffix(host, 'nseindia.com')

  if (hostMatchesSuffix(host, 'nseindia.com') || hostMatchesSuffix(host, 'bseindia.com')) {
    score = 95
  } else if (
    hostMatchesSuffix(host, 'moneycontrol.com') ||
    hostMatchesSuffix(host, 'screener.in')
  ) {
    score = 90
  } else if (
    hostMatchesSuffix(host, 'economictimes.indiatimes.com') ||
    hostMatchesSuffix(host, 'reuters.com') ||
    hostMatchesSuffix(host, 'bloomberg.com')
  ) {
    score = 85
  } else if (
    hostMatchesSuffix(host, 'livemint.com') ||
    hostMatchesSuffix(host, 'business-standard.com') ||
    hostMatchesSuffix(host, 'cnbctv18.com') ||
    hostMatchesSuffix(host, 'cnbc.com')
  ) {
    score = 80
  } else if (isIrHost) {
    score = 92
  } else if (
    hostMatchesSuffix(host, 'itcportal.com') ||
    hostMatchesSuffix(host, 'infosys.com') ||
    hostMatchesSuffix(host, 'tcs.com') ||
    hostMatchesSuffix(host, 'wipro.com') ||
    hostMatchesSuffix(host, 'hdfcbank.com')
  ) {
    score = 88
  } else if (
    hostMatchesSuffix(host, 'finance.yahoo.com') ||
    hostMatchesSuffix(host, 'trendlyne.com')
  ) {
    score = 70
  }

  if (/\b(results|earnings|quarterly|press\s*release|q[1-4]|presentation|shareholder|investor|earnings\s*call)\b/i.test(blob)) {
    score += 12
  }
  if (/\b(segment|EBITDA\s+margin|non[-\s]?controlling|net\s+debt)\b/i.test(blob)) {
    score += 6
  }
  if (/\b(share\s*price|quote|stock)\b/i.test(blob)) score += 4

  if (isPdf) {
    if (
      isIrHost ||
      /\b(presentation|results|earnings|quarterly|investor|update|unaudited)\b/i.test(blob)
    ) {
      score = Math.max(score, 97)
    } else {
      score -= 8
    }
  }

  return score
}

export function selectFinanceUrlsForDeepen(
  results: SearchResult[],
  max = FINANCE_PAGE_FETCH_MAX
): string[] {
  const scored = results
    .map((r) => ({
      url: (r.url ?? '').trim(),
      score: scoreFinanceEvidenceUrl(r.url ?? '', r.title ?? ''),
    }))
    .filter((x) => x.url && x.score > 0)
    .sort((a, b) => b.score - a.score)

  const seen = new Set<string>()
  const out: string[] = []
  for (const item of scored) {
    const key = item.url.replace(/\/$/, '').toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item.url)
    if (out.length >= max) break
  }
  return out
}

export function stripHtmlToPlainText(html: string, maxChars = FINANCE_PAGE_FETCH_MAX_CHARS): {
  title: string | null
  text: string
} {
  let title: string | null = null
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  if (titleMatch) {
    title = titleMatch[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() || null
  }
  const og = html.match(
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
  )
  if (og?.[1]?.trim()) title = og[1].trim()

  const plain = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, ' ')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, ' ')
    .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, ' ')
    .replace(/<(nav|footer|header)\b[^<]*(?:(?!<\/\1>)<[^<]*)*<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#39;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim()

  const body = plain.slice(0, maxChars)
  const text = title ? `Title: ${title}\n\n${body}` : body
  return { title, text: text.slice(0, maxChars) }
}

export function formatPageFetchEvidenceBlock(pages: EvidencePageFetchResult[]): string {
  const okPages = pages.filter((p) => p.ok && p.text.trim())
  if (okPages.length === 0) return ''
  return okPages
    .map((p, i) => {
      const kind =
        p.extract_kind === 'pdf-vision'
          ? 'PDF-VISION'
          : p.extract_kind === 'pdf'
            ? 'PDF'
            : 'HTML'
      const head = `PAGE FETCH (${i + 1}/${okPages.length}) [${kind}]: ${p.url}${
        p.title ? ` — ${p.title}` : ''
      }`
      return `${head}\n${p.text.trim()}`
    })
    .join('\n\n')
}

/**
 * True when env allows deepen and callers report remaining gaps.
 */
export function shouldRunFinancePageDeepen(input: {
  shouldDeepen: boolean
  results: SearchResult[]
}): boolean {
  if (process.env.FINANCE_PAGE_FETCH === '0') return false
  if (!input.shouldDeepen) return false
  return selectFinanceUrlsForDeepen(input.results, 1).length > 0
}
