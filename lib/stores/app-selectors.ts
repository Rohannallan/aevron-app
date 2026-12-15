import type { Development } from '@/app/dashboard/_components/types'
import type { GraphPageEdgeRow, GraphPageIdeaRow } from '@/lib/data/bootstrap-graph-page'
import type { AppBootstrapResult } from '@/lib/data/bootstrap-app'
import { edgeEndpoints, normIdeaId } from '@/lib/dashboard/wire-edges'

function toGraphIdeaRow(
  idea: AppBootstrapResult['activeIdeas'][number],
  userId: string,
  threadId: string | null
): GraphPageIdeaRow {
  return {
    id: idea.id,
    raw_content: idea.raw_content,
    status: idea.status ?? null,
    themes: (idea.themes as string[] | null) ?? null,
    contradiction_flag: idea.contradiction_flag ?? null,
    idea_intent: idea.idea_intent ?? null,
    posture: idea.posture ?? null,
    created_at: idea.created_at,
    last_agent_run: idea.last_agent_run ?? null,
    user_id: userId,
    connection_count:
      typeof idea.connection_count === 'number' ? idea.connection_count : undefined,
    is_parent: idea.is_parent ?? false,
    is_child: idea.is_child ?? false,
    parent_idea_id: idea.parent_idea_id ?? null,
    project_name: idea.project_name ?? null,
    thread_id: threadId,
  }
}

export function selectGraphSnapshot(
  data: Pick<
    AppBootstrapResult,
    'activeIdeas' | 'edgeNeighborIdeas' | 'edges' | 'developments'
  > & {
    threadMemberships?: AppBootstrapResult['threadMemberships']
  },
  userId: string
): {
  ideas: GraphPageIdeaRow[]
  edges: GraphPageEdgeRow[]
  developments: Development[]
} {
  const threadIdByNorm = new Map<string, string>()
  for (const membership of data.threadMemberships ?? []) {
    const key = normIdeaId(membership.idea_id)
    if (!threadIdByNorm.has(key)) {
      threadIdByNorm.set(key, membership.thread_id)
    }
  }
  const threadIdFor = (ideaId: string): string | null =>
    threadIdByNorm.get(normIdeaId(ideaId)) ?? null

  const ideaById = new Map<string, GraphPageIdeaRow>()
  for (const idea of data.activeIdeas) {
    ideaById.set(normIdeaId(idea.id), toGraphIdeaRow(idea, userId, threadIdFor(idea.id)))
  }
  for (const neighbor of data.edgeNeighborIdeas ?? []) {
    const norm = normIdeaId(neighbor.id)
    if (!ideaById.has(norm)) {
      ideaById.set(norm, toGraphIdeaRow(neighbor, userId, threadIdFor(neighbor.id)))
    }
  }
  const listedNorms = new Set(data.activeIdeas.map(i => normIdeaId(i.id)))

  for (const edge of data.edges ?? []) {
    const ep = edgeEndpoints(edge)
    if (!ep) continue
    for (const endpoint of [ep.source, ep.target] as const) {
      const norm = normIdeaId(endpoint)
      if (!norm || ideaById.has(norm)) continue
      ideaById.set(norm, {
        id: endpoint,
        raw_content: 'Linked thought',
        status: null,
        themes: null,
        contradiction_flag: null,
        created_at: new Date(0).toISOString(),
        last_agent_run: null,
        user_id: userId,
        thread_id: threadIdFor(endpoint),
      })
    }
  }

  const ideas = [...ideaById.values()]
  const normToId = new Map<string, string>()
  for (const [norm, row] of ideaById.entries()) {
    normToId.set(norm, row.id)
  }

  const edges: GraphPageEdgeRow[] = (data.edges ?? [])
    .map(e => {
      const ep = edgeEndpoints(e)
      if (!ep) return null
      const sourceId = normToId.get(normIdeaId(ep.source))
      const targetId = normToId.get(normIdeaId(ep.target))
      if (!sourceId || !targetId) return null
      return {
        id: e.id,
        source_idea_id: sourceId,
        target_idea_id: targetId,
        strength_score: Number(e.strength_score ?? 0),
        contradiction: e.contradiction ?? null,
        insight: e.insight ?? null,
        insight_score: e.insight_score ?? null,
        feedback: e.feedback ?? null,
        relationship_type: e.relationship_type ?? null,
      }
    })
    .filter((row): row is GraphPageEdgeRow => row !== null)

  const developments = (data.developments ?? []).filter(d =>
    listedNorms.has(normIdeaId(d.idea_id))
  ) as Development[]

  return { ideas, edges, developments }
}
