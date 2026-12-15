import type { SupabaseClient } from '@supabase/supabase-js'
import {
  fetchActiveEdgesForUser,
  fetchLatestBridgeDevelopmentsForUser,
  fetchLatestDevelopmentsForIdeas,
} from '@/lib/data/fetch-scoped-bootstrap-rows'
import { normIdeaId } from '@/lib/dashboard/wire-edges'
import {
  fetchLatestProgressionByIdeaIds,
  type LatestProgressionSnapshot,
} from '@/lib/data/fetch-validator-output'
import { progressionMapToRecord } from '@/lib/data/progression-map'
import { fetchDashboardIdeasAndTrash } from '@/lib/ideas/fetch-dashboard-ideas'
import { IDEA_AGENT_STATUS_COLUMNS } from '@/lib/ideas/agent-output-status'
import {
  fetchThreadListForUser,
  fetchThreadMembershipsForUser,
  type ThreadMembershipJoinRow,
} from '@/lib/threads/list'
import type { ThreadListItem } from '@/lib/threads/types'

export type { LatestProgressionSnapshot }

const EDGE_ENDPOINT_IDEAS_SELECT =
  `id, raw_content, status, themes, created_at, agent_version, last_agent_run, contradiction_flag, project_name, is_parent, is_child, parent_idea_id, decomposition_order, connection_count, output_agent_gate, ${IDEA_AGENT_STATUS_COLUMNS}`

/** Rows returned for knowledge_graph_edges (shared by dashboard and graph). */
export type DashboardEdgeRow = {
  id: string
  source_idea_id: string
  target_idea_id: string
  strength_score: number | null
  contradiction: boolean | null
  contradiction_reason?: string | null
  insight: string | null
  insight_score: number | null
  relationship_why?: string | null
  feedback: 'helpful' | 'not_helpful' | null
  relationship_type?: string | null
  archived_at: string | null
  user_pinned?: boolean | null
  origin?: string | null
  exclude_from_agents?: boolean | null
  insight_locked?: boolean | null
  dismiss_reason?: string | null
}

/** Active idea row shape used by dashboard enrichment (matches DASHBOARD_IDEAS_SELECT). */
export type DashboardActiveIdeaRow = {
  id: string
  raw_content: string
  status?: string
  themes?: string[]
  created_at: string
  agent_version?: string | null
  last_agent_run?: string | null
  contradiction_flag?: boolean
  idea_intent?: 'generative' | 'reflective' | 'observational' | null
  posture?: 'open' | 'closed' | 'seeking' | null
  project_name?: string | null
  is_parent?: boolean
  is_child?: boolean
  parent_idea_id?: string | null
  decomposition_order?: number | null
  /** DB-maintained active edge count (migration 041). */
  connection_count?: number
  output_agent_gate?: { status?: string } | null
  developer_status?: string | null
  validator_status?: string | null
  advisor_status?: string | null
  analyst_status?: string | null
  executor_status?: string | null
  explainer_status?: string | null
}

export type DashboardTrashedIdeaRow = {
  id: string
  raw_content: string
  deletion_scheduled_at: string
  created_at: string
}

export type DashboardDevelopmentRow = {
  id: string
  idea_id: string
  suggested_angles: string
  opening_paragraph: string
  questions_to_explore: string[]
  generated_at: string
  version_number: number
  is_latest: boolean
  triggered_by: 'capture' | 'cron' | 'solo' | 'emerging' | 'orchestrator' | 'angle_rejection' | null
  triggered_score: number | null
  feedback: 'positive' | 'negative' | null
  development_mode: 'generative' | 'analytical' | 'conceptual' | null
  mode_output: Record<string, string> | null
}

export type DashboardThreadMembershipRow = ThreadMembershipJoinRow

export type BootstrapDashboardCoreResult = {
  activeIdeas: DashboardActiveIdeaRow[]
  /** Linked peers not in activeIdeas (e.g. pending delete) — for connection labels only */
  edgeNeighborIdeas: DashboardActiveIdeaRow[]
  trashedIdeas: DashboardTrashedIdeaRow[]
  edges: DashboardEdgeRow[]
  developments: DashboardDevelopmentRow[]
  bridgeDevelopments: Awaited<ReturnType<typeof fetchLatestBridgeDevelopmentsForUser>>
  latestProgressions: Record<string, LatestProgressionSnapshot>
  /** idea_id / thread_id / position only — not scores or confirmed_at. */
  threadMemberships: DashboardThreadMembershipRow[]
  /**
   * Same ThreadListItem shape and status filter as /threads/page.tsx.
   * Risk chips are unset in this phase (computeThreadRiskBatch is a follow-up).
   */
  threads: ThreadListItem[]
}

