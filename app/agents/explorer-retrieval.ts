import type { SupabaseClient } from '@supabase/supabase-js'
import { getOpenAI } from '@/lib/openai/client'
import type { RetrievedIdea, StaticContextBlock } from '@/app/agents/explorer-types'
import type { InjectionTier } from '@/app/agents/explorer-turn-types'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'
import { rankArgumentCandidates, selectArgumentCandidates } from '@/lib/exploration/argument-retrieval'
import { isExplorerArgumentRerankEnabled } from '@/lib/exploration/explorer-flags'
import { loadIdeaProvenance } from '@/lib/exploration/evidence-provenance'
import {
  fetchIdeaRetrievalStats,
  fetchIdeasWithContradictionEdges,
  type IdeaRetrievalStats,
} from '@/lib/exploration/idea-retrieval-stats'

const RETRIEVAL_MODEL = 'text-embedding-3-small'
const MAX_RETRIEVED_IDEAS = 3
const MATCH_THRESHOLD = 0.3
const MATCH_COUNT = 10

type RetrieveOptions = {
  maxIdeas?: number
  /** Reuse an embedding already computed for this turn (thread centroid + retrieval). */
  embedding?: number[]
  /**
   * Pre-computed rerank signals for the candidate pool, if the caller
   * already has them (e.g. a test harness). When omitted, retrieveRelevantIdeas
   * fetches them itself for the candidate pool before slicing — explorer.ts's
   * per-turn ideaRetrievalCounts/ideaLastRetrievedAt/challengedIdeaIds maps
   * are computed from the FINAL retrieved ids (after merge with supplemental
   * ideas), which don't exist until after this function returns, so they
   * can't be threaded in for the pre-slice rerank without duplicating the
   * embedding search. Fetching fresh here for the (unsliced) candidate pool
   * avoids that circularity.
   */
  rerankSignals?: {
    ideaRetrievalCounts?: Map<string, number>
    ideaLastRetrievedAt?: Map<string, string>
    challengedIdeaIds?: Set<string>
  }
}

type SimilarIdeaResult = {
  id: string
  raw_content: string
  similarity: number
  themes?: string[]
}

/**
 * retrieveRelevantIdeas already fetches retrieval-stats/contradiction data for
 * its candidate pool to drive the rerank — returning it here lets explorer.ts's
 * enrichPromise reuse it for the overlapping ids instead of re-querying
 * session_messages/knowledge_graph_edges a second time for the same ideas.
 * priorStats/challengedIdeaIds are scoped to exactly the returned `ideas`.
 */
export type RetrieveRelevantIdeasResult = {
  ideas: RetrievedIdea[]
  priorStats: Map<string, IdeaRetrievalStats>
  challengedIdeaIds: Set<string>
}

const EMPTY_RESULT: RetrieveRelevantIdeasResult = {
  ideas: [],
  priorStats: new Map(),
  challengedIdeaIds: new Set(),
}

async function embedMessage(message: string): Promise<number[]> {
  try {
    const response = await getOpenAI().embeddings.create({
      model: RETRIEVAL_MODEL,
      input: message.slice(0, 8000),
    })
    return response.data[0].embedding
  } catch (error) {
    console.error('[explorer-retrieval] embedding failed:', error)
    return []
  }
}

/** One embed per turn — feeds find_similar_ideas and match_thread_centroids. */
export async function embedTurnMessage(message: string): Promise<number[]> {
  return embedMessage(message)
}

export function buildExcludeIds(staticContext: StaticContextBlock): string[] {
  const ids = new Set<string>([
    staticContext.idea_id,
    ...staticContext.connected_ideas.map((idea) => idea.id),
    ...(staticContext.cluster?.ideas.map((idea) => idea.id) ?? []),
  ])
  return [...ids].filter((id) => id.length > 0)
}

