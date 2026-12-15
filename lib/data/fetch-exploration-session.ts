import type { SupabaseClient } from '@supabase/supabase-js'
import type { ExplorationSession } from '@/app/agents/explorer-types'
import {
  attachRetrievedIdeasToMessages,
  type RetrievedIdeaRef,
} from '@/lib/exploration/retrieved-ideas'
import { fetchIdeaRetrievalStats } from '@/lib/exploration/idea-retrieval-stats'
import { hydrateSessionPipelineFollowups } from '@/lib/exploration/pipeline-reconciliation'
import { loadSessionMessageRange } from '@/lib/exploration/recent-messages'
import { buildInquirySnapshot, type InquirySnapshot } from '@/lib/exploration/inquiry-snapshot'

export type { RetrievedIdeaRef }

export type ExplorationSessionMessage = {
  id?: string
  role: 'user' | 'assistant'
  content: string
  turnNumber?: number
  retrievedIdeas?: RetrievedIdeaRef[]
  createdAt?: string
  /** From session_messages.stream_status — empty assistants often mean still streaming. */
  streamStatus?: string | null
}

export type ExplorationClientSession = Pick<ExplorationSession,
  'id' | 'idea_id' | 'entry_angle' | 'entry_type' | 'turn_count' | 'started_at' | 'status'> & { inquiry: InquirySnapshot }

export type ExplorationSessionPageData = {
  session: ExplorationClientSession
  idea: { id: string; raw_content: string; themes: string[] | null } | null
  messages: ExplorationSessionMessage[]
  olderCursor: number | null
  /** Capture left this session unopened, with static context already stored. */
  preparedCapture: boolean
}

export async function fetchExplorationSessionPage(
  supabase: SupabaseClient,
  sessionId: string,
  userId: string,
  beforeTurn?: number
): Promise<ExplorationSessionPageData | null> {
  // Only the columns this page needs — `state` stays server-side and is
  // projected into `inquiry` below, never shipped whole to the client.
  const { data: session } = await supabase
    .from('exploration_sessions')
    .select(
      'id, idea_id, entry_angle, entry_type, turn_count, started_at, status, state, persist_decision'
    )
    .eq('id', sessionId)
    .eq('user_id', userId)
    .is('deleted_at', null)
    .single()

  if (!session) return null

  const hydratedSession = await hydrateSessionPipelineFollowups(
    supabase,
    session as ExplorationSession
  )

  const { data: latest } = await supabase.from('session_messages').select('turn_number')
    .eq('session_id', sessionId).order('turn_number', { ascending: false }).limit(1).maybeSingle()
  const throughTurn = beforeTurn === undefined ? (latest?.turn_number ?? 0) : beforeTurn - 1
  const fromTurn = Math.max(1, throughTurn - 11)
  const [{ data: idea }, messageRows] = await Promise.all([
    hydratedSession.idea_id
      ? supabase
          .from('ideas')
          .select('id, raw_content, themes')
          .eq('id', hydratedSession.idea_id)
          .single()
      : Promise.resolve({ data: null }),
    throughTurn > 0 ? loadSessionMessageRange(sessionId, supabase, fromTurn, throughTurn) : Promise.resolve([]),
  ])

  const rows = messageRows ?? []
  const retrievedIds = new Set<string>()
  for (const row of rows) {
    for (const id of (row.retrieved_idea_ids as string[] | null) ?? []) {
      retrievedIds.add(id)
    }
  }

  let ideaContentById = new Map<string, string>()
  let ideaMetaById = new Map<
    string,
    { createdAt?: string | null; themes?: string[]; retrievalCount?: number; lastRetrievedAt?: string | null }
  >()
  let edges: Array<{
    source_idea_id: string
    target_idea_id: string
    insight: string | null
    relationship_type: string | null
    contradiction: boolean | null
  }> = []

  if (retrievedIds.size > 0) {
    const ids = [...retrievedIds]
    const [{ data: retrievedIdeas }, { data: edgeRows }, retrievalStats] = await Promise.all([
      supabase.from('ideas').select('id, raw_content, created_at, themes').in('id', ids),
      session.idea_id
        ? supabase
            .from('knowledge_graph_edges')
            .select('source_idea_id, target_idea_id, insight, relationship_type, contradiction')
            .or(
              ids
                .map(
                  (id) =>
                    `and(source_idea_id.eq.${session.idea_id},target_idea_id.eq.${id}),` +
                    `and(source_idea_id.eq.${id},target_idea_id.eq.${session.idea_id})`
                )
                .join(',')
            )
            .is('archived_at', null)
        : supabase
            .from('knowledge_graph_edges')
            .select('source_idea_id, target_idea_id, insight, relationship_type, contradiction')
            .or(ids.map((id) => `source_idea_id.eq.${id},target_idea_id.eq.${id}`).join(','))
            .is('archived_at', null),
      fetchIdeaRetrievalStats(supabase, userId, ids),
    ])

    ideaContentById = new Map(
      (retrievedIdeas ?? []).map((row) => [row.id as string, row.raw_content as string])
    )
    ideaMetaById = new Map(
      (retrievedIdeas ?? []).map((row) => {
        const id = row.id as string
        const stats = retrievalStats.get(id)
        return [
          id,
          {
            createdAt: (row.created_at as string | null) ?? null,
            themes: (row.themes as string[] | null) ?? undefined,
            retrievalCount: stats?.count,
            lastRetrievedAt: stats?.lastRetrievedAt ?? null,
          },
        ]
      })
    )
    edges = (edgeRows ?? []).map((row) => ({
      source_idea_id: row.source_idea_id as string,
      target_idea_id: row.target_idea_id as string,
      insight: (row.insight as string | null) ?? null,
      relationship_type: (row.relationship_type as string | null) ?? null,
      contradiction: (row.contradiction as boolean | null) ?? null,
    }))
  }

  const persistDecision = (session as { persist_decision?: string | null }).persist_decision
  const preparedCapture =
    ((session.turn_count as number | null) ?? 0) === 0 &&
    (persistDecision === 'reply_only' || persistDecision === 'strengthen_only')

  return {
    session: {
      id: hydratedSession.id, idea_id: hydratedSession.idea_id, entry_angle: hydratedSession.entry_angle,
      entry_type: hydratedSession.entry_type, turn_count: hydratedSession.turn_count,
      started_at: hydratedSession.started_at, status: hydratedSession.status,
      inquiry: buildInquirySnapshot(hydratedSession.state),
    },
    olderCursor: fromTurn > 1 ? fromTurn : null,
    idea: idea
      ? {
          id: idea.id as string,
          raw_content: idea.raw_content as string,
          themes: (idea.themes as string[] | null) ?? null,
        }
      : null,
    messages: attachRetrievedIdeasToMessages(
      rows.map((m) => ({
        id: m.id,
        role: m.role as 'user' | 'assistant',
        content: m.content as string,
        turnNumber: typeof m.turn_number === 'number' ? m.turn_number : undefined,
        retrieved_idea_ids: (m.retrieved_idea_ids as string[] | null) ?? [],
        createdAt: (m.created_at as string | null) ?? undefined,
        streamStatus:
          typeof m.stream_status === 'string' ? m.stream_status : null,
      })),
      ideaContentById,
      edges,
      (session.idea_id as string | null) ?? null,
      ideaMetaById
    ),
    preparedCapture,
  }
}

