import type {
  BridgeDevelopment,
  Connection,
  Development,
  IdeaData,
  PendingDeleteIdea,
} from '@/app/dashboard/_components/types'
import type {
  DashboardActiveIdeaRow,
  DashboardDevelopmentRow,
  DashboardEdgeRow,
  DashboardThreadMembershipRow,
} from '@/lib/data/bootstrap-dashboard-core'
import {
  buildIdeaLabelMaps,
  canonicalIdeaId,
  edgeEndpoints,
  labelForIdeaId,
  normIdeaId,
} from '@/lib/dashboard/wire-edges'
import type { LatestProgressionSnapshot } from '@/lib/data/fetch-validator-output'
import {
  asProgressionMap,
  type ProgressionMapLike,
} from '@/lib/data/progression-map'
import { qualifiesForDevelopedSection } from '@/lib/ideas/agent-output-status'
import { sortConnectionsForDisplay } from '@/lib/connections/sort-connections-for-display'
import type { ThreadListItem } from '@/lib/threads/types'

export type LatestDevelopmentBanner = {
  ideaId: string
  ideaContent: string
  angles: string[]
  questions: string[]
  preview?: string | null
} | null

function firstBannerSentence(text: string): string {
  const t = text.trim()
  if (!t) return ''
  const match = t.match(/^[^.!?]+[.!?]/)
  return match ? match[0].trim() : t.slice(0, 220)
}

function progressionBannerFields(
  snapshot: LatestProgressionSnapshot
): Pick<NonNullable<LatestDevelopmentBanner>, 'angles' | 'questions' | 'preview'> {
  const o = snapshot.output
  switch (snapshot.agent_type) {
    case 'developer': {
      const angles = String(o.suggested_angles ?? '')
        .split('\n\n')
        .filter(Boolean)
      const preview = o.opening_paragraph ? String(o.opening_paragraph) : null
      return { angles, questions: [], preview: angles.length ? null : preview }
    }
    case 'validator':
      return {
        angles: [],
        questions: [],
        preview: firstBannerSentence(String(o.verdict_reasoning ?? '')) || null,
      }
    case 'advisor':
      return {
        angles: [],
        questions: [],
        preview: firstBannerSentence(String(o.recommendation_reasoning ?? '')) || null,
      }
    case 'analyst':
      return {
        angles: [],
        questions: [],
        preview: String(o.hidden_signal ?? '').trim().slice(0, 220) || null,
      }
    case 'executor': {
      const artifact = o.artifact as { first_action?: string } | undefined
      const firstAction = artifact?.first_action
        ? String(artifact.first_action)
        : String(o.first_action ?? '')
      return { angles: [], questions: [], preview: firstAction.trim() || null }
    }
    case 'explainer':
      return {
        angles: [],
        questions: [],
        preview: String(o.understanding_gap ?? '').trim().slice(0, 220) || null,
      }
    default:
      return { angles: [], questions: [], preview: null }
  }
}

export type DashboardViewModel = {
  allIdeas: IdeaData[]
  developedIdeas: IdeaData[]
  trashedIdeas: PendingDeleteIdea[]
  developedCount: number
  connectionsFound: number
  contradictions: { id: string; raw_content: string }[]
  latestDevelopment: LatestDevelopmentBanner
  /** Same list-level threads as /threads home (risk chips unset this phase). */
  threads: ThreadListItem[]
}

/** One entry per connected idea — highest strength wins when multiple edges exist. */
function dedupeConnectionsByIdeaId(connections: Connection[]): Connection[] {
  return sortConnectionsForDisplay(
    Array.from(
      connections.reduce((map, conn) => {
        const existing = map.get(conn.ideaId)
        if (!existing || conn.strength_score > existing.strength_score) {
          map.set(conn.ideaId, conn)
        }
        return map
      }, new Map<string, Connection>())
    ).map(([, conn]) => conn)
  )
}

type BridgeDevelopmentRow = {
  id: string
  idea_id: string
  path: 'develop' | 'explore'
  triggered_by: string | null
  generic_development: string | null
  rational_thread: string | null
  whats_underneath: string | null
  explorer_bridge: unknown
}