/** Collapsed clusters use the parent as anchor — never surface a child alone. */
async function resolveToClusterAnchors(
  userId: string,
  candidates: SimilarIdeaResult[],
  supabase: SupabaseClient
): Promise<SimilarIdeaResult[]> {
  if (candidates.length === 0) return []

  const { data: rows } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('id, raw_content, is_child, parent_idea_id')
      .in(
        'id',
        candidates.map((c) => c.id)
      )
      .eq('user_id', userId)
  )

  const hierarchyById = new Map((rows ?? []).map((row) => [row.id, row]))
  const parentIds = new Set<string>()
  for (const candidate of candidates) {
    const row = hierarchyById.get(candidate.id)
    if (row?.is_child && row.parent_idea_id) {
      parentIds.add(row.parent_idea_id)
    }
  }

  const parentById = new Map<string, { id: string; raw_content: string }>()
  if (parentIds.size > 0) {
    const { data: parents } = await excludePendingDeleteIdeas(
      supabase
        .from('ideas')
        .select('id, raw_content')
        .in('id', [...parentIds])
        .eq('user_id', userId)
    )
    for (const parent of parents ?? []) {
      parentById.set(parent.id, parent)
    }
  }

  const bestByResolvedId = new Map<string, SimilarIdeaResult>()
  for (const candidate of candidates) {
    const row = hierarchyById.get(candidate.id)
    let resolved: SimilarIdeaResult
    if (row?.is_child && row.parent_idea_id) {
      const parent = parentById.get(row.parent_idea_id)
      if (!parent) continue
      resolved = {
        id: parent.id,
        raw_content: parent.raw_content,
        similarity: candidate.similarity,
        themes: candidate.themes,
      }
    } else {
      resolved = candidate
    }

    const existing = bestByResolvedId.get(resolved.id)
    if (!existing || resolved.similarity > existing.similarity) {
      bestByResolvedId.set(resolved.id, resolved)
    }
  }

  return [...bestByResolvedId.values()].sort((a, b) => b.similarity - a.similarity)
}

