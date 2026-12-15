/** Domain vocabulary extraction + Layer 2 overlap scoring. */

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of', 'as',
  'is', 'are', 'was', 'were', 'be', 'been', 'been', 'i', 'you', 'we', 'they', 'it',
  'this', 'that', 'these', 'those', 'with', 'from', 'by', 'not', 'no', 'yes',
  'my', 'your', 'our', 'their', 'his', 'her', 'its', 'me', 'him', 'them', 'us',
  'do', 'does', 'did', 'have', 'has', 'had', 'will', 'would', 'could', 'should',
  'can', 'may', 'might', 'must', 'about', 'into', 'over', 'after', 'before',
  'than', 'then', 'so', 'if', 'when', 'what', 'which', 'who', 'how', 'why',
  'just', 'also', 'very', 'more', 'most', 'some', 'any', 'all', 'each', 'other',
  'than', 'too', 'out', 'up', 'down', 'off', 'again', 'further', 'once',
])

/** Cap on cumulative thread domain_terms (established vocab kept first on merge). */
export const MAX_DOMAIN_TERMS = 100

/**
 * Per-capture contribution when merging into a thread's cumulative domain_terms.
 * Not used for classification-time capture_terms (those stay at MAX_DOMAIN_TERMS).
 */
export const THREAD_DOMAIN_TERMS_PER_CAPTURE = 15

export function extractDomainTerms(text: string, limit = MAX_DOMAIN_TERMS): string[] {
  const counts = new Map<string, number>()
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s\-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)

  for (const raw of tokens) {
    const t = raw.replace(/^-+|-+$/g, '')
    if (t.length < 3) continue
    if (STOPWORDS.has(t)) continue
    if (/^\d+$/.test(t)) continue
    counts.set(t, (counts.get(t) ?? 0) + 1)
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([term]) => term)
}

export function mergeDomainTerms(
  existing: string[],
  incoming: string[],
  limit = MAX_DOMAIN_TERMS
): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  // Established vocabulary first — later captures fill remaining slots, not evict.
  for (const term of [...existing, ...incoming]) {
    const t = term.toLowerCase().trim()
    if (!t || seen.has(t)) continue
    seen.add(t)
    out.push(t)
    if (out.length >= limit) break
  }
  return out
}

/** Jaccard-like overlap in [0, 1]; also returns matched terms for override UI. */
export function vocabularyOverlapScore(
  captureTerms: string[],
  threadTerms: string[]
): { score: number; matchedTerms: string[] } {
  if (!captureTerms.length || !threadTerms.length) {
    return { score: 0, matchedTerms: [] }
  }
  const threadSet = new Set(threadTerms.map((t) => t.toLowerCase()))
  const matched = captureTerms.filter((t) => threadSet.has(t.toLowerCase()))
  const union = new Set([
    ...captureTerms.map((t) => t.toLowerCase()),
    ...threadTerms.map((t) => t.toLowerCase()),
  ])
  const score = matched.length / Math.max(union.size, 1)
  // Boost when absolute matches exist even if union is large
  const precision = matched.length / captureTerms.length
  const blended = 0.5 * score + 0.5 * precision
  return { score: Math.min(1, blended), matchedTerms: matched.slice(0, 12) }
}
