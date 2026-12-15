/** Relative time language for memories, signals, and session chrome. */

export function formatRelativeTimeAgo(
  iso: string | null | undefined,
  now = Date.now()
): string | null {
  if (!iso) return null
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return null

  const diff = Math.max(0, now - then)
  const minutes = Math.floor(diff / 60000)
  const hours = Math.floor(diff / 3600000)
  const days = Math.floor(diff / 86400000)

  if (minutes < 45 && days < 1) return 'earlier today'
  if (hours < 24 && days < 1) {
    return hours <= 1 ? '1 hour ago' : `${hours} hours ago`
  }
  if (days === 1) return 'yesterday'
  if (days < 14) return `${days} days ago`

  const weeks = Math.floor(days / 7)
  if (days < 60) return weeks === 1 ? '1 week ago' : `${weeks} weeks ago`

  const months = Math.floor(days / 30)
  if (days < 365) return months === 1 ? '1 month ago' : `${months} months ago`

  const years = Math.floor(days / 365)
  return years === 1 ? '1 year ago' : `${years} years ago`
}

/** Welcome / memory sentences — same scale, lowercase lead-in friendly */
export function relativeTimePhrase(iso: string, now = Date.now()): string {
  return formatRelativeTimeAgo(iso, now) ?? 'recently'
}

export function formatIdeaReturnCount(retrievalCount: number | undefined): string | null {
  if (!retrievalCount || retrievalCount <= 1) return null
  const returns = retrievalCount - 1
  if (returns === 1) return 'You returned to this idea once'
  return `You returned to this idea ${returns} times`
}

export function formatLastRevisited(
  iso: string | null | undefined,
  now = Date.now()
): string | null {
  if (!iso) return null
  const ago = formatRelativeTimeAgo(iso, now)
  if (!ago) return null
  if (ago === 'earlier today') return 'Last revisited just now'
  if (ago === 'yesterday') return 'Last revisited yesterday'
  return `Last revisited ${ago}`
}

export function formatExchangesAgo(
  currentTurn: number,
  signalTurn: number | undefined
): string | null {
  if (!signalTurn || signalTurn >= currentTurn) return null
  const ago = currentTurn - signalTurn
  if (ago === 1) return '1 exchange ago in this thread'
  return `${ago} exchanges ago in this thread`
}

export function buildMemoryTimelineLines({
  createdAt,
  retrievalCount,
  lastRetrievedAt,
  currentTurn,
  signalTurn,
  now = Date.now(),
}: {
  createdAt?: string | null
  retrievalCount?: number
  lastRetrievedAt?: string | null
  currentTurn?: number
  signalTurn?: number
  now?: number
}): string[] {
  const lines: string[] = []

  const captured = formatRelativeTimeAgo(createdAt, now)
  if (captured) lines.push(captured)

  const returns = formatIdeaReturnCount(retrievalCount)
  if (returns) lines.push(returns)

  const revisited = formatLastRevisited(lastRetrievedAt, now)
  if (revisited) {
    lines.push(revisited)
  } else if (currentTurn != null) {
    const inSession = formatExchangesAgo(currentTurn, signalTurn)
    if (inSession) lines.push(`Surfaced ${inSession}`)
  }

  return lines
}

export function formatSessionStartedLabel(startedAt: string, now = Date.now()): string {
  const ago = formatRelativeTimeAgo(startedAt, now)
  if (!ago) return 'Started recently'
  if (ago === 'earlier today' || ago === 'yesterday') {
    return ago === 'yesterday' ? 'Started yesterday' : 'Started today'
  }
  return `Started ${ago}`
}

/** @deprecated Use formatRelativeTimeAgo */
export function formatRememberedFrom(createdAt: string | null | undefined): string | null {
  return formatRelativeTimeAgo(createdAt)
}
