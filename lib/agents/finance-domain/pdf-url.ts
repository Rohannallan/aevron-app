/**
 * Browser-safe PDF URL helpers (no Node, no pdf-parse).
 * Used by page-fetch scoring and IR hub HTML link discovery.
 */

/** True when URL or content-type looks like PDF. */
export function looksLikePdfUrl(url: string, contentType?: string | null): boolean {
  if (contentType && /application\/pdf/i.test(contentType)) return true
  try {
    const u = new URL(url)
    return /\.pdf($|\?)/i.test(u.pathname) || /\.pdf($|\?)/i.test(url)
  } catch {
    return /\.pdf($|\?)/i.test(url)
  }
}
