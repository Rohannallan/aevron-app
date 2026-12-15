import type { SupabaseClient } from '@supabase/supabase-js'
import type { ExtractionOutput, SessionState } from '@/app/agents/explorer-types'
import {
  buildExplorationWorkItems,
  partitionExplorationWorkItems,
  type ExplorationWorkSections,
  type WorkItemArtifactSource,
  type WorkItemSessionSource,
} from '@/lib/exploration/work-items'
import type { RecentExplorationSession } from '@/lib/data/fetch-recent-exploration-sessions'
import { fetchRecentExplorationSessions } from '@/lib/data/fetch-recent-exploration-sessions'

function toWorkSession(row: Record<string, unknown>): WorkItemSessionSource {
  return {
    id: row.id as string,
    entry_angle: row.entry_angle as string,
    idea_id: (row.idea_id as string | null) ?? null,
    turn_count: (row.turn_count as number) ?? 0,
    status: row.status as string,
    started_at: row.started_at as string,
    updated_at: (row.updated_at as string) ?? (row.started_at as string),
    ended_at: (row.ended_at as string | null) ?? null,
    session_summary: (row.session_summary as string | null) ?? null,
    last_message_preview: (row.last_message_preview as string | null) ?? null,
    state: (row.state as SessionState | null) ?? null,
    extraction_output: (row.extraction_output as ExtractionOutput | null) ?? null,
  }
}

async function attachLastUserMessages(
  supabase: SupabaseClient,
  sessions: WorkItemSessionSource[]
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
    const current = session.last_activity_at ?? session.updated_at
    if (new Date(latest.created_at).getTime() > new Date(current).getTime()) {
      session.last_activity_at = latest.created_at
    }
  }
}

async function fetchArtifactsForSessions(
  supabase: SupabaseClient,
  userId: string,
  sessionIds: string[]
): Promise<WorkItemArtifactSource[]> {
  if (!sessionIds.length) return []

  try {
    const { data: rows, error } = await supabase
      .from('explorer_artifacts')
      .select('session_id, platform, title, content, artifact_type, created_at')
      .eq('user_id', userId)
      .in('session_id', sessionIds)
      .order('created_at', { ascending: false })
      .limit(80)

    if (error) {
      console.warn('[work-items] artifacts fetch skipped:', error.message)
      return []
    }

    return (rows ?? []).map((row) => ({
      session_id: (row.session_id as string | null) ?? null,
      platform: (row.platform as string | null) ?? null,
      title: (row.title as string | null) ?? null,
      content: row.content as string,
      artifact_type: row.artifact_type as string,
      created_at: row.created_at as string,
    }))
  } catch (error) {
    console.warn('[work-items] artifacts fetch failed:', error)
    return []
  }
}

export type ExplorationHomeLists = {
  workSections: ExplorationWorkSections
  allSessions: RecentExplorationSession[]
}

export async function fetchExplorationHomeLists(
  supabase: SupabaseClient,
  userId: string,
  options?: {
    /** When provided, skips the duplicate exploration_sessions query from the page. */
    preloadedSessionRows?: Record<string, unknown>[] | null
  }
): Promise<ExplorationHomeLists> {
  const rows =
    options?.preloadedSessionRows ??
    (
      await supabase
        .from('exploration_sessions')
        .select(
          'id, entry_angle, turn_count, started_at, updated_at, ended_at, status, idea_id, session_summary, last_message_preview, state, extraction_output'
        )
        .eq('user_id', userId)
        .in('status', ['active', 'ending', 'completed', 'abandoned'])
        .is('deleted_at', null)
        .order('updated_at', { ascending: false })
        .limit(100)
    ).data

  const sessions = (rows ?? []).map((row) => toWorkSession(row as Record<string, unknown>))
  await attachLastUserMessages(supabase, sessions)

  const artifacts = await fetchArtifactsForSessions(
    supabase,
    userId,
    sessions.map((s) => s.id)
  )

  const workSections = partitionExplorationWorkItems(
    buildExplorationWorkItems(sessions, artifacts)
  )

  const allSessions = await fetchRecentExplorationSessions(supabase, userId, 30)

  return { workSections, allSessions }
}
