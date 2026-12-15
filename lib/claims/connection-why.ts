import { claimInsightForAgents } from './render'
import { connectionPopoverWhy, type ClaimEdgeInput } from './types'

export type ConnectionWhyEdge = ClaimEdgeInput & {
  contradiction_reason?: string | null
  relationship_why?: string | null
}

/**
 * UI copy for "Why connected" — pair-specific Connector reasoning first,
 * then legacy insight, then directional fallback.
 */
export function connectionWhyForUi(
  edge: ConnectionWhyEdge,
  anchorSnippet: string | null | undefined,
  peerSnippet: string | null | undefined,
  anchorIsEdgeSource: boolean
): string {
  if (edge.relationship_why?.trim()) {
    return edge.relationship_why.trim()
  }

  if (edge.contradiction_reason?.trim()) {
    return edge.contradiction_reason.trim()
  }

  const legacyInsight = claimInsightForAgents(edge)
  if (legacyInsight) {
    return legacyInsight
  }

  return connectionPopoverWhy(edge, anchorSnippet, peerSnippet, anchorIsEdgeSource)
}