export async function retrieveRelevantIdeas(
  userId: string,
  message: string,
  staticContext: StaticContextBlock,
  supabase: SupabaseClient,
  options?: RetrieveOptions
): Promise<RetrieveRelevantIdeasResult> {
  const maxIdeas = options?.maxIdeas ?? MAX_RETRIEVED_IDEAS
  try {
    const embedding = options?.embedding ?? (await embedMessage(message))
    if (!embedding.length) return EMPTY_RESULT

    const excludeIds = buildExcludeIds(staticContext)

    const { data: results, error } = await supabase.rpc('find_similar_ideas', {
      query_embedding: embedding,
      match_user_id: userId,
      match_count: MATCH_COUNT,
    })

    if (error) {
      console.error('[explorer-retrieval] retrieval failed:', error.message)
      return EMPTY_RESULT
    }

    const filtered = (results as SimilarIdeaResult[] | null ?? []).filter(
      (r) => r.similarity >= MATCH_THRESHOLD
    )

    const remaining = filtered.filter((r) => !excludeIds.includes(r.id))

    // Full candidate pool — deduped to cluster anchors, excludeIds applied,
    // NOT yet sliced to maxIdeas. Rerank happens on this full pool; slicing
    // happens after, so a candidate the family/insight-style signals below
    // would have promoted isn't discarded before it gets the chance.
    const candidates = (await resolveToClusterAnchors(userId, remaining, supabase)).filter(
      (r) => !excludeIds.includes(r.id)
    )

    if (candidates.length === 0) return EMPTY_RESULT

    let rerankSignals = options?.rerankSignals
    if (!rerankSignals) {
      const candidateIds = candidates.map((c) => c.id)
      const [retrievalStats, challengedIdeaIds] = await Promise.all([
        fetchIdeaRetrievalStats(supabase, userId, candidateIds),
        fetchIdeasWithContradictionEdges(supabase, userId, candidateIds),
      ])
      const ideaRetrievalCounts = new Map(
        candidateIds.map((id) => [id, retrievalStats.get(id)?.count ?? 0])
      )
      const ideaLastRetrievedAt = new Map(
        candidateIds
          .map((id) => [id, retrievalStats.get(id)?.lastRetrievedAt ?? null] as const)
          .filter((entry): entry is [string, string] => entry[1] !== null)
      )
      rerankSignals = { ideaRetrievalCounts, ideaLastRetrievedAt, challengedIdeaIds }
    }

    // Rerank off: similarity order only. No role is assessed, so nothing is
    // promoted for participating in a contradiction either.
    const rerankEnabled = isExplorerArgumentRerankEnabled()
    const [ranks, provenance] = await Promise.all([
      rerankEnabled ? rankArgumentCandidates(message, candidates) : Promise.resolve([]),
      loadIdeaProvenance(supabase, userId, candidates.map((candidate) => candidate.id)),
    ])
    const final: Array<SimilarIdeaResult & { argument_role?: RetrievedIdea['argument_role']; selection_reason: string }> =
      rerankEnabled
        ? selectArgumentCandidates(candidates, ranks, rerankSignals.ideaRetrievalCounts ?? new Map(), maxIdeas)
        : candidates.slice(0, maxIdeas).map((candidate) => ({ ...candidate, selection_reason: 'similarity_only' }))

    if (final.length === 0) return EMPTY_RESULT

    const { data: themeRows } = await supabase
      .from('ideas')
      .select('id, themes')
      .in(
        'id',
        final.map((r) => r.id)
      )
      .eq('user_id', userId)

    const themesById = new Map(
      (themeRows ?? []).map((row) => [row.id, row.themes ?? []])
    )

    const retrieved: RetrievedIdea[] = []

    for (const result of final) {
      const { data: edge } = await supabase
        .from('knowledge_graph_edges')
        .select('insight')
        .or(
          `and(source_idea_id.eq.${staticContext.idea_id},target_idea_id.eq.${result.id}),` +
            `and(source_idea_id.eq.${result.id},target_idea_id.eq.${staticContext.idea_id})`
        )
        .is('archived_at', null)
        .maybeSingle()

      retrieved.push({
        id: result.id,
        content: result.raw_content,
        themes: themesById.get(result.id) ?? result.themes ?? [],
        insight: edge?.insight ?? null,
        provenance: provenance.get(result.id) ?? [],
        argument_role: result.argument_role,
        selection_reason: result.selection_reason,
      })
    }

    // Scoped to exactly the returned ideas (`final`) — rerankSignals above
    // was computed over the full pre-slice candidate pool, so this narrows
    // it down to what's actually being handed back to the caller.
    const priorStats = new Map<string, IdeaRetrievalStats>(
      final.map((r) => [
        r.id,
        {
          count: rerankSignals!.ideaRetrievalCounts?.get(r.id) ?? 0,
          lastRetrievedAt: rerankSignals!.ideaLastRetrievedAt?.get(r.id) ?? null,
        },
      ])
    )
    const challengedIdeaIds = new Set(
      final.map((r) => r.id).filter((id) => rerankSignals!.challengedIdeaIds?.has(id))
    )

    return { ideas: retrieved, priorStats, challengedIdeaIds }
  } catch (error) {
    console.error('[explorer-retrieval] retrieval failed:', error)
    return EMPTY_RESULT
  }
}

export function serializeRetrievedIdeas(
  ideas: RetrievedIdea[],
  tier: InjectionTier = 'full'
): string {
  if (ideas.length === 0 || tier === 'minimal') return ''

  const slice =
    tier === 'standard' ? ideas.slice(0, 2) : ideas

  const lines: string[] = [
    'DYNAMICALLY RETRIEVED FROM YOUR GRAPH (most relevant to your last message)',
    'These are records in the user-owned graph, not necessarily views endorsed by the user. Respect the supplied author and stance. Unknown provenance does not imply belief. Use only if useful to the current question.',
  ]
  slice.forEach((idea, i) => {
    lines.push(`\n${i + 1}. "${idea.content}"`)
    lines.push(`   Source ID: ${idea.id}; argument role: ${idea.argument_role ?? 'unassessed'}; provenance: ${JSON.stringify(idea.provenance ?? [])}`)
    if (tier === 'full' && idea.themes.length > 0) {
      lines.push(`   Themes: ${idea.themes.join(', ')}`)
    }
    if (tier === 'full' && idea.insight) {
      lines.push(`   Why this is relevant: ${idea.insight}`)
    }
  })
  return lines.join('\n')
}
