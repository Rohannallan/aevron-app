/**
 * Hard filter graph context for finance turns — decision-impact only.
 * Applied before agents see graph, not merely as a prompt suggestion.
 */

import type { GraphContext, RelevantIdea, GraphEdge } from '@/lib/agents/graph-retrieval'
import { resolveFinanceEntity } from './multi-pass-search'
import {
  filterFinanceGraphConnections,
  scoreFinanceGraphConnection,
  type GraphConnectionCandidate,
} from './graph-suppress'

export type FinanceGraphFilterOpts = {
  message: string
  evidenceSnippet?: string | null
  maxIdeas?: number
  maxEdges?: number
}

/**
 * Drop decorative / low-impact graph ideas and edges for finance asks.
 */
export function filterGraphContextForFinanceDecisionImpact(
  ctx: GraphContext,
  opts: FinanceGraphFilterOpts
): GraphContext {
  const entity =
    resolveFinanceEntity(opts.message)?.legal ??
    ctx.focal_idea?.raw_content?.slice(0, 80) ??
    null
  const evidence = opts.evidenceSnippet ?? ''
  const maxIdeas = opts.maxIdeas ?? 2
  const maxEdges = opts.maxEdges ?? 2

  const ideaCandidates: GraphConnectionCandidate[] = ctx.relevant_ideas.map((idea) => ({
    id: idea.id,
    label: idea.raw_content.slice(0, 240),
    reason: idea.relationship_type ?? idea.themes?.join(' ') ?? '',
  }))

  const keptIdeas = filterFinanceGraphConnections(ideaCandidates, {
    entity,
    message: opts.message,
    evidenceSnippet: evidence,
    maxKeep: maxIdeas,
  })
  const keepIdeaIds = new Set(
    keptIdeas.map((k) => k.id).filter((id): id is string => Boolean(id))
  )

  // Always retain asserted/high-strength family if it also scores; empty is allowed
  const relevant_ideas: RelevantIdea[] = ctx.relevant_ideas
    .filter((i) => keepIdeaIds.has(i.id))
    .sort((a, b) => b.relevance_score - a.relevance_score)
    .slice(0, maxIdeas)

  const strong_edges: GraphEdge[] = []
  for (const edge of ctx.strong_edges) {
    if (strong_edges.length >= maxEdges) break
    const peerLabel =
      edge.source_idea_id === ctx.focal_idea?.id
        ? edge.target_content
        : edge.source_content
    const scored = scoreFinanceGraphConnection({
      candidate: {
        id: `${edge.source_idea_id}->${edge.target_idea_id}`,
        label: peerLabel.slice(0, 240),
        reason: edge.insight ?? edge.relationship_type ?? '',
      },
      entity,
      message: opts.message,
      evidenceSnippet: evidence,
    })
    if (!scored.keep) continue
    // Prefer edges that touch a kept idea when we kept any
    if (
      keepIdeaIds.size > 0 &&
      !keepIdeaIds.has(edge.source_idea_id) &&
      !keepIdeaIds.has(edge.target_idea_id) &&
      edge.source_idea_id !== ctx.focal_idea?.id &&
      edge.target_idea_id !== ctx.focal_idea?.id
    ) {
      continue
    }
    strong_edges.push(edge)
  }

  return {
    ...ctx,
    relevant_ideas,
    strong_edges,
  }
}
