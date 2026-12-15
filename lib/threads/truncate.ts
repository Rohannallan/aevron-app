/**
 * Truncate without cutting mid-word or mid-clause.
 * Fix 3 originally lived only on live_question in synthesis.ts —
 * shared here so judgment fields use the same boundary rules.
 */
export function truncateAtBoundary(text: string, maxLen = 500): string {
  const trimmed = text.trim()
  if (trimmed.length <= maxLen) return trimmed

  const window = trimmed.slice(0, maxLen)
  const searchFrom = Math.max(0, window.length - 100)
  const tail = window.slice(searchFrom)
  const sentenceEnds = [...tail.matchAll(/[.!?]/g)]
  if (sentenceEnds.length > 0) {
    const last = sentenceEnds[sentenceEnds.length - 1]!
    const cut = searchFrom + (last.index ?? 0) + 1
    const candidate = window.slice(0, cut).trim()
    if (candidate.length >= Math.floor(maxLen * 0.5)) return candidate
  }

  const lastSpace = window.lastIndexOf(' ')
  if (lastSpace > Math.floor(maxLen * 0.5)) {
    return window.slice(0, lastSpace).trim()
  }
  return window.trim()
}
