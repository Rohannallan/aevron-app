/**
 * Explorer `fetch_page` tool (Phase 5 / Decision 13).
 *
 * Client-executed: Sonnet requests a specific URL (usually after web_search);
 * we HTTP-fetch server-side, strip to plain text, truncate to a fixed budget,
 * and return a tool_result. Failures are soft — never crash the turn.
 *
 * Reuses finance-domain's HTML→text strip (pure, no Node-only deps, no finance
 * host allowlist). Explorer may fetch any publicly routable https URL from
 * search — subject only to SSRF guards + content/timeout limits.
 */

import { stripHtmlToPlainText } from '@/lib/agents/finance-domain/page-fetch'

/**
 * ~3000 tokens of English ≈ 12k characters at the common ~4 chars/token rule of
 * thumb. Decision 13 requires an explicit fixed budget so a single primary-source
 * open cannot flood the tool loop / next model call with unbounded page text.
 * Truncation is character-based (no tokenizer at this layer); comment the
 * approximation so a later retune doesn't look like a magic number.
 */
export const FETCH_PAGE_MAX_CHARS = 12_000
export const FETCH_PAGE_TIMEOUT_MS = 8_000
/** Reject response bodies larger than this before full buffering. */
const FETCH_PAGE_MAX_BYTES = 1_500_000

export const FETCH_PAGE_TOOL = {
  name: 'fetch_page' as const,
  description:
    'Fetch and read the full content of a specific URL when a search result excerpt/title alone is not enough to verify a claim. Use this to open a primary source, not to browse broadly — you should already have a specific URL from a prior web_search call.',
  input_schema: {
    type: 'object' as const,
    properties: {
      url: {
        type: 'string' as const,
        description: 'The full https URL to fetch (from a prior web_search result).',
      },
    },
    required: ['url'],
  },
}

export type FetchPageToolResult = { content: string; is_error: boolean }

/** Sync SSRF guard — no DNS. Blocks localhost / private IP literals. */
function isSafePublicFetchHostname(hostname: string): boolean {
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

function fail(reason: string, url?: string): FetchPageToolResult {
  const where = url ? ` url=${url}` : ''
  return {
    content: `fetch_page failed: ${reason}.${where} Continue without this page content.`,
    is_error: true,
  }
}

/**
 * Executes a `fetch_page` tool_use. Always returns a tool_result shape —
 * unreachable URL, non-HTML, timeout, paywall/blocks, etc. never throw.
 */
export async function executeFetchPageTool(input: unknown): Promise<FetchPageToolResult> {
  if (typeof input !== 'object' || input === null) {
    return fail('invalid tool input (expected {url})')
  }
  const rawUrl = (input as { url?: unknown }).url
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return fail('missing url')
  }
  const urlString = rawUrl.trim()

  let parsed: URL
  try {
    parsed = new URL(urlString)
  } catch {
    return fail('invalid url', urlString)
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return fail(`unsupported protocol ${parsed.protocol}`, urlString)
  }
  // Prefer https for primary sources; http is allowed when search returns it
  // but we still apply the same private-host guards.
  if (!isSafePublicFetchHostname(parsed.hostname)) {
    return fail('url blocked (private or local host)', urlString)
  }

  try {
    const res = await fetch(urlString, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AEVRON-Explorer/1.0)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
      },
      signal: AbortSignal.timeout(FETCH_PAGE_TIMEOUT_MS),
      redirect: 'follow',
    })

    const finalUrl = res.url || urlString
    let finalHost: string
    try {
      finalHost = new URL(finalUrl).hostname
    } catch {
      return fail('redirect target unparseable', finalUrl)
    }
    if (!isSafePublicFetchHostname(finalHost)) {
      return fail('redirect blocked (private or local host)', finalUrl)
    }

    if (res.status === 401 || res.status === 402 || res.status === 403) {
      return fail(`access blocked (http_${res.status} — paywall/robots/auth)`, finalUrl)
    }
    if (!res.ok) {
      return fail(`unreachable (http_${res.status})`, finalUrl)
    }

    const contentType = (res.headers.get('content-type') ?? '').toLowerCase()
    const contentLength = res.headers.get('content-length')
    if (contentLength && Number(contentLength) > FETCH_PAGE_MAX_BYTES) {
      return fail('response too large', finalUrl)
    }

    // PDF / binary: not what Decision 13's HTML path covers — soft-fail.
    if (
      contentType.includes('application/pdf') ||
      contentType.includes('application/octet-stream') ||
      contentType.startsWith('image/') ||
      contentType.startsWith('audio/') ||
      contentType.startsWith('video/')
    ) {
      return fail(`non-html content type (${contentType || 'unknown'})`, finalUrl)
    }

    // Read as text with a hard byte ceiling (aborts oversize HTML).
    const buf = await res.arrayBuffer()
    if (buf.byteLength > FETCH_PAGE_MAX_BYTES) {
      return fail('response too large', finalUrl)
    }
    const body = new TextDecoder('utf-8', { fatal: false }).decode(buf)

    // Non-HTML text/plain is still usable; wrap as-is under the same cap.
    let text: string
    let title: string | null = null
    if (contentType.includes('text/plain') && !contentType.includes('html')) {
      text = body.slice(0, FETCH_PAGE_MAX_CHARS)
    } else {
      const stripped = stripHtmlToPlainText(body, FETCH_PAGE_MAX_CHARS)
      title = stripped.title
      text = stripped.text
    }

    if (!text || text.trim().length < 40) {
      return fail('empty or unreadable page body (possible paywall/challenge page)', finalUrl)
    }

    // Explicit truncation metadata for logs / model judgment.
    const truncated = text.length >= FETCH_PAGE_MAX_CHARS
    const header = [
      `Fetched: ${finalUrl}`,
      title ? `Title: ${title}` : null,
      `chars=${text.length}${truncated ? ` (truncated to max ${FETCH_PAGE_MAX_CHARS} ≈ 3000 tokens)` : ''}`,
    ]
      .filter(Boolean)
      .join('\n')

    return {
      content: `${header}\n\n${text}`,
      is_error: false,
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'fetch_failed'
    const isTimeout = /timeout|aborted|TimeoutError/i.test(msg)
    return fail(isTimeout ? `timeout after ${FETCH_PAGE_TIMEOUT_MS}ms` : msg.slice(0, 120), urlString)
  }
}