export type BootstrapDashboardCoreOptions = {
  /** When false, skips heavy idea_progressions output — filled client-side after paint. */
  includeProgressions?: boolean
}

/**
 * Dashboard core: ideas first, then edges, developments, bridges, and
 * thread memberships/list in one Promise.allSettled (not a second bootstrap).
 */
export async function bootstrapDashboardCore(
  supabase: SupabaseClient,
  userId: string,
  options: BootstrapDashboardCoreOptions = {}
): Promise<BootstrapDashboardCoreResult> {
  const includeProgressions = options.includeProgressions !== false
  const { ideas: ideasRows, trashedIdeas: trashedRows } = await fetchDashboardIdeasAndTrash(
    supabase,
    userId
  )

  const activeIdeas = (ideasRows ?? []) as DashboardActiveIdeaRow[]
  const activeNorms = new Set(activeIdeas.map(i => normIdeaId(i.id)))

  const [edgesResult, developmentsResult, bridgeResult, membershipsResult, threadsResult] =
    await Promise.allSettled([
      fetchActiveEdgesForUser(supabase, userId, new Set(activeIdeas.map(i => i.id))),
      fetchLatestDevelopmentsForIdeas(supabase, activeIdeas.map(i => i.id)),
      fetchLatestBridgeDevelopmentsForUser(supabase, userId),
      fetchThreadMembershipsForUser(supabase, userId),
      fetchThreadListForUser(supabase, userId),
    ])

  const edges =
    edgesResult.status === 'fulfilled'
      ? edgesResult.value
      : (console.error('[bootstrap-dashboard-core] edges:', edgesResult.reason),
        [] as DashboardEdgeRow[])
  const developments =
    developmentsResult.status === 'fulfilled'
      ? developmentsResult.value
      : (console.error(
          '[bootstrap-dashboard-core] developments:',
          developmentsResult.reason
        ),
        [] as DashboardDevelopmentRow[])
  const bridgeDevelopments =
    bridgeResult.status === 'fulfilled'
      ? bridgeResult.value
      : (console.error(
          '[bootstrap-dashboard-core] bridge_developments:',
          bridgeResult.reason
        ),
        [])
  const threadMemberships =
    membershipsResult.status === 'fulfilled'
      ? membershipsResult.value
      : (console.error(
          '[bootstrap-dashboard-core] thread_memberships:',
          membershipsResult.reason
        ),
        [] as DashboardThreadMembershipRow[])
  const threads =
    threadsResult.status === 'fulfilled'
      ? threadsResult.value
      : (console.error('[bootstrap-dashboard-core] threads:', threadsResult.reason),
        [] as ThreadListItem[])

  // Neighbors linked by edges but excluded from active list (e.g. pending-delete) still need labels in UI
  const endpointIds = new Set<string>()
  for (const edge of edges) {
    endpointIds.add(edge.source_idea_id)
    endpointIds.add(edge.target_idea_id)
  }
  const missingEndpointIds = [...endpointIds].filter(id => !activeNorms.has(normIdeaId(id)))
  let edgeNeighborIdeas: DashboardActiveIdeaRow[] = []
  if (missingEndpointIds.length > 0) {
    const { data: neighbors, error: neighborErr } = await supabase
      .from('ideas')
      .select(EDGE_ENDPOINT_IDEAS_SELECT)
      .in('id', missingEndpointIds)
    if (neighborErr) {
      console.error('[bootstrap-dashboard-core] edge endpoint ideas:', neighborErr.message)
    } else {
      edgeNeighborIdeas = (neighbors ?? []) as DashboardActiveIdeaRow[]
    }
  }

  const outputIdeaIds = Array.from(
    new Set([...activeIdeas, ...edgeNeighborIdeas].map((i) => i.id))
  )
  const latestProgressions = includeProgressions
    ? progressionMapToRecord(await fetchLatestProgressionByIdeaIds(supabase, outputIdeaIds))
    : {}

  return {
    activeIdeas,
    edgeNeighborIdeas,
    trashedIdeas: (trashedRows ?? []) as DashboardTrashedIdeaRow[],
    edges,
    developments,
    bridgeDevelopments,
    latestProgressions,
    threadMemberships,
    threads,
  }
}
