import type { SupabaseClient } from '@supabase/supabase-js'
import {
  FAMILY_EDGE_TYPES,
  sortConnectionsForDisplay,
} from '@/lib/connections/sort-connections-for-display'
import type { ThreadArcEdge, ThreadArcEdges } from '@/lib/threads/types'

const EDGE_SELECT =
  'id, source_idea_id, target_idea_id, strength_score, contradiction, contradiction_reason, insight, relationship_why, relationship_type, user_pinned'

const IDEA_ID_CHUNK = 150

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size))
  }
  return out
}

type EdgeRow = {
  id: string
  source_idea_id: string
  target_idea_id: string
  strength_score: number | null
  contradiction: boolean | null
  contradiction_reason: string | null
  insight: string | null
  relationship_why: string | null
  relationship_type: string | null
  user_pinned: boolean | null
}

/**
 * Active graph edges where both endpoints belong to the thread (in-arc only).
 * Soft-archived and family scaffolding (parent-child / sibling / co-capture) are
 * excluded — those are decomposition structure, not raised connections.
 * Bridges (one end outside) are deferred.
 */
export async function loadThreadArcEdges(
  supabase: SupabaseClient,
  ideaIds: string[],
  contentById: Map<string, string>
): Promise<ThreadArcEdges> {
  const empty: ThreadArcEdges = { connections: [], contradictions: [] }
  if (!ideaIds.length) return empty

  const memberSet = new Set(ideaIds)
  const byId = new Map<string, EdgeRow>()

  for (const ids of chunk(ideaIds, IDEA_ID_CHUNK)) {
    const { data, error } = await supabase
      .from('knowledge_graph_edges')
      .select(EDGE_SELECT)
      .in('source_idea_id', ids)
      .in('target_idea_id', ids)
      .is('archived_at', null)

    if (error) {
      console.error('[threads/edges]', error.message)
      return empty
    }

    for (const row of (data ?? []) as EdgeRow[]) {
      if (
        !memberSet.has(row.source_idea_id) ||
        !memberSet.has(row.target_idea_id)
      ) {
        continue
      }
      if (FAMILY_EDGE_TYPES.has(row.relationship_type ?? '')) {
        continue
      }
      byId.set(row.id, row)
    }
  }

  const mapped: ThreadArcEdge[] = [...byId.values()].map((row) => ({
    id: row.id,
    source_idea_id: row.source_idea_id,
    target_idea_id: row.target_idea_id,
    source_content: contentById.get(row.source_idea_id) ?? '',
    target_content: contentById.get(row.target_idea_id) ?? '',
    strength_score: row.strength_score ?? 0,
    relationship_type: row.relationship_type,
    insight: row.insight,
    relationship_why: row.relationship_why,
    contradiction: row.contradiction === true,
    contradiction_reason: row.contradiction_reason,
    user_pinned: row.user_pinned === true,
  }))

  const sorted = sortConnectionsForDisplay(mapped)
  return {
    connections: sorted.filter((e) => !e.contradiction),
    contradictions: sorted.filter((e) => e.contradiction),
  }
}
