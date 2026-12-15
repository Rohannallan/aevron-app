import type { SupabaseClient } from '@supabase/supabase-js'
import type { ExplorationSession, SessionState } from '@/app/agents/explorer-types'
import {
  deriveOpenQuestionsFromState,
  deriveProjectStatus,
  deriveProjectTitle,
  humanizeThinkerReference,
  type ExplorationProject,
} from '@/lib/exploration/projects'
import { fetchDisplayName, isUsableDisplayName } from '@/lib/user/display-name'

function truncate(text: string, max: number): string {
  const trimmed = text.trim().replace(/\s+/g, ' ')
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max - 1)}…`
}

function mergeOpenQuestions(existing: string[], incoming: string[]): string[] {
  const seen = new Set<string>()
  const merged: string[] = []

  for (const q of [...incoming, ...existing]) {
    const key = q.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    merged.push(q.trim())
  }

  return merged.slice(0, 8)
}

async function loadProjectSessions(
  supabase: SupabaseClient,
  userId: string,
  projectId: string
): Promise<
  Array<{
    id: string
    status: string
    session_summary: string | null
    extraction_output: { session_thesis?: string } | null
    state: SessionState | null
    updated_at: string
  }>
> {
  const { data } = await supabase
    .from('exploration_sessions')
    .select('id, status, session_summary, extraction_output, state, updated_at')
    .eq('user_id', userId)
    .eq('project_id', projectId)
    .order('updated_at', { ascending: false })
    .limit(12)

  return (data ?? []) as Array<{
    id: string
    status: string
    session_summary: string | null
    extraction_output: { session_thesis?: string } | null
    state: SessionState | null
    updated_at: string
  }>
}

function buildProjectSummary(
  sessions: Array<{
    session_summary: string | null
    extraction_output: { session_thesis?: string } | null
    state: SessionState | null
  }>
): string | null {
  const parts: string[] = []

  for (const session of sessions) {
    const summary = session.session_summary?.trim()
    if (summary) {
      parts.push(summary)
      continue
    }
    const thesis = session.extraction_output?.session_thesis?.trim()
    if (thesis) parts.push(thesis)
  }

  if (!parts.length) {
    const conclusions = sessions.flatMap((s) => s.state?.key_conclusions ?? []).filter(Boolean)
    if (conclusions.length) {
      return truncate(conclusions.slice(-3).join(' '), 800)
    }
    return null
  }

  return truncate(parts.slice(0, 4).join(' '), 1200)
}

/** Lightweight refresh after each completed turn. */
export async function refreshProjectFromSession(
  supabase: SupabaseClient,
  session: ExplorationSession,
  state: SessionState
): Promise<void> {
  const projectId = session.project_id
  if (!projectId) return

  try {
    const { data: project } = await supabase
      .from('exploration_projects')
      .select('*')
      .eq('id', projectId)
      .eq('user_id', session.user_id)
      .maybeSingle()

    if (!project) return

    const openQuestions = mergeOpenQuestions(
      (project.open_questions as string[]) ?? [],
      deriveOpenQuestionsFromState(state)
    )

    const thesis =
      state.current_focus?.trim() ||
      state.key_conclusions[state.key_conclusions.length - 1]?.trim() ||
      (project.thesis as string | null)

    const { data: activeSessions } = await supabase
      .from('exploration_sessions')
      .select('id')
      .eq('project_id', projectId)
      .eq('status', 'active')
      .limit(1)

    const status = deriveProjectStatus(
      new Date().toISOString(),
      openQuestions,
      (activeSessions?.length ?? 0) > 0
    )

    await supabase
      .from('exploration_projects')
      .update({
        thesis: thesis ? truncate(thesis, 500) : project.thesis,
        open_questions: openQuestions,
        status,
        last_activity_at: new Date().toISOString(),
      })
      .eq('id', projectId)
  } catch (error) {
    console.error('[project-maintenance] refreshProjectFromSession failed:', error)
  }
}

/** Heavier refresh when a session ends — rebuild summary from project sessions. */
export async function finalizeProjectOnSessionEnd(
  supabase: SupabaseClient,
  userId: string,
  sessionId: string,
  projectId: string | null,
  sessionThesis?: string | null
): Promise<void> {
  if (!projectId) return

  try {
    const sessions = await loadProjectSessions(supabase, userId, projectId)
    const summary = buildProjectSummary(sessions)

    const allOpenQuestions = mergeOpenQuestions(
      [],
      sessions.flatMap((s) => deriveOpenQuestionsFromState(s.state))
    )

    const hasActiveSession = sessions.some(
      (s) => s.status === 'active' && s.id !== sessionId
    )

    const lastActivity = sessions[0]?.updated_at ?? new Date().toISOString()
    const status = deriveProjectStatus(lastActivity, allOpenQuestions, hasActiveSession)

    const displayName = await fetchDisplayName(supabase, userId)
    const usableName = isUsableDisplayName(displayName) ? displayName : null
    const humanThesis = sessionThesis?.trim()
      ? humanizeThinkerReference(sessionThesis, usableName)
      : null

    const title = humanThesis
      ? deriveProjectTitle(humanThesis, humanThesis)
      : undefined

    const humanSummary = summary
      ? humanizeThinkerReference(summary, usableName)
      : summary

    await supabase
      .from('exploration_projects')
      .update({
        ...(title ? { title } : {}),
        summary: humanSummary,
        open_questions: allOpenQuestions,
        status,
        last_activity_at: lastActivity,
      })
      .eq('id', projectId)
      .eq('user_id', userId)
  } catch (error) {
    console.error('[project-maintenance] finalizeProjectOnSessionEnd failed:', error)
  }
}

export async function countProjectSessions(
  supabase: SupabaseClient,
  userId: string,
  projectIds: string[]
): Promise<Map<string, { count: number; activeSessionId: string | null }>> {
  const map = new Map<string, { count: number; activeSessionId: string | null }>()
  if (!projectIds.length) return map

  const { data } = await supabase
    .from('exploration_sessions')
    .select('id, project_id, status')
    .eq('user_id', userId)
    .in('project_id', projectIds)

  for (const row of data ?? []) {
    const projectId = row.project_id as string
    const current = map.get(projectId) ?? { count: 0, activeSessionId: null }
    current.count += 1
    if (row.status === 'active' && !current.activeSessionId) {
      current.activeSessionId = row.id as string
    }
    map.set(projectId, current)
  }

  return map
}

export type { ExplorationProject }
