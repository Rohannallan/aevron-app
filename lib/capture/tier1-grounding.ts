import type { SupabaseClient } from '@supabase/supabase-js'
import type { RetrievedIdea } from '@/app/agents/explorer-types'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'

/**
 * Bounded wait at Explorer checkpoint 2 for Tagger similar edges on a
 * just-minted idea (mint+reply only). Tuning parameter — not a fixed final value.
 * Timeout with no edges is the expected common outcome given Tagger timing.
 */
export const MINT_REPLY_TIER1_GROUNDING_WAIT_MS = 2_500

/** Poll interval while waiting for Tagger similar edges. */
export const MINT_REPLY_TIER1_GROUNDING_POLL_MS = 150

const TAGGER_FINISHED_STATUSES = new Set([
  'tagged',
  'connecting',
  'connected',
  'developed',
  'developing',
  'dormant',
  'held',
])

export type MintReplyTier1Status = 'caught' | 'empty' | 'timeout'

export type MintReplyTier1Grounding = {
  status: MintReplyTier1Status
  waitedMs: number
  edgeCount: number
  ideas: RetrievedIdea[]
}

type SimilarEdgeRow = {
  source_idea_id: string
  target_idea_id: string
}

async function fetchSimilarTaggerPeerIds(
  supabase: SupabaseClient,
  userId: string,
  ideaId: string
): Promise<string[]> {
  const { data, error } = await supabase
    .from('knowledge_graph_edges')
    .select('source_idea_id, target_idea_id')
    .eq('user_id', userId)
    .eq('relationship_type', 'similar')
    .eq('origin', 'tagger')
    .is('archived_at', null)
    .or(`source_idea_id.eq.${ideaId},target_idea_id.eq.${ideaId}`)

  if (error) {
    console.error('[tier1-grounding] similar-edge fetch failed:', error.message)
    return []
  }

  const peers = new Set<string>()
  for (const row of (data ?? []) as SimilarEdgeRow[]) {
    const peer = row.source_idea_id === ideaId ? row.target_idea_id : row.source_idea_id
    if (peer && peer !== ideaId) peers.add(peer)
  }
  return [...peers]
}

async function ideaTaggerFinished(
  supabase: SupabaseClient,
  ideaId: string
): Promise<boolean> {
  const { data, error } = await supabase
    .from('ideas')
    .select('status')
    .eq('id', ideaId)
    .maybeSingle()
  if (error) {
    console.error('[tier1-grounding] status fetch failed:', error.message)
    return false
  }
  const status = (data?.status as string | undefined) ?? 'raw'
  return TAGGER_FINISHED_STATUSES.has(status)
}

async function hydrateSimilarIdeas(
  supabase: SupabaseClient,
  userId: string,
  peerIds: string[],
  excludeIdeaIds: Set<string>
): Promise<RetrievedIdea[]> {
  const ids = peerIds.filter((id) => !excludeIdeaIds.has(id))
  if (ids.length === 0) return []

  const { data, error } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('id, raw_content, themes')
      .in('id', ids)
      .eq('user_id', userId)
  )

  if (error) {
    console.error('[tier1-grounding] peer hydrate failed:', error.message)
    return []
  }

  return (data ?? []).map((row) => ({
    id: row.id as string,
    content: (row.raw_content as string) ?? '',
    themes: (row.themes as string[] | null) ?? [],
    // Connector insight is reconciliation-only — never live-inject (Phase 3a / §5.2).
    insight: null,
  }))
}

/**
 * Poll until Tagger similar edges exist for `ideaId`, Tagger has finished with
 * none, or `waitMs` elapses — whichever is first. Does not wait out the full
 * window once a terminal result is known.
 */
export async function awaitMintedIdeaSimilarGrounding(args: {
  supabase: SupabaseClient
  userId: string
  ideaId: string
  excludeIdeaIds?: string[]
  waitMs?: number
  pollMs?: number
}): Promise<MintReplyTier1Grounding> {
  const waitMs = args.waitMs ?? MINT_REPLY_TIER1_GROUNDING_WAIT_MS
  const pollMs = args.pollMs ?? MINT_REPLY_TIER1_GROUNDING_POLL_MS
  const exclude = new Set(args.excludeIdeaIds ?? [])
  exclude.add(args.ideaId)
  const t0 = Date.now()
  const deadline = t0 + waitMs

  const finish = async (
    status: MintReplyTier1Status,
    peerIds: string[]
  ): Promise<MintReplyTier1Grounding> => {
    const ideas =
      peerIds.length > 0
        ? await hydrateSimilarIdeas(args.supabase, args.userId, peerIds, exclude)
        : []
    return {
      status,
      waitedMs: Date.now() - t0,
      edgeCount: peerIds.length,
      ideas,
    }
  }

  while (true) {
    const peerIds = await fetchSimilarTaggerPeerIds(
      args.supabase,
      args.userId,
      args.ideaId
    )
    if (peerIds.length > 0) return finish('caught', peerIds)

    if (await ideaTaggerFinished(args.supabase, args.ideaId)) {
      return finish('empty', [])
    }

    const remaining = deadline - Date.now()
    if (remaining <= 0) return finish('timeout', [])
    await new Promise((r) => setTimeout(r, Math.min(pollMs, remaining)))
  }
}

export function logMintReplyTier1Grounding(args: {
  sessionId: string
  turnNumber: number
  ideaId: string
  grounding: MintReplyTier1Grounding
}): void {
  console.log(
    `[explorer] mint_reply_tier1_grounding session=${args.sessionId} turn=${args.turnNumber} idea=${args.ideaId} status=${args.grounding.status} waited_ms=${args.grounding.waitedMs} edges=${args.grounding.edgeCount} injected=${args.grounding.ideas.length}`
  )
}
