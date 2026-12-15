import type { SupabaseClient } from '@supabase/supabase-js'
import type { DashboardDevelopmentRow, DashboardEdgeRow } from '@/lib/data/bootstrap-dashboard-core'
import { normIdeaId } from '@/lib/dashboard/wire-edges'

const IDEA_ID_CHUNK = 150

/** PostgREST default max rows per request — must paginate above this. */
const EDGE_PAGE_SIZE = 1000

const EDGE_SELECT =
  'id, source_idea_id, target_idea_id, strength_score, contradiction, contradiction_reason, insight, insight_score, relationship_why, feedback, relationship_type, archived_at, user_pinned, origin, exclude_from_agents, insight_locked, dismiss_reason'

const DEVELOPMENT_SELECT =
  'id, idea_id, suggested_angles, opening_paragraph, questions_to_explore, generated_at, version_number, is_latest, triggered_by, triggered_score, feedback, development_mode, mode_output'

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size))
  }
  return out
}

function isMissingUserIdColumn(error: { message?: string } | null): boolean {
  const msg = error?.message ?? ''
  return msg.includes('user_id') && msg.includes('does not exist')
}

type EdgePageResult = { data: DashboardEdgeRow[] | null; error: { message?: string } | null }

/** Fetch all matching edge rows, paging past the 1k PostgREST cap. */
async function fetchAllEdgePages(
  fetchPage: (from: number, to: number) => Promise<EdgePageResult>
): Promise<DashboardEdgeRow[]> {
  const all: DashboardEdgeRow[] = []
  let offset = 0

  for (;;) {
    const { data, error } = await fetchPage(offset, offset + EDGE_PAGE_SIZE - 1)
    if (error) throw new Error(`edges: ${error.message}`)
    const batch = data ?? []
    all.push(...batch)
    if (batch.length < EDGE_PAGE_SIZE) break
    offset += EDGE_PAGE_SIZE
  }

  return all
}

/** Fallback before migration 026: scope by idea endpoints instead of user_id. */
async function fetchActiveEdgesBySourceIdeaIds(
  supabase: SupabaseClient,
  activeIdeaIds: Set<string>,
  options?: { onlyNullUserId?: boolean }
): Promise<DashboardEdgeRow[]> {
  const ideaIds = [...activeIdeaIds]
  if (!ideaIds.length) return []

  const edgeById = new Map<string, DashboardEdgeRow>()

  for (const ids of chunk(ideaIds, IDEA_ID_CHUNK)) {
    const [asSource, asTarget] = await Promise.all([
      fetchAllEdgePages(async (from, to) => {
        let q = supabase
          .from('knowledge_graph_edges')
          .select(EDGE_SELECT)
          .in('source_idea_id', ids)
          .is('archived_at', null)
          .order('id', { ascending: true })
          .range(from, to)
        if (options?.onlyNullUserId) q = q.is('user_id', null)
        const { data, error } = await q
        return { data: (data ?? []) as DashboardEdgeRow[], error }
      }),
      fetchAllEdgePages(async (from, to) => {
        let q = supabase
          .from('knowledge_graph_edges')
          .select(EDGE_SELECT)
          .in('target_idea_id', ids)
          .is('archived_at', null)
          .order('id', { ascending: true })
          .range(from, to)
        if (options?.onlyNullUserId) q = q.is('user_id', null)
        const { data, error } = await q
        return { data: (data ?? []) as DashboardEdgeRow[], error }
      }),
    ])

    for (const row of [...asSource, ...asTarget]) {
      edgeById.set(row.id, row)
    }
  }

  const activeNorms = new Set([...activeIdeaIds].map(normIdeaId))
  return [...edgeById.values()].filter(
    e =>
      activeNorms.has(normIdeaId(e.source_idea_id)) ||
      activeNorms.has(normIdeaId(e.target_idea_id))
  )
}

