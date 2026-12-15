/**
 * IR hub discover — open investor HTML pages, extract PDF presentation links,
 * so deepen is not limited to Magenta snippet URLs.
 */

import type { SearchResult } from '@/app/agents/explorer-types'
import {
  isFinancePageUrlAllowed,
  scoreFinanceEvidenceUrl,
} from './page-fetch'
import { looksLikePdfUrl } from './pdf-url'
import { resolveFinanceEntity } from './multi-pass-search'

export const FINANCE_IR_HUB_MAX = 2
export const FINANCE_IR_PDF_DISCOVER_MAX = 2
export const FINANCE_IR_HUB_TIMEOUT_MS = 6_000

/** Registry hubs when search omits IR index pages (https, allowlisted hosts only). */
const KNOWN_IR_HUBS: Record<string, string[]> = {
  cleanmax: [
    'https://www.cleanmax.com/investors',
    'https://www.cleanmax.com/investor-relations',
    'https://ir.cleanmax.com/',
  ],
  infosys: [
    'https://www.infosys.com/investors/reports-filings/quarterly-results.html',
  ],
  itc: ['https://www.itcportal.com/about-itc/shareholder-value.aspx'],
  tcs: ['https://www.tcs.com/investor-relations'],
  wipro: ['https://www.wipro.com/investors/'],
  reliance: ['https://www.ril.com/InvestorRelations.aspx'],
  hdfc: ['https://www.hdfcbank.com/personal/about-us/investor-relations'],
  dixon: ['https://www.dixoninfo.com/investor-relations'],
}

export type DiscoveredPdfLink = {
  url: string
  label: string
  score: number
  hub: string
}

/** Resolve relative href against hub base URL. */
export function resolveHrefAgainstBase(href: string, baseUrl: string): string | null {
  const h = (href ?? '').trim().replace(/&amp;/gi, '&')
  if (!h || h.startsWith('#') || h.toLowerCase().startsWith('javascript:')) return null
  try {
    return new URL(h, baseUrl).href
  } catch {
    return null
  }
}

/**
 * Extract candidate PDF URLs + nearby anchor labels from IR HTML.
 */
export function extractPdfLinksFromHtml(
  html: string,
  baseUrl: string
): { url: string; label: string }[] {
  const out: { url: string; label: string }[] = []
  const seen = new Set<string>()

  // <a href="...pdf...">label</a>
  const aRe =
    /<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi
  let m: RegExpExecArray | null
  while ((m = aRe.exec(html)) !== null) {
    const resolved = resolveHrefAgainstBase(m[1], baseUrl)
    if (!resolved || !looksLikePdfUrl(resolved)) continue
    if (!isFinancePageUrlAllowed(resolved)) continue
    const key = resolved.replace(/\/$/, '').toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const label = m[2]
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160)
    out.push({ url: resolved, label })
  }

  // bare href="/path/file.pdf" without capturing label again
  const hrefRe = /\bhref\s*=\s*["']([^"']+\.pdf(?:\?[^"']*)?)["']/gi
  while ((m = hrefRe.exec(html)) !== null) {
    const resolved = resolveHrefAgainstBase(m[1], baseUrl)
    if (!resolved || !looksLikePdfUrl(resolved)) continue
    if (!isFinancePageUrlAllowed(resolved)) continue
    const key = resolved.replace(/\/$/, '').toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push({ url: resolved, label: '' })
  }

  return out
}

/** Score a PDF link found on an IR hub (period/presentation language boosts). */
export function scoreIrDiscoveredPdf(link: {
  url: string
  label: string
  message?: string
}): number {
  const base = scoreFinanceEvidenceUrl(link.url, link.label)
  if (base <= 0) return 0
  let score = base
  const blob = `${link.label} ${link.url}`.toLowerCase()
  const msg = (link.message ?? '').toLowerCase()

  if (/\b(presentation|investor|results|earnings|quarterly|unaudited|shareholder)\b/i.test(blob)) {
    score += 8
  }
  if (/\b(q[1-4]|fy\s*\d{2,4})\b/i.test(blob)) score += 6
  // Period alignment with user ask
  const qfy = msg.match(/\bq([1-4])\s*fy?\s*(\d{2,4})?\b/i)
  if (qfy && new RegExp(`q\\s*${qfy[1]}`, 'i').test(blob)) score += 10
  if (qfy?.[2] && blob.includes(qfy[2].slice(-2))) score += 4
  // Prefer decks over AGM proxies / policies
  if (/\b(policy|code\s+of\s+conduct|postal|ballot|proxy)\b/i.test(blob)) score -= 20
  return score
}

/**
 * HTML IR hubs to crawl for PDF anchors — search hits first, then known hubs.
 */
