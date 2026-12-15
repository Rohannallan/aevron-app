import type { SupabaseClient } from '@supabase/supabase-js'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'
import type { RecentIdeaMatch } from '@/lib/exploration/universal-context/types'

export async function fetchRecentIdeas(
  supabase: SupabaseClient,
  userId: string,
  limit = 5
): Promise<RecentIdeaMatch[]> {
  const { data: ideas } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('id, raw_content, themes, created_at, connection_count')
      .eq('user_id', userId)
      .eq('status', 'connected')
      .order('created_at', { ascending: false })
      .limit(limit)
  )

  return (ideas ?? []).map((row) => ({
    id: row.id,
    content: row.raw_content,
    themes: (row.themes as string[] | null) ?? [],
    created_at: row.created_at,
    connection_count: (row.connection_count as number) ?? 0,
  }))
}

export async function fetchIdeasSince(
  supabase: SupabaseClient,
  userId: string,
  sinceIso: string,
  limit = 8
): Promise<RecentIdeaMatch[]> {
  const { data: ideas } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('id, raw_content, themes, created_at, connection_count')
      .eq('user_id', userId)
      .eq('status', 'connected')
      .gt('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(limit)
  )

  return (ideas ?? []).map((row) => ({
    id: row.id,
    content: row.raw_content,
    themes: (row.themes as string[] | null) ?? [],
    created_at: row.created_at,
    connection_count: (row.connection_count as number) ?? 0,
  }))
}

export async function fetchNewConnectionsSince(
  supabase: SupabaseClient,
  userId: string,
  sinceIso: string,
  limit = 6
): Promise<Array<{ insight: string | null; source: string; target: string }>> {
  const { data: edges } = await supabase
    .from('knowledge_graph_edges')
    .select('insight, source_idea_id, target_idea_id, created_at')
    .eq('user_id', userId)
    .gt('created_at', sinceIso)
    .is('archived_at', null)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (!edges?.length) return []

  const ideaIds = [
    ...new Set(
      edges.flatMap((row) => [
        row.source_idea_id as string,
        row.target_idea_id as string,
      ])
    ),
  ]

  const { data: ideas } = await supabase
    .from('ideas')
    .select('id, raw_content')
    .in('id', ideaIds)
    .eq('user_id', userId)

  const contentById = new Map(
    (ideas ?? []).map((row) => [row.id as string, row.raw_content as string])
  )

  return edges.map((row) => ({
    insight: (row.insight as string | null) ?? null,
    source: contentById.get(row.source_idea_id as string) ?? 'Unknown',
    target: contentById.get(row.target_idea_id as string) ?? 'Unknown',
  }))
}
