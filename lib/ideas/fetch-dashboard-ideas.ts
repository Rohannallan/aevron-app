import type { SupabaseClient } from '@supabase/supabase-js'
import { excludePendingDeleteIdeas, onlyPendingDeleteIdeas } from '@/lib/ideas/active-queries'
import { IDEA_AGENT_STATUS_COLUMNS } from '@/lib/ideas/agent-output-status'
import { isDeletionScheduledColumnMissing } from '@/lib/ideas/supabase-compat'

const DASHBOARD_IDEAS_SELECT =
  `id, raw_content, status, themes, created_at, agent_version, last_agent_run, contradiction_flag, idea_intent, posture, project_name, is_parent, is_child, parent_idea_id, decomposition_order, connection_count, output_agent_gate, ${IDEA_AGENT_STATUS_COLUMNS}`

const TRASHED_IDEAS_SELECT = 'id, raw_content, deletion_scheduled_at, created_at'

export type DashboardIdeasFetch = {
  ideas: Record<string, unknown>[]
  trashedIdeas: Record<string, unknown>[]
}

/**
 * Loads active ideas (and trashed, when supported). If migration 019 is not applied,
 * falls back to listing all ideas and no trashed rows so the dashboard does not go empty.
 */
export async function fetchDashboardIdeasAndTrash(
  supabase: SupabaseClient,
  userId: string
): Promise<DashboardIdeasFetch> {
  const activeQuery = excludePendingDeleteIdeas(
    supabase.from('ideas').select(DASHBOARD_IDEAS_SELECT).eq('user_id', userId)
  ).order('created_at', { ascending: false })

  const trashQuery = onlyPendingDeleteIdeas(
    supabase.from('ideas').select(TRASHED_IDEAS_SELECT).eq('user_id', userId)
  ).order('deletion_scheduled_at', { ascending: true })

  const [activeRes, trashRes] = await Promise.all([activeQuery, trashQuery])

  if (!activeRes.error) {
    if (trashRes.error && !isDeletionScheduledColumnMissing(trashRes.error)) {
      console.error('[fetchDashboardIdeasAndTrash] trashed query:', trashRes.error)
    }

    return {
      ideas: (activeRes.data ?? []) as Record<string, unknown>[],
      trashedIdeas: (trashRes.data ?? []) as Record<string, unknown>[],
    }
  }

  if (!isDeletionScheduledColumnMissing(activeRes.error)) {
    console.error('[fetchDashboardIdeasAndTrash] active ideas:', activeRes.error)
    return { ideas: [], trashedIdeas: [] }
  }

  console.warn(
    '[fetchDashboardIdeasAndTrash] ideas.deletion_scheduled_at is missing — apply supabase/migrations/019_idea_pending_delete.sql. Showing all ideas until then.'
  )

  const fallback = await supabase
    .from('ideas')
    .select(DASHBOARD_IDEAS_SELECT)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })

  if (fallback.error) {
    console.error('[fetchDashboardIdeasAndTrash] fallback:', fallback.error)
    return { ideas: [], trashedIdeas: [] }
  }

  return {
    ideas: (fallback.data ?? []) as Record<string, unknown>[],
    trashedIdeas: [],
  }
}

const GRAPH_IDEAS_SELECT =
  `id, raw_content, status, themes, contradiction_flag, idea_intent, posture, created_at, last_agent_run, user_id, connection_count, is_parent, is_child, parent_idea_id, project_name, ${IDEA_AGENT_STATUS_COLUMNS}`

export async function fetchGraphIdeas(supabase: SupabaseClient, userId: string) {
  const res = await excludePendingDeleteIdeas(
    supabase.from('ideas').select(GRAPH_IDEAS_SELECT).eq('user_id', userId)
  )

  if (!res.error) {
    return { ideas: res.data ?? [] }
  }

  if (!isDeletionScheduledColumnMissing(res.error)) {
    console.error('[fetchGraphIdeas]', res.error)
    return { ideas: [] }
  }

  console.warn(
    '[fetchGraphIdeas] ideas.deletion_scheduled_at missing — apply migration 019. Showing all ideas until then.'
  )

  const fb = await supabase
    .from('ideas')
    .select(GRAPH_IDEAS_SELECT)
    .eq('user_id', userId)

  if (fb.error) {
    console.error('[fetchGraphIdeas] fallback:', fb.error)
    return { ideas: [] }
  }

  return { ideas: fb.data ?? [] }
}
