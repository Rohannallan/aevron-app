/**
 * Live Explorer session idle → session-end *proposal* (§6.1).
 *
 * v1 is client-side only: the session page watches real interaction and, after
 * SESSION_IDLE_PROPOSE_MS with none, surfaces the existing closing prompt
 * ("Where did this session take you?"). The user can dismiss and keep working.
 *
 * Auto-end only runs after the tab is actually hidden for SESSION_IDLE_ABANDON_MS
 * with that prompt unanswered. A visible tab — reading, thinking, a long reply —
 * must not POST /end behind the composer. pagehide keepalive is intentionally
 * not used: it completed sessions without updating React state, so send failed
 * with 409 while the capture field still looked live.
 *
 * A server-side cron sweep for crashed tabs / killed processes (sessions whose
 * last activity is far older than these windows) is a future safety net — not
 * built now. Client-side detection is enough for a first version; that sweep
 * should log the gap rather than silently force-end if it is added later.
 */

/** Starting idle threshold before proposing end. Tunable — not calibrated. */
export const SESSION_IDLE_PROPOSE_MS = 5 * 60 * 1000

/** After the idle proposal is showing, wait this long with no response before /end. */
export const SESSION_IDLE_ABANDON_MS = 2 * 60 * 1000

/** How often the idle watcher checks clocks. */
export const SESSION_IDLE_TICK_MS = 1000

type IdleWindow = Window & {
  __AEVRON_SESSION_IDLE_PROPOSE_MS?: unknown
  __AEVRON_SESSION_IDLE_ABANDON_MS?: unknown
}

function readWindowMs(
  key: '__AEVRON_SESSION_IDLE_PROPOSE_MS' | '__AEVRON_SESSION_IDLE_ABANDON_MS'
): number | null {
  if (typeof window === 'undefined') return null
  const value = (window as IdleWindow)[key]
  if (typeof value === 'number' && Number.isFinite(value) && value >= 1_000) {
    return value
  }
  return null
}

/**
 * Production uses SESSION_IDLE_PROPOSE_MS. Verification scripts may set
 * window.__AEVRON_SESSION_IDLE_PROPOSE_MS before load so the same path can
 * be exercised without faking React timers.
 */
export function resolveSessionIdleProposeMs(): number {
  return readWindowMs('__AEVRON_SESSION_IDLE_PROPOSE_MS') ?? SESSION_IDLE_PROPOSE_MS
}

export function resolveSessionIdleAbandonMs(): number {
  return readWindowMs('__AEVRON_SESSION_IDLE_ABANDON_MS') ?? SESSION_IDLE_ABANDON_MS
}
