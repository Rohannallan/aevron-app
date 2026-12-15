/** Window for "since you were last here" — matches dashboard banner logic. */
export function resolveVisitThreshold(
  lastVisited: string | null,
  nowMs: number = Date.now()
): Date {
  const twentyFourHoursAgo = new Date(nowMs - 24 * 60 * 60 * 1000)
  const lastVisitedDate = lastVisited ? new Date(lastVisited) : null
  if (lastVisitedDate && lastVisitedDate < twentyFourHoursAgo) {
    return lastVisitedDate
  }
  return twentyFourHoursAgo
}

export function isAfterThreshold(iso: string | null | undefined, threshold: Date): boolean {
  if (!iso) return false
  const t = new Date(iso)
  return !Number.isNaN(t.getTime()) && t > threshold
}

export function weekAgo(nowMs: number = Date.now()): Date {
  return new Date(nowMs - 7 * 24 * 60 * 60 * 1000)
}
