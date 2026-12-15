import type { SupabaseClient } from '@supabase/supabase-js'
import type { ExtractionOutput, SessionState } from '@/app/agents/explorer-types'
import {
  buildExplorationThreads,
  excludeThreadForSession,
  partitionExplorationThreads,
  type ExplorationThread,
  type ThreadSessionSource,
} from '@/lib/exploration/threads'

export type ExplorationThreadSections = {
  active: ExplorationThread[]
  paused: ExplorationThread[]
  continue: ExplorationThread[]
}

function toThreadSession(row: Record<string, unknown>): ThreadSessionSource {
  return {
    id: row.id as string,
    entry_angle: row.entry_angle as string,
    entry_type: row.entry_type as string,
    idea_id: (row.idea_id as string | null) ?? null,
    turn_count: (row.turn_count as number) ?? 0,
    started_at: row.started_at as string,
    updated_at: (row.updated_at as string) ?? (row.started_at as string),
    ended_at: (row.ended_at as string | null) ?? null,
    status: row.status as string,
    session_summary: (row.session_summary as string | null) ?? null,
    state: (row.state as SessionState | null) ?? null,
    extraction_output: (row.extraction_output as ExtractionOutput | null) ?? null,
  }
}

async function attachLastUserMessages(
  supabase: SupabaseClient,
  sessions: ThreadSessionSource[]
): Promise<void> {
  const sessionIds = sessions.map((s) => s.id)
  if (!sessionIds.length) return

  const { data: messages } = await supabase
    .from('session_messages')
    .select('session_id, content, created_at, turn_number')
    .in('session_id', sessionIds)
    .eq('role', 'user')
    .order('turn_number', { ascending: false })

  const latestBySession = new Map<string, { content: string; created_at: string }>()
  for (const row of messages ?? []) {
    const sessionId = row.session_id as string
    if (latestBySession.has(sessionId)) continue
    latestBySession.set(sessionId, {
      content: row.content as string,
      created_at: row.created_at as string,
    })
  }

  for (const session of sessions) {
    const latest = latestBySession.get(session.id)
    if (!latest) continue
    session.last_user_message = latest.content
    const activityAt = latest.created_at
    const current = session.last_activity_at ?? session.updated_at
    if (new Date(activityAt).getTime() > new Date(current).getTime()) {
      session.last_activity_at = activityAt
    }
  }
}

export async function fetchExplorationThreadSections(
  supabase: SupabaseClient,
  userId: string,
  excludeSessionId?: string | null
): Promise<ExplorationThreadSections> {
  const { data: rows } = await supabase
    .from('exploration_sessions')
    .select(
      'id, entry_angle, entry_type, turn_count, started_at, updated_at, ended_at, status, idea_id, session_summary, state, extraction_output'
    )
    .eq('user_id', userId)
    .in('status', ['active', 'ending', 'completed', 'abandoned'])
    .is('deleted_at', null)
    .order('updated_at', { ascending: false })
    .limit(100)

  const sessions = (rows ?? []).map((row) => toThreadSession(row as Record<string, unknown>))
  await attachLastUserMessages(supabase, sessions)

  const threads = excludeThreadForSession(buildExplorationThreads(sessions), excludeSessionId)
  return partitionExplorationThreads(threads)
}

export async function fetchSessionsForThreadMerge(
  supabase: SupabaseClient,
  userId: string
): Promise<ThreadSessionSource[]> {
  const { data: rows } = await supabase
    .from('exploration_sessions')
    .select(
      'id, entry_angle, entry_type, turn_count, started_at, updated_at, ended_at, status, idea_id, session_summary, state, extraction_output'
    )
    .eq('user_id', userId)
    .in('status', ['active', 'ending', 'completed', 'abandoned'])
    .is('deleted_at', null)
    .order('updated_at', { ascending: false })
    .limit(100)

  const sessions = (rows ?? []).map((row) => toThreadSession(row as Record<string, unknown>))
  await attachLastUserMessages(supabase, sessions)
  return sessions
}
