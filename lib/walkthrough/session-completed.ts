const SESSION_KEY = 'aevron_walkthrough_completed'
export const WALKTHROUGH_COMPLETED_EVENT = 'aevron-walkthrough-completed'

export function readCompletedWalkthroughs(): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    return new Set(Array.isArray(parsed) ? parsed.map(String) : [])
  } catch {
    return new Set()
  }
}

export function markWalkthroughCompleted(routeId: string): void {
  if (typeof window === 'undefined') return
  try {
    const next = readCompletedWalkthroughs()
    next.add(routeId)
    sessionStorage.setItem(SESSION_KEY, JSON.stringify([...next]))
    window.dispatchEvent(
      new CustomEvent(WALKTHROUGH_COMPLETED_EVENT, { detail: { routeId } })
    )
  } catch {
    /* ignore quota / private mode */
  }
}

export function clearCompletedWalkthroughs(): void {
  if (typeof window === 'undefined') return
  try {
    sessionStorage.removeItem(SESSION_KEY)
    window.dispatchEvent(new CustomEvent(WALKTHROUGH_COMPLETED_EVENT))
  } catch {
    /* ignore */
  }
}
