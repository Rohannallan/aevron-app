import type { SupabaseClient } from '@supabase/supabase-js'

export type IdeaRetrievalStats = {
  count: number
  lastRetrievedAt: string | null
}

/** Count and last-surfaced time per idea across the user's explorations. */
export async function fetchIdeaRetrievalStats(
  supabase: SupabaseClient,
  userId: string,
  ideaIds: string[]
): Promise<Map<string, IdeaRetrievalStats>> {
  const stats = new Map<string, IdeaRetrievalStats>()
  if (!ideaIds.length) return stats

  for (const id of ideaIds) {
    stats.set(id, { count: 0, lastRetrievedAt: null })
  }

  const { data: rows } = await supabase
    .from('session_messages')
    .select('retrieved_idea_ids, created_at')
    .eq('user_id', userId)
    .eq('role', 'user')
    .order('created_at', { ascending: false })

  for (const row of rows ?? []) {
    const createdAt = row.created_at as string
    for (const id of (row.retrieved_idea_ids as string[] | null) ?? []) {
      const entry = stats.get(id)
      if (!entry) continue
      entry.count += 1
      if (!entry.lastRetrievedAt || createdAt > entry.lastRetrievedAt) {
        entry.lastRetrievedAt = createdAt
      }
    }
  }

  return stats
}

/** Count how many user turns retrieved each idea across the user's explorations. */
export async function fetchIdeaRetrievalCounts(
  supabase: SupabaseClient,
  userId: string,
  ideaIds: string[]
): Promise<Map<string, number>> {
  const stats = await fetchIdeaRetrievalStats(supabase, userId, ideaIds)
  return new Map([...stats.entries()].map(([id, value]) => [id, value.count]))
}

export function formatBeliefRecurrence(retrievalCount: number | undefined): string | null {
  if (!retrievalCount || retrievalCount <= 1) return null
  const returns = retrievalCount - 1
  if (returns === 1) return 'Returned once before'
  return `Returned ${returns} times before`
}

/** Idea ids that participate in at least one contradiction edge. */
export async function fetchIdeasWithContradictionEdges(
  supabase: SupabaseClient,
  userId: string,
  ideaIds: string[]
): Promise<Set<string>> {
  const challenged = new Set<string>()
  if (!ideaIds.length) return challenged

  const wanted = new Set(ideaIds)
  const { data: edges } = await supabase
    .from('knowledge_graph_edges')
    .select('source_idea_id, target_idea_id')
    .eq('user_id', userId)
    .eq('contradiction', true)
    .is('archived_at', null)

  for (const edge of edges ?? []) {
    const source = edge.source_idea_id as string
    const target = edge.target_idea_id as string
    if (wanted.has(source)) challenged.add(source)
    if (wanted.has(target)) challenged.add(target)
  }

  return challenged
}
