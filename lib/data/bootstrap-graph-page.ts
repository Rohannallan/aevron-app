import type { SupabaseClient } from '@supabase/supabase-js'
import {
  fetchActiveEdgesForUser,
  fetchLatestDevelopmentsForIdeas,
} from '@/lib/data/fetch-scoped-bootstrap-rows'
import { fetchGraphIdeas } from '@/lib/ideas/fetch-dashboard-ideas'
import type { Development } from '@/app/dashboard/_components/types'

export type GraphPageIdeaRow = {
  id: string
  raw_content: string
  status: string | null
  themes: string[] | null
  contradiction_flag: boolean | null
  idea_intent?: 'generative' | 'reflective' | 'observational' | null
  posture?: 'open' | 'closed' | 'seeking' | null
  created_at: string
  last_agent_run: string | null
  user_id: string
  connection_count?: number
  is_parent?: boolean
  is_child?: boolean
  parent_idea_id?: string | null
  project_name?: string | null
  /** From thread_memberships; null when the idea is not yet on a thread. */
  thread_id: string | null
}

export type GraphPageEdgeRow = {
  id: string
  source_idea_id: string
  target_idea_id: string
  strength_score: number
  contradiction: boolean | null
  contradiction_reason?: string | null
  insight: string | null
  insight_score: number | null
  feedback: 'helpful' | 'not_helpful' | null
  relationship_type: string | null
  user_pinned?: boolean | null
  origin?: string | null
}

export type GraphPageSnapshot = {
  ideas: GraphPageIdeaRow[]
  edges: GraphPageEdgeRow[]
  developments: Development[]
}

export async function bootstrapGraphPageData(
  supabase: SupabaseClient,
  userId: string
): Promise<GraphPageSnapshot> {
  const { ideas: ideasRows } = await fetchGraphIdeas(supabase, userId)

  const ideas: GraphPageIdeaRow[] = (ideasRows ?? []).map(row => {
    const r = row as Omit<GraphPageIdeaRow, 'thread_id'> & {
      thread_id?: string | null
    }
    return { ...r, thread_id: r.thread_id ?? null }
  })
  const activeIds = new Set(ideas.map(i => i.id))

  const [edgesFiltered, developmentsFiltered] = await Promise.all([
    fetchActiveEdgesForUser(supabase, userId, activeIds),
    fetchLatestDevelopmentsForIdeas(supabase, [...activeIds]),
  ])

  const edgesNormalized: GraphPageEdgeRow[] = edgesFiltered.map(e => ({
    id: e.id as string,
    source_idea_id: e.source_idea_id as string,
    target_idea_id: e.target_idea_id as string,
    strength_score: Number((e as { strength_score?: number | null }).strength_score ?? 0),
    contradiction: ((e as { contradiction?: boolean | null }).contradiction ?? null) as boolean | null,
    contradiction_reason:
      ((e as { contradiction_reason?: string | null }).contradiction_reason ?? null) as string | null,
    insight: (e.insight as string | null) ?? null,
    insight_score: (e.insight_score as number | null) ?? null,
    feedback: (e.feedback as GraphPageEdgeRow['feedback']) ?? null,
    relationship_type: (e.relationship_type as string | null) ?? null,
  }))

  return {
    ideas,
    edges: edgesNormalized,
    developments: developmentsFiltered as Development[],
  }
}