export function selectFinanceIrHubUrls(
  results: SearchResult[],
  opts?: { message?: string; max?: number }
): string[] {
  const max = opts?.max ?? FINANCE_IR_HUB_MAX
  const scored: { url: string; score: number }[] = []

  for (const r of results) {
    const url = (r.url ?? '').trim()
    if (!url || looksLikePdfUrl(url)) continue
    const s = scoreFinanceEvidenceUrl(url, r.title ?? '')
    if (s < 75) continue
    try {
      const u = new URL(url)
      const path = u.pathname.toLowerCase()
      const host = u.hostname.toLowerCase()
      // News articles are not IR indexes — crawling them for PDF anchors is noise
      if (
        /livemint|moneycontrol|economictimes|reuters|bloomberg|business-standard|cnbctv18|cnbc\.com|yahoo|trendlyne/i.test(
          host
        )
      ) {
        continue
      }
      const irish =
        /^(ir|investors?)\./i.test(host) ||
        /\/(investor|financial|quarterly|press-release|earnings|ir\/)/i.test(path) ||
        /cleanmax|infosys|itcportal|tcs\.com|wipro|ril\.com|dixon|bseindia|nseindia/i.test(
          host
        )
      if (!irish && s < 92) continue
      scored.push({ url, score: s + (irish ? 15 : 0) })
    } catch {
      continue
    }
  }

  // Known hub seeds from entity alias
  if (opts?.message) {
    const ent = resolveFinanceEntity(opts.message)
    const key = ent.aliasKey?.toLowerCase()
    if (key && KNOWN_IR_HUBS[key]) {
      for (const hub of KNOWN_IR_HUBS[key]!) {
        if (!isFinancePageUrlAllowed(hub)) continue
        scored.push({ url: hub, score: 90 })
      }
    }
  }

  scored.sort((a, b) => b.score - a.score)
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

/**
 * Pick top PDF targets from HTML, scored for period + presentation cues.
 */
export function selectDiscoveredPdfsFromHtml(
  html: string,
  hubUrl: string,
  opts?: { message?: string; max?: number }
): DiscoveredPdfLink[] {
  const max = opts?.max ?? FINANCE_IR_PDF_DISCOVER_MAX
  const links = extractPdfLinksFromHtml(html, hubUrl)
  const scored: DiscoveredPdfLink[] = links
    .map((l) => ({
      url: l.url,
      label: l.label,
      hub: hubUrl,
      score: scoreIrDiscoveredPdf({
        url: l.url,
        label: l.label,
        message: opts?.message,
      }),
    }))
    .filter((l) => l.score > 0)
    .sort((a, b) => b.score - a.score)

  const seen = new Set<string>()
  const out: DiscoveredPdfLink[] = []
  for (const l of scored) {
    const key = l.url.replace(/\/$/, '').toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(l)
    if (out.length >= max) break
  }
  return out
}

/**
 * Fetch hub HTML and return ranked PDF URLs.
 */
export async function discoverPdfUrlsFromIrHubs(input: {
  hubUrls: string[]
  message?: string
  maxPdfs?: number
  timeoutMs?: number
  onAttempt?: (attempt: { url: string; ok: boolean; error?: string }) => void
}): Promise<DiscoveredPdfLink[]> {
  if (process.env.FINANCE_IR_HUB === '0') return []
  const maxPdfs = input.maxPdfs ?? FINANCE_IR_PDF_DISCOVER_MAX
  const timeoutMs = input.timeoutMs ?? FINANCE_IR_HUB_TIMEOUT_MS
  const all: DiscoveredPdfLink[] = []

  for (const hub of input.hubUrls) {
    if (!isFinancePageUrlAllowed(hub)) continue
    try {
      const res = await fetch(hub, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; AEVRON-Finance/1.0)',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        },
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'follow',
      })
      if (!res.ok) {
        input.onAttempt?.({ url: hub, ok: false, error: `http_${res.status}` })
        console.log(`[finance-ir-hub] hub=${hub} http_${res.status}`)
        continue
      }
      const finalUrl = res.url || hub
      if (!isFinancePageUrlAllowed(finalUrl)) continue
      const html = await res.text()
      input.onAttempt?.({ url: finalUrl, ok: true })
      const pdfs = selectDiscoveredPdfsFromHtml(html, finalUrl, {
        message: input.message,
        max: maxPdfs,
      })
      console.log(
        `[finance-ir-hub] hub=${hub} pdf_links=${pdfs.length} top=${pdfs[0]?.url ?? '-'}`
      )
      all.push(...pdfs)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'hub_fetch_failed'
      input.onAttempt?.({ url: hub, ok: false, error: msg.slice(0, 120) })
      console.log(`[finance-ir-hub] hub=${hub} err=${msg.slice(0, 80)}`)
    }
  }

  all.sort((a, b) => b.score - a.score)
  const seen = new Set<string>()
  const out: DiscoveredPdfLink[] = []
  for (const l of all) {
    const key = l.url.replace(/\/$/, '').toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(l)
    if (out.length >= maxPdfs) break
  }
  return out
}