function normalizeBridgeDevelopment(row: BridgeDevelopmentRow): BridgeDevelopment {
  const bridge = row.explorer_bridge
  return {
    id: row.id,
    idea_id: row.idea_id,
    path: row.path,
    triggered_by: row.triggered_by ?? '',
    generic_development: row.generic_development,
    rational_thread: row.rational_thread,
    whats_underneath: row.whats_underneath,
    explorer_bridge:
      bridge == null
        ? null
        : typeof bridge === 'string'
          ? bridge
          : JSON.stringify(bridge),
  }
}

/**
 * Pure aggregation of dashboard lists and banner stats from core rows.
 * Mirrors the previous server component logic in `app/dashboard/page.tsx`.
 */
export function buildDashboardViewModel(
  ideas: DashboardActiveIdeaRow[],
  edges: DashboardEdgeRow[],
  developments: DashboardDevelopmentRow[],
  trashedIdeas: PendingDeleteIdea[],
  lastVisited: string | null,
  edgeNeighborIdeas: DashboardActiveIdeaRow[] = [],
  nowMs: number = Date.now(),
  bridgeDevelopments?: BridgeDevelopmentRow[],
  latestProgressionsInput: ProgressionMapLike = new Map(),
  threadMemberships: DashboardThreadMembershipRow[] = [],
  threads: ThreadListItem[] = []
): DashboardViewModel {
  const latestProgressions = asProgressionMap(latestProgressionsInput)
  const activeIdeaIds = new Set(ideas.map(i => normIdeaId(i.id)))
  const canonicalId = new Map(ideas.map(i => [normIdeaId(i.id), i.id]))
  const labels = buildIdeaLabelMaps(ideas, edgeNeighborIdeas)

  const devMap = new Map<string, Development[]>()
  for (const d of developments) {
    const key = normIdeaId(d.idea_id)
    const existing = devMap.get(key) ?? []
    existing.push(d as Development)
    devMap.set(key, existing)
  }

  const qualifiesForDevelopedByNorm = new Map<string, boolean>()
  for (const idea of [...ideas, ...edgeNeighborIdeas]) {
    const ideaNorm = normIdeaId(idea.id)
    const progression = latestProgressions.get(idea.id)
    qualifiesForDevelopedByNorm.set(
      ideaNorm,
      qualifiesForDevelopedSection({
        ...idea,
        developments: devMap.get(ideaNorm) ?? [],
        latest_agent_type: progression?.agent_type ?? null,
      })
    )
  }

  const connectionCounts = new Map<string, number>()
  const connectionsMap = new Map<string, Connection[]>()

  for (const edge of edges) {
    const ep = edgeEndpoints(edge)
    if (!ep) continue

    const sourceNorm = normIdeaId(ep.source)
    const targetNorm = normIdeaId(ep.target)
    const sourceListed = activeIdeaIds.has(sourceNorm)
    const targetListed = activeIdeaIds.has(targetNorm)
    if (!sourceListed && !targetListed) continue

    const score = Number(edge.strength_score ?? 0)
    const sourceId = canonicalIdeaId(sourceNorm, labels, canonicalId, ep.source)
    const targetId = canonicalIdeaId(targetNorm, labels, canonicalId, ep.target)

    if (sourceListed) {
      connectionCounts.set(sourceNorm, (connectionCounts.get(sourceNorm) ?? 0) + 1)
      const arr = connectionsMap.get(sourceNorm) ?? []
      arr.push({
        edgeId: edge.id,
        ideaId: targetId,
        title: labelForIdeaId(labels, targetId),
        raw_content: labelForIdeaId(labels, targetId),
        status: labels.statusById.get(normIdeaId(targetId)) ?? 'raw',
        has_agent_output: qualifiesForDevelopedByNorm.get(normIdeaId(targetId)) ?? false,
        strength_score: score,
        insight: (edge.insight as string | null) ?? null,
        insight_score: (edge.insight_score as number | null) ?? null,
        contradiction: Boolean(edge.contradiction),
        contradiction_reason: (edge.contradiction_reason as string | null) ?? null,
        feedback: edge.feedback ?? null,
        relationship_type: edge.relationship_type ?? null,
        user_pinned: Boolean(edge.user_pinned),
        origin: edge.origin ?? null,
        exclude_from_agents: Boolean(edge.exclude_from_agents),
        anchorIsEdgeSource: true,
        relationship_why: (edge.relationship_why as string | null) ?? null,
      })
      connectionsMap.set(sourceNorm, arr)
    }

    if (targetListed) {
      connectionCounts.set(targetNorm, (connectionCounts.get(targetNorm) ?? 0) + 1)
      const arr = connectionsMap.get(targetNorm) ?? []
      arr.push({
        edgeId: edge.id,
        ideaId: sourceId,
        title: labelForIdeaId(labels, sourceId),
        raw_content: labelForIdeaId(labels, sourceId),
        status: labels.statusById.get(normIdeaId(sourceId)) ?? 'raw',
        has_agent_output: qualifiesForDevelopedByNorm.get(normIdeaId(sourceId)) ?? false,
        strength_score: score,
        insight: (edge.insight as string | null) ?? null,
        insight_score: (edge.insight_score as number | null) ?? null,
        contradiction: Boolean(edge.contradiction),
        contradiction_reason: (edge.contradiction_reason as string | null) ?? null,
        feedback: edge.feedback ?? null,
        relationship_type: edge.relationship_type ?? null,
        user_pinned: Boolean(edge.user_pinned),
        origin: edge.origin ?? null,
        exclude_from_agents: Boolean(edge.exclude_from_agents),
        anchorIsEdgeSource: false,
        relationship_why: (edge.relationship_why as string | null) ?? null,
      })
      connectionsMap.set(targetNorm, arr)
    }
  }

  for (const [ideaNorm, connections] of connectionsMap) {
    connectionsMap.set(ideaNorm, dedupeConnectionsByIdeaId(connections))
  }

  const bridgeDevByIdeaId = new Map(
    (bridgeDevelopments ?? []).map((bd) => [bd.idea_id, normalizeBridgeDevelopment(bd)])
  )

  const threadIdByIdeaNorm = new Map<string, string>()
  for (const membership of threadMemberships) {
    const key = normIdeaId(membership.idea_id)
    if (!threadIdByIdeaNorm.has(key)) {
      threadIdByIdeaNorm.set(key, membership.thread_id)
    }
  }
  const threadById = new Map(threads.map((thread) => [thread.id, thread]))

  const allIdeas: IdeaData[] = ideas.map(idea => {
    const ideaNorm = normIdeaId(idea.id)
    const fromEdges = connectionCounts.get(ideaNorm) ?? 0
    const fromDb =
      typeof idea.connection_count === 'number' && Number.isFinite(idea.connection_count)
        ? Math.max(0, Math.floor(idea.connection_count))
        : null
    const progression = latestProgressions.get(idea.id)
    const threadId = threadIdByIdeaNorm.get(ideaNorm) ?? null
    return {
      id: idea.id,
      raw_content: idea.raw_content,
      status: idea.status ?? 'raw',
      developer_status: idea.developer_status ?? null,
      validator_status: idea.validator_status ?? null,
      advisor_status: idea.advisor_status ?? null,
      analyst_status: idea.analyst_status ?? null,
      executor_status: idea.executor_status ?? null,
      explainer_status: idea.explainer_status ?? null,
      latest_agent_type: progression?.agent_type ?? null,
      latest_progression_output: progression?.output ?? null,
      themes: (idea.themes as string[]) ?? [],
      created_at: idea.created_at,
      last_agent_run: idea.last_agent_run ?? null,
      contradiction_flag: idea.contradiction_flag ?? false,
      project_name: idea.project_name ?? null,
      is_parent: idea.is_parent ?? false,
      is_child: idea.is_child ?? false,
      parent_idea_id: idea.parent_idea_id ?? null,
      decomposition_order: idea.decomposition_order ?? null,
      // SQL column is source of truth for card badges/filters; edge list still powers popover.
      connectionCount: fromDb ?? fromEdges,
      connections: connectionsMap.get(ideaNorm) ?? [],
      developments: devMap.get(ideaNorm) ?? [],
      bridge_development: bridgeDevByIdeaId.get(idea.id) ?? null,
      thread_id: threadId,
      thread: threadId ? (threadById.get(threadId) ?? null) : null,
      output_agent_gate:
        idea.output_agent_gate &&
        typeof idea.output_agent_gate === 'object' &&
        typeof (idea.output_agent_gate as { status?: unknown }).status === 'string'
          ? { status: (idea.output_agent_gate as { status: string }).status }
          : null,
    }
  })

  const ideasById = new Map(allIdeas.map(i => [i.id, i]))
  for (const idea of allIdeas) {
    if (idea.is_child && idea.parent_idea_id) {
      const parent = ideasById.get(idea.parent_idea_id)
      if (parent?.project_name) {
        idea.project_name = parent.project_name
      }
    }
  }

  const developedIdeas = allIdeas.filter(qualifiesForDevelopedSection)

  const twentyFourHoursAgo = new Date(nowMs - 24 * 60 * 60 * 1000)
  const lastVisitedDate = lastVisited ? new Date(lastVisited) : null
  const bannerThreshold =
    lastVisitedDate && lastVisitedDate < twentyFourHoursAgo ? lastVisitedDate : twentyFourHoursAgo

  // Count ideas with any agent output since last visit
  // Includes both Developer (developments table) and all other agents (idea_progressions)
  const recentDevelopmentIdeaIds = new Set(
    developments
      .filter(
        d =>
          d.idea_id &&
          activeIdeaIds.has(normIdeaId(d.idea_id)) &&
          d.generated_at &&
          new Date(d.generated_at) > bannerThreshold
      )
      .map(d => normIdeaId(d.idea_id))
  )

  const recentProgressionIdeaIds = new Set(
    [...latestProgressions.entries()]
      .filter(
        ([ideaId, progression]) =>
          activeIdeaIds.has(normIdeaId(ideaId)) &&
          progression.created_at &&
          new Date(progression.created_at) > bannerThreshold
      )
      .map(([ideaId]) => normIdeaId(ideaId))
  )

  const developedCount = new Set([
    ...recentDevelopmentIdeaIds,
    ...recentProgressionIdeaIds,
  ]).size

  const recentlyProcessedIds = new Set(
    ideas.filter(i => i.last_agent_run && new Date(i.last_agent_run) > bannerThreshold).map(i => i.id)
  )
  const recentNorm = new Set([...recentlyProcessedIds].map(normIdeaId))
  const connectionsFound = edges.filter(e => {
    const ep = edgeEndpoints(e)
    if (!ep) return false
    const touchesListed =
      activeIdeaIds.has(normIdeaId(ep.source)) || activeIdeaIds.has(normIdeaId(ep.target))
    if (!touchesListed) return false
    const sourceRecent = recentNorm.has(normIdeaId(ep.source))
    const targetRecent = recentNorm.has(normIdeaId(ep.target))
    return sourceRecent || targetRecent
  }).length

  const contradictions = ideas
    .filter(i => i.contradiction_flag)
    .map(i => ({ id: i.id, raw_content: i.raw_content }))

  const latestDevRow =
    [...developments]
      .filter(d => d.generated_at && d.idea_id && activeIdeaIds.has(normIdeaId(d.idea_id)))
      .sort((a, b) => new Date(b.generated_at).getTime() - new Date(a.generated_at).getTime())[0] ?? null

  const latestProgressionEntry = [...latestProgressions.entries()]
    .filter(([ideaId]) => activeIdeaIds.has(normIdeaId(ideaId)))
    .sort((a, b) => new Date(b[1].created_at).getTime() - new Date(a[1].created_at).getTime())[0] ?? null

  const progressionWins =
    latestProgressionEntry != null &&
    (latestDevRow == null ||
      new Date(latestProgressionEntry[1].created_at) > new Date(latestDevRow.generated_at))

  const latestDevelopment: LatestDevelopmentBanner = (() => {
    if (!latestDevRow && !latestProgressionEntry) return null

    if (progressionWins && latestProgressionEntry) {
      const ideaId = latestProgressionEntry[0]
      const fields = progressionBannerFields(latestProgressionEntry[1])
      return {
        ideaId,
        ideaContent: labelForIdeaId(labels, ideaId),
        ...fields,
      }
    }

    if (latestDevRow) {
      return {
        ideaId: latestDevRow.idea_id,
        ideaContent: labelForIdeaId(labels, latestDevRow.idea_id),
        angles: (latestDevRow.suggested_angles ?? '').split('\n\n').filter(Boolean),
        questions: (latestDevRow.questions_to_explore as string[]) ?? [],
        preview: null,
      }
    }

    return null
  })()

  return {
    allIdeas,
    developedIdeas,
    trashedIdeas,
    developedCount,
    connectionsFound,
    contradictions,
    latestDevelopment,
    threads,
  }
}
