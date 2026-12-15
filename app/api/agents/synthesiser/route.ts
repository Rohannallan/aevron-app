import { NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { countSynthesiserClusters, runSynthesiser } from '@/app/agents/synthesiser'
import { authorizeCronRequest } from '@/lib/agents/cron-auth'

export const maxDuration = 300

/** Dead-man's-switch ping (healthchecks.io etc.) — no-op unless the env var is set. */
function pingHealthcheck() {
  const url = process.env.CRON_HEALTHCHECK_URL_SYNTHESISER
  if (url) void fetch(url, { method: 'POST' }).catch(() => {})
}

const ACTIVE_USER_DAYS = 7
const MIN_IDEAS = 5
const MIN_CLUSTERS = 2

type SynthesiserResult = {
  user_id: string
  synthesised: number
  skipped_low_confidence: number
  skipped_existing: number
  clusters_found: number
}

async function loadEligibleUserIds(serviceClient: SupabaseClient): Promise<string[]> {
  const since = new Date(Date.now() - ACTIVE_USER_DAYS * 24 * 60 * 60 * 1000).toISOString()

  const { data: eligibleSessions, error } = await serviceClient
    .from('user_sessions')
    .select('user_id')
    .gt('session_count', 1)
    .gt('last_visited_at', since)

  if (error) throw error
  if (!eligibleSessions?.length) return []

  const candidates = [...new Set(eligibleSessions.map((session) => session.user_id as string))]
  if (candidates.length === 0) return []

  const { data: liveIdeas, error: ideasError } = await serviceClient
    .from('ideas')
    .select('user_id')
    .is('deletion_scheduled_at', null)
    .in('user_id', candidates)

  if (ideasError) throw ideasError

  const ideaCounts = new Map<string, number>()
  for (const row of liveIdeas ?? []) {
    if (row.user_id) {
      const id = row.user_id as string
      ideaCounts.set(id, (ideaCounts.get(id) ?? 0) + 1)
    }
  }

  return candidates.filter((userId) => (ideaCounts.get(userId) ?? 0) >= MIN_IDEAS).sort()
}

async function runSynthesiserForUser(userId: string): Promise<SynthesiserResult | null> {
  const clusterCount = await countSynthesiserClusters(userId)
  if (clusterCount < MIN_CLUSTERS) {
    console.log(
      `[synthesiser-cron] user ${userId} skipped: ${clusterCount} qualifying clusters (need ${MIN_CLUSTERS})`
    )
    return null
  }

  const outcome = await runSynthesiser(userId)
  return {
    user_id: userId,
    ...outcome,
  }
}

export async function POST(request: Request) {
  const denied = authorizeCronRequest(request)
  if (denied) return denied

  const t0 = performance.now()

  const serviceClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  try {
    const eligibleUserIds = await loadEligibleUserIds(serviceClient)

    if (!eligibleUserIds.length) {
      pingHealthcheck()
      return NextResponse.json({
        ok: true,
        processed: 0,
        results: [],
        failures: [],
        duration_ms: Math.round(performance.now() - t0),
      })
    }

    const failures: string[] = []
    const parallelResults = await Promise.all(
      eligibleUserIds.map(async (userId) => {
        try {
          return await runSynthesiserForUser(userId)
        } catch (err) {
          console.error(`[synthesiser-cron] user ${userId} failed:`, err)
          failures.push(userId)
          return null
        }
      })
    )

    const results = parallelResults.filter((row): row is SynthesiserResult => row !== null)

    pingHealthcheck()

    return NextResponse.json({
      ok: true,
      processed: results.length,
      results,
      failures,
      duration_ms: Math.round(performance.now() - t0),
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('[synthesiser route] fatal:', msg)
    return NextResponse.json({ ok: false, error: msg }, { status: 500 })
  }
}
