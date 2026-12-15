import { NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { runConnector } from '@/app/agents/connector'
import { authorizeCronRequest } from '@/lib/agents/cron-auth'
import { buildCronBatchMeta, parseCronBatchBody } from '@/lib/agents/cron-batch'
import { purgeExpiredPendingIdeas } from '@/lib/agents/purge-expired-ideas'
import { reapStaleImportSessions } from '@/lib/import/reap-stale-sessions'
import { runExplorerTriggerDetection } from '@/lib/explorer/trigger-detection'

export const maxDuration = 300

/** Dead-man's-switch ping (healthchecks.io etc.) — no-op unless the env var is set. */
function pingHealthcheck() {
  const url = process.env.CRON_HEALTHCHECK_URL_CONNECTOR
  if (url) void fetch(url, { method: 'POST' }).catch(() => {})
}

async function loadEligibleUserIds(serviceClient: SupabaseClient): Promise<string[]> {
  const { data: eligibleSessions, error } = await serviceClient
    .from('user_sessions')
    .select('user_id')
    .eq('needs_agent_sweep', true)
    .lt('sweep_eligible_after', new Date().toISOString())
    .gt('session_count', 1)
    .gt('last_visited_at', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())

  if (error) throw error
  if (!eligibleSessions?.length) return []

  const eligibleUserIds: string[] = []
  for (const session of eligibleSessions) {
    const { count: ideaCount } = await serviceClient
      .from('ideas')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', session.user_id)

    const { count: edgeCount } = await serviceClient
      .from('knowledge_graph_edges')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', session.user_id)
      .is('archived_at', null)

    if ((ideaCount ?? 0) >= 5 && (edgeCount ?? 0) >= 10) {
      eligibleUserIds.push(session.user_id)
    }
  }

  eligibleUserIds.sort()
  return eligibleUserIds
}

export async function POST(request: Request) {
  const denied = authorizeCronRequest(request)
  if (denied) return denied

  const batchParams = parseCronBatchBody(await request.json().catch(() => ({})))

  const purgeResult = await purgeExpiredPendingIdeas()
  if (purgeResult.error) {
    console.error('[connector route] purge pending ideas:', purgeResult.error)
  }

  const reapResult = await reapStaleImportSessions()
  if (reapResult.error) {
    console.error('[connector route] reap stale import sessions:', reapResult.error)
  }

  const t0 = performance.now()

  const serviceClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const eligibleUserIds = await loadEligibleUserIds(serviceClient)

  if (!eligibleUserIds.length) {
    pingHealthcheck()
    return NextResponse.json({
      message: 'No eligible users — exiting early',
      duration_ms: Math.round(performance.now() - t0),
    })
  }

  const sweepBatch = {
    edgeOffset: batchParams.edgeOffset,
    edgeLimit: batchParams.edgeLimit,
  }

  const results: Record<string, number> = {}
  const skipped_llm_parse: Record<string, number> = {}
  const user_failures: string[] = []

  const parallelResults = await Promise.all(
    eligibleUserIds.map((userId) =>
      runConnector(userId, undefined, sweepBatch).catch((err) => {
        console.error(`[connector-cron] user ${userId} failed:`, err)
        return null
      })
    )
  )

  for (let i = 0; i < eligibleUserIds.length; i++) {
    const userId = eligibleUserIds[i]
    const outcome = parallelResults[i]
    if (!outcome) {
      user_failures.push(userId)
      continue
    }

    results[userId] = outcome.processed
    skipped_llm_parse[userId] = outcome.skipped_llm_parse

    if (outcome.sweep_batch?.user_sweep_complete) {
      await serviceClient
        .from('user_sessions')
        .update({ needs_agent_sweep: false })
        .eq('user_id', userId)

      void runExplorerTriggerDetection(userId, serviceClient).catch((e) =>
        console.error('[connector route] trigger detection failed for user:', userId, e)
      )
    }
  }

  const duration_ms = Math.round(performance.now() - t0)
  const batchMeta = buildCronBatchMeta(
    batchParams,
    eligibleUserIds.length,
    eligibleUserIds.length,
    false
  )

  pingHealthcheck()

  return NextResponse.json({
    purged_expired_pending: purgeResult.purged,
    reaped_stale_imports: reapResult.reaped,
    results,
    skipped_llm_parse,
    user_failures,
    batch: batchMeta,
    duration_ms,
  })
}
