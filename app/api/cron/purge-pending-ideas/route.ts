import { NextResponse } from 'next/server'
import { authorizeCronRequest } from '@/lib/agents/cron-auth'
import { purgeExpiredPendingIdeas } from '@/lib/agents/purge-expired-ideas'
import { reapStaleImportSessions } from '@/lib/import/reap-stale-sessions'

/**
 * Permanently deletes ideas whose grace window has ended, and fails
 * import sessions stuck in a non-terminal status.
 * Caller: same cron auth as agent routes (x-cron-secret); optional HTTP entrypoint.
 */
export async function POST(request: Request) {
  const denied = authorizeCronRequest(request)
  if (denied) return denied

  const t0 = performance.now()
  const { purged, error: purgeError } = await purgeExpiredPendingIdeas()
  const { reaped, error: reapError } = await reapStaleImportSessions()

  const error = purgeError ?? reapError
  if (error) {
    return NextResponse.json(
      { error, purged, reaped, duration_ms: Math.round(performance.now() - t0) },
      { status: 500 }
    )
  }

  return NextResponse.json({
    purged,
    reaped,
    duration_ms: Math.round(performance.now() - t0),
  })
}