/** Active edges for dashboard/graph bootstrap — scoped to active idea endpoints only. */
export async function fetchActiveEdgesForUser(
  supabase: SupabaseClient,
  _userId: string,
  activeIdeaIds: Set<string>
): Promise<DashboardEdgeRow[]> {
  if (activeIdeaIds.size === 0) return []

  // Never load the full user edge table (2k+ rows). Scope to active dashboard ideas
  // so bootstrap stays fast and is not invalidated by concurrent tagger writes.
  let rows = await fetchActiveEdgesBySourceIdeaIds(supabase, activeIdeaIds)

  // Merge legacy rows where user_id is NULL (common on pre-migration semantic edges).
  try {
    const legacyRows = await fetchActiveEdgesBySourceIdeaIds(supabase, activeIdeaIds, {
      onlyNullUserId: true,
    })
    if (legacyRows.length > 0) {
      const byId = new Map(rows.map(r => [r.id, r]))
      for (const row of legacyRows) byId.set(row.id, row)
      rows = [...byId.values()]
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    if (!isMissingUserIdColumn({ message })) throw err
  }

  const invalid = rows.filter(e => !e.source_idea_id || !e.target_idea_id).length
  if (invalid > 0) {
    console.warn(`[fetchActiveEdgesForUser] ${invalid} edges missing source/target ids`)
  }

  return rows
}

/** Latest development per idea only — full history loaded on demand in IdeaPanel. */
export async function fetchLatestDevelopmentsForIdeas(
  supabase: SupabaseClient,
  ideaIds: string[]
): Promise<DashboardDevelopmentRow[]> {
  if (!ideaIds.length) return []

  const rows: DashboardDevelopmentRow[] = []

  for (const ids of chunk(ideaIds, IDEA_ID_CHUNK)) {
    const { data, error } = await supabase
      .from('developments')
      .select(DEVELOPMENT_SELECT)
      .in('idea_id', ids)
      .eq('is_latest', true)

    if (error) {
      console.error('[fetchLatestDevelopmentsForIdeas]', error.message)
      return rows
    }
    rows.push(...((data ?? []) as DashboardDevelopmentRow[]))
  }

  return rows
}

/** Latest bridge development per idea — used for Meridian paths. */
export async function fetchLatestBridgeDevelopmentsForUser(
  supabase: SupabaseClient,
  userId: string
): Promise<
  Array<{
    id: string
    idea_id: string
    path: 'develop' | 'explore'
    triggered_by: string | null
    generic_development: string | null
    rational_thread: string | null
    whats_underneath: string | null
    explorer_bridge: unknown
  }>
> {
  const { data, error } = await supabase
    .from('bridge_developments')
    .select(
      'id, idea_id, path, triggered_by, generic_development, rational_thread, whats_underneath, explorer_bridge'
    )
    .eq('user_id', userId)
    .eq('is_latest', true)

  if (error) {
    console.error('[fetchLatestBridgeDevelopmentsForUser]', error.message)
    return []
  }

  return (data ?? []) as Array<{
    id: string
    idea_id: string
    path: 'develop' | 'explore'
    triggered_by: string | null
    generic_development: string | null
    rational_thread: string | null
    whats_underneath: string | null
    explorer_bridge: unknown
  }>
}

export type IdeaDevelopmentVersionRow = DashboardDevelopmentRow

/** All versions for one idea — call when the thinker opens idea detail / version history. */
export async function fetchIdeaDevelopmentVersions(
  supabase: SupabaseClient,
  ideaId: string
): Promise<IdeaDevelopmentVersionRow[]> {
  const { data, error } = await supabase
    .from('developments')
    .select(DEVELOPMENT_SELECT)
    .eq('idea_id', ideaId)
    .order('version_number', { ascending: false })

  if (error) throw new Error(`development versions: ${error.message}`)
  return (data ?? []) as IdeaDevelopmentVersionRow[]
}
