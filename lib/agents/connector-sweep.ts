import { CONNECTOR_ARCHIVE_THRESHOLD } from '@/lib/agents/contracts'
import { isAssertedRelationship } from '@/lib/connections/asserted-edges'

/** Edge row fields used for sweep classification. */
export type SweepEdgeRow = {
  id: string
  strength_score: number | null
  insight: string | null
  archived_at?: string | null
  user_archived?: boolean | null
  user_pinned?: boolean | null
  relationship_type?: string | null
}

export type ConnectorSweepPlan = {
  /** Edges that still need an LLM score (never scored or missing fields). */
  llmEdges: SweepEdgeRow[]
  /** Edges already scored — cron maintains/archives without LLM. */
  scoredEdges: SweepEdgeRow[]
}

/** True when connector has persisted a score + insight for this edge. */
export function isEdgeAlreadyScored(edge: SweepEdgeRow): boolean {
  return (
    typeof edge.insight === 'string' &&
    edge.insight.trim().length > 0 &&
    edge.strength_score != null &&
    !Number.isNaN(edge.strength_score)
  )
}

/**
 * Cron sweep should not re-call the LLM for every edge on every run.
 * Capture-time connector handles new/changed ideas; sweep handles backlog + maintenance.
 */
export function planConnectorSweep(edges: SweepEdgeRow[]): ConnectorSweepPlan {
  const llmEdges: SweepEdgeRow[] = []
  const scoredEdges: SweepEdgeRow[] = []

  for (const edge of edges) {
    if (isEdgeAlreadyScored(edge)) scoredEdges.push(edge)
    else llmEdges.push(edge)
  }

  llmEdges.sort((a, b) => a.id.localeCompare(b.id))
  return { llmEdges, scoredEdges }
}

export function edgeNeedsArchiveWithoutLlm(edge: SweepEdgeRow): boolean {
  if (edge.archived_at) return false
  if (edge.user_archived || edge.user_pinned) return false
  if (isAssertedRelationship(edge.relationship_type)) return false
  const score = edge.strength_score
  if (score == null || Number.isNaN(score)) return false
  return score < CONNECTOR_ARCHIVE_THRESHOLD
}

export function readSweepLlmBudget(): number {
  const raw = process.env.CONNECTOR_SWEEP_LLM_BUDGET
  if (typeof raw === 'string' && raw.trim()) {
    const n = Number.parseInt(raw.trim(), 10)
    if (Number.isFinite(n) && n >= 1) return Math.min(n, 100)
  }
  return 20
}
