import { claimInsightForAgents } from '@/lib/claims'

export type RetrievedIdeaRef = {
  id: string
  content: string
  insight: string | null
  createdAt?: string | null
  themes?: string[]
  /** Total times this idea was retrieved across the user's explorations (includes current turn when live). */
  retrievalCount?: number
  lastRetrievedAt?: string | null
}

type IdeaMeta = {
  createdAt?: string | null
  themes?: string[]
  retrievalCount?: number
  lastRetrievedAt?: string | null
}

type EdgeLike = {
  source_idea_id: string
  target_idea_id: string
  insight: string | null
  relationship_type?: string | null
  contradiction?: boolean | null
}

export function mergeRetrievedIdeas(
  existing: RetrievedIdeaRef[],
  incoming: RetrievedIdeaRef[]
): RetrievedIdeaRef[] {
  const map = new Map(existing.map((idea) => [idea.id, idea]))
  for (const idea of incoming) {
    map.set(idea.id, idea)
  }
  return Array.from(map.values())
}

export function resolveInsightForIdea(
  ideaId: string,
  sessionIdeaId: string | null,
  edges: EdgeLike[]
): string | null {
  if (sessionIdeaId) {
    for (const edge of edges) {
      const isPair =
        (edge.source_idea_id === sessionIdeaId && edge.target_idea_id === ideaId) ||
        (edge.source_idea_id === ideaId && edge.target_idea_id === sessionIdeaId)
      if (isPair) return claimInsightForAgents(edge)
    }
    return null
  }

  for (const edge of edges) {
    if (edge.source_idea_id === ideaId || edge.target_idea_id === ideaId) {
      return claimInsightForAgents(edge)
    }
  }
  return null
}

export function resolveRetrievedIdeas(
  ideaIds: string[],
  ideaContentById: Map<string, string>,
  edges: EdgeLike[],
  sessionIdeaId: string | null,
  ideaMetaById: Map<string, IdeaMeta> = new Map()
): RetrievedIdeaRef[] {
  const results: RetrievedIdeaRef[] = []
  for (const id of ideaIds) {
    const content = ideaContentById.get(id)
    if (!content) continue
    const meta = ideaMetaById.get(id)
    results.push({
      id,
      content,
      insight: resolveInsightForIdea(id, sessionIdeaId, edges),
      createdAt: meta?.createdAt ?? null,
      themes: meta?.themes,
      retrievalCount: meta?.retrievalCount,
      lastRetrievedAt: meta?.lastRetrievedAt ?? null,
    })
  }
  return results
}

export function attachRetrievedIdeasToMessages<
  T extends {
    role: 'user' | 'assistant'
    content: string
    turnNumber?: number
    retrieved_idea_ids?: string[] | null
    createdAt?: string
    streamStatus?: string | null
  }
>(
  rows: T[],
  ideaContentById: Map<string, string>,
  edges: EdgeLike[],
  sessionIdeaId: string | null,
  ideaMetaById: Map<string, IdeaMeta> = new Map()
): Array<{
  role: 'user' | 'assistant'
  content: string
  turnNumber?: number
  retrievedIdeas?: RetrievedIdeaRef[]
  createdAt?: string
  streamStatus?: string | null
}> {
  const messages: Array<{
    role: 'user' | 'assistant'
    content: string
    turnNumber?: number
    retrievedIdeas?: RetrievedIdeaRef[]
    createdAt?: string
    streamStatus?: string | null
  }> = []
  let pendingIds: string[] = []

  for (const row of rows) {
    if (row.role === 'user') {
      pendingIds = row.retrieved_idea_ids ?? []
      messages.push({
        role: 'user',
        content: row.content,
        ...(typeof row.turnNumber === 'number' ? { turnNumber: row.turnNumber } : {}),
        ...(row.createdAt ? { createdAt: row.createdAt } : {}),
        ...(row.streamStatus != null ? { streamStatus: row.streamStatus } : {}),
      })
      continue
    }

    const retrievedIdeas = resolveRetrievedIdeas(
      pendingIds,
      ideaContentById,
      edges,
      sessionIdeaId,
      ideaMetaById
    )
    messages.push({
      role: 'assistant',
      content: row.content,
      ...(typeof row.turnNumber === 'number' ? { turnNumber: row.turnNumber } : {}),
      ...(retrievedIdeas.length > 0 ? { retrievedIdeas } : {}),
      ...(row.createdAt ? { createdAt: row.createdAt } : {}),
      ...(row.streamStatus != null ? { streamStatus: row.streamStatus } : {}),
    })
    pendingIds = []
  }

  return messages
}

export function collectSessionRetrievedIdeas(
  messages: Array<{ retrievedIdeas?: RetrievedIdeaRef[] }>
): RetrievedIdeaRef[] {
  return mergeRetrievedIdeas(
    [],
    messages.flatMap((message) => message.retrievedIdeas ?? [])
  )
}
