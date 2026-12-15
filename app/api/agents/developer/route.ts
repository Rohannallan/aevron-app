import { NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { runDeveloper } from '@/app/agents/developer'
import { AGENT_VERSION_CONNECTOR } from '@/lib/agents/contracts'
import { authorizeCronRequest } from '@/lib/agents/cron-auth'
import {
  buildCronBatchMeta,
  chainCronBatch,
  parseCronBatchBody,
} from '@/lib/agents/cron-batch'
import { purgeExpiredPendingIdeas } from '@/lib/agents/purge-expired-ideas'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'
import { isCaptureOutputAgentCronEnabled } from '@/lib/capture/output-agent-cron-flag'

export const maxDuration = 300

const DEVELOPER_CRON_LOOKBACK_MS = 8 * 60 * 60 * 1000

/** Developer cron only runs for users connector touched recently — not every active user. */
async function loadDeveloperCronUserIds(serviceClient: SupabaseClient): Promise<string[]> {
  const since = new Date(Date.now() - DEVELOPER_CRON_LOOKBACK_MS).toISOString()

  const { data: activeSessions, error: sessionError } = await serviceClient
    .from('user_sessions')
    .select('user_id')
    .gt('session_count', 1)
    .gt('last_visited_at', new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString())

  if (sessionError) throw sessionError
  const activeUserIds = new Set((activeSessions ?? []).map((s) => s.user_id as string))
  if (activeUserIds.size === 0) return []

  const { data: recentConnector, error: ideaError } = await serviceClient
    .from('ideas')
    .select('user_id')
    .eq('agent_version', AGENT_VERSION_CONNECTOR)
    .gt('last_agent_run', since)
    .in('user_id', [...activeUserIds])

  if (ideaError) throw ideaError

  const ids = [...new Set((recentConnector ?? []).map((r) => r.user_id as string))]
  ids.sort()
  return ids
}

export async function POST(request: Request) {
  const denied = authorizeCronRequest(request)
  if (denied) return denied

  const purgeResult = await purgeExpiredPendingIdeas()
  if (purgeResult.error) {
    console.error('[developer route] purge pending ideas:', purgeResult.error)
  }

  const body = await request.json().catch(() => ({}))
  const ideaId = body.idea_id as string | undefined
  const batchParams = parseCronBatchBody(body)

  const t0 = performance.now()

  const serviceClient = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  if (ideaId) {
    const { data: idea, error: ideaError } = await excludePendingDeleteIdeas(
      serviceClient.from('ideas').select('user_id').eq('id', ideaId)
    ).single()

    if (ideaError || !idea) {
      return NextResponse.json({ error: 'Idea not found' }, { status: 404 })
    }

    const { developed } = await runDeveloper(idea.user_id, ideaId)
    return NextResponse.json({
      developed,
      purged_expired_pending: purgeResult.purged,
      duration_ms: Math.round(performance.now() - t0),
    })
  }

  // Sweep path — disabled by default (capture AUTO_OUTPUT / post-Explorer own Tier-2).
  if (!isCaptureOutputAgentCronEnabled()) {
    return NextResponse.json({
      message: 'Output-agent cron sweep disabled (CAPTURE_OUTPUT_AGENT_CRON_ENABLED)',
      purged_expired_pending: purgeResult.purged,
      duration_ms: Math.round(performance.now() - t0),
    })
  }

  const allEligibleUserIds = batchParams.userId
    ? [batchParams.userId]
    : await loadDeveloperCronUserIds(serviceClient)

  if (!allEligibleUserIds.length && !batchParams.userId) {
    return NextResponse.json({
      message: 'No users with recent connector activity — exiting early',
      duration_ms: Math.round(performance.now() - t0),
    })
  }

  const eligibleTotal = allEligibleUserIds.length
  const targetUserId = batchParams.userId ?? allEligibleUserIds[batchParams.offset]

  if (!targetUserId) {
    return NextResponse.json({
      message: 'No eligible users in this batch window — exiting early',
      batch: buildCronBatchMeta(batchParams, eligibleTotal, 0, false),
      duration_ms: Math.round(performance.now() - t0),
    })
  }

  const results: Record<string, number> = {}
  const user_failures: string[] = []

  try {
    const { developed, sweep_batch } = await runDeveloper(
      targetUserId,
      undefined,
      undefined,
      undefined,
      undefined,
      {
        ideaOffset: batchParams.ideaOffset,
        ideaLimit: batchParams.ideaLimit,
      }
    )
    results[targetUserId] = developed

    let chained = false
    const userIndex = batchParams.userId
      ? allEligibleUserIds.indexOf(targetUserId)
      : batchParams.offset

    if (batchParams.chain) {
      if (sweep_batch?.has_more_ideas && sweep_batch.next_idea_offset != null) {
        chainCronBatch('/api/agents/developer', {
          user_id: targetUserId,
          idea_offset: sweep_batch.next_idea_offset,
          idea_limit: batchParams.ideaLimit,
        })
        chained = true
      } else if (sweep_batch?.user_sweep_complete && userIndex >= 0 && userIndex + 1 < eligibleTotal) {
        chainCronBatch('/api/agents/developer', {
          offset: userIndex + 1,
          limit: batchParams.limit,
          idea_offset: 0,
          idea_limit: batchParams.ideaLimit,
        })
        chained = true
      }
    }

    const duration_ms = Math.round(performance.now() - t0)
    const payload = {
      purged_expired_pending: purgeResult.purged,
      results,
      user_failures,
      batch: {
        ...buildCronBatchMeta(batchParams, eligibleTotal, 1, chained),
        user_id: targetUserId,
        ...(sweep_batch ?? {}),
      },
      duration_ms,
    }

    return NextResponse.json(payload)
  } catch (e) {
    user_failures.push(targetUserId)
    console.error(`[developer route] user ${targetUserId}:`, e)
    return NextResponse.json(
      {
        purged_expired_pending: purgeResult.purged,
        results,
        user_failures,
        duration_ms: Math.round(performance.now() - t0),
      },
      { status: 503 }
    )
  }
}
