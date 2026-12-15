// lib/agents/graph-rerank.ts
// Shared reranking primitives for the thinker's graph.
//
// compareGraphRelevance is a pure extraction of the comparator that used to
// live inline in graph-retrieval.ts's relevant_ideas .sort() call — same
// family-edge deprioritization, same insight-first ordering, same fallback
// to relevance_score. graph-retrieval.ts's behavior is unchanged by this
// extraction; only the code's location moved.
//
// rerankRetrievalCandidates is explorer-retrieval.ts's per-turn analogue:
// it applies the same *shape* of tiering (boost the generative signal first,
// deprioritize the overexposed/structural signal next, fall back to the base
// relevance score last) to semantic-similarity candidates, which carry
// different fields (no relationship_type/hasInsight — these are embedding
// matches, not graph edges). Contradiction relevance stands in for
// insight-bearing edges (both are "this is worth surfacing"); retrieval
// frequency/recency stands in for family-edge deprioritization (both are
// "don't keep resurfacing the same already-seen material").

const FAMILY_EDGE_TYPES = ['parent-child', 'child-parent', 'sibling', 'co-capture']

/** True when relationship_type marks a structural family tie (parent/child/sibling/co-capture). */
export function isFamilyEdge(relationshipType: string | null): boolean {
  return FAMILY_EDGE_TYPES.includes(relationshipType ?? '')
}

export type GraphRelevanceCandidate = {
  relationship_type: string | null
  hasInsight: boolean
  relevance_score: number
}

/**
 * Extracted verbatim from graph-retrieval.ts's relevant_ideas .sort() call.
 * Non-family ideas with an insight rank first; family ties rank last;
 * everything else falls back to relevance_score, descending.
 */
export function compareGraphRelevance<T extends GraphRelevanceCandidate>(a: T, b: T): number {
  const aIsFamily = isFamilyEdge(a.relationship_type)
  const bIsFamily = isFamilyEdge(b.relationship_type)
  const aHasInsight = a.hasInsight
  const bHasInsight = b.hasInsight

  if (!aIsFamily && aHasInsight && (bIsFamily || !bHasInsight)) return -1
  if (!bIsFamily && bHasInsight && (aIsFamily || !aHasInsight)) return 1
  if (!aIsFamily && bIsFamily) return -1
  if (!bIsFamily && aIsFamily) return 1
  return b.relevance_score - a.relevance_score
}

export type RetrievalRerankSignals = {
  /** Times this idea has been retrieved across the thinker's explorations before this turn. */
  ideaRetrievalCounts?: Map<string, number>
  /** ISO timestamp this idea was last retrieved, if ever. */
  ideaLastRetrievedAt?: Map<string, string>
  /** Ideas that participate in at least one active contradiction edge. */
  challengedIdeaIds?: Set<string>
}

export type RetrievalRerankCandidate = {
  id: string
  similarity: number
}

/**
 * Reranks per-turn semantic-retrieval candidates for explorer-retrieval.ts's
 * retrieveRelevantIdeas. Contradiction relevance is boosted first (Explorer's
 * most generative territory — see graph-retrieval.ts's contradiction
 * framing); frequently/recently retrieved ideas are deprioritized next (avoid
 * resurfacing the same few ideas turn after turn); everything else falls
 * back to embedding similarity, descending. Degrades to pure similarity
 * order when no signal is available for a candidate — matches pre-Phase-4
 * behavior for callers that don't pass signals.
 */
export function rerankRetrievalCandidates<T extends RetrievalRerankCandidate>(
  candidates: T[],
  signals: RetrievalRerankSignals
): T[] {
  const counts = signals.ideaRetrievalCounts ?? new Map<string, number>()
  const lastRetrieved = signals.ideaLastRetrievedAt ?? new Map<string, string>()
  const challenged = signals.challengedIdeaIds ?? new Set<string>()

  return [...candidates].sort((a, b) => {
    const aChallenged = challenged.has(a.id)
    const bChallenged = challenged.has(b.id)
    if (aChallenged && !bChallenged) return -1
    if (bChallenged && !aChallenged) return 1

    const aCount = counts.get(a.id) ?? 0
    const bCount = counts.get(b.id) ?? 0
    if (aCount !== bCount) return aCount - bCount

    const aRecent = lastRetrieved.get(a.id)
    const bRecent = lastRetrieved.get(b.id)
    if (aRecent && bRecent && aRecent !== bRecent) {
      // Staler (or never-retrieved) surfaces before more-recently-seen.
      return aRecent < bRecent ? -1 : 1
    }
    if (aRecent && !bRecent) return 1
    if (!aRecent && bRecent) return -1

    return b.similarity - a.similarity
  })
}