export type ExplorationTranscriptMessage = {
  role: 'user' | 'assistant'
  content: string
  created_at: string
}

export type ExplorationTranscriptPageData = {
  session: {
    id: string
    idea_id: string
    entry_angle: string
    entry_type: string
    turn_count: number
    started_at: string
    status: string
  }
  ideaContent: string
  sessionThesis: string | null
  messages: ExplorationTranscriptMessage[]
}

export async function fetchExplorationTranscriptPage(
  supabase: SupabaseClient,
  sessionId: string,
  userId: string
): Promise<ExplorationTranscriptPageData | null> {
  const { data: session } = await supabase
    .from('exploration_sessions')
    .select('id, idea_id, entry_angle, entry_type, turn_count, started_at, status')
    .eq('id', sessionId)
    .eq('user_id', userId)
    .single()

  if (!session) return null

  const [{ data: idea }, { data: development }, { data: messageRows }] = await Promise.all([
    supabase.from('ideas').select('raw_content').eq('id', session.idea_id).single(),
    supabase
      .from('developments')
      .select('session_thesis')
      .eq('idea_id', session.idea_id)
      .eq('is_latest', true)
      .maybeSingle(),
    supabase
      .from('session_messages')
      .select('role, content, turn_number, created_at')
      .eq('session_id', session.id)
      .order('turn_number', { ascending: true }),
  ])

  return {
    session,
    ideaContent: (idea?.raw_content as string) ?? '',
    sessionThesis: (development?.session_thesis as string | null) ?? null,
    messages: (messageRows ?? []).map(m => ({
      role: m.role as 'user' | 'assistant',
      content: m.content as string,
      created_at: m.created_at as string,
    })),
  }
}
