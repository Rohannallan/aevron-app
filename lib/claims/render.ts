import { rejectClaimLanguage } from './language'
import {
  isClaimRelationshipType,
  isFamilyRelationshipType,
  type ClaimEdgeInput,
} from './types'

/**
 * Whether this edge may show a new-thought C (story / thesis).
 * Family, similar, same_thought, and glib captions are not claims.
 * Contradictions render as a story from the two captures even without insight.
 */
export function isRenderableClaim(edge: ClaimEdgeInput): boolean {
  if (isFamilyRelationshipType(edge.relationship_type)) return false

  if (edge.contradiction === true) return true

  if (!isClaimRelationshipType(edge.relationship_type)) return false

  const insight = edge.insight?.trim() ?? ''
  if (!insight) return false

  return rejectClaimLanguage(insight).ok
}

/** Typed relation with no C sentence — show the type, not an essay. */
export function isTypedSilentLink(edge: ClaimEdgeInput): boolean {
  if (isFamilyRelationshipType(edge.relationship_type)) return false
  if (edge.contradiction === true) return false
  if (isRenderableClaim(edge)) return false
  const type = edge.relationship_type ?? ''
  return (
    type === 'same_thought' ||
    type === 'supports' ||
    type === 'tests' ||
    type === 'elaborates'
  )
}

/** Caption injected into later agents — never a glib thesis. */
export function claimInsightForAgents(edge: ClaimEdgeInput): string | null {
  if (isFamilyRelationshipType(edge.relationship_type)) return null
  const insight = edge.insight?.trim()
  if (!insight) return null
  if (!rejectClaimLanguage(insight).ok) return null
  if (edge.contradiction === true) return insight
  if (!isClaimRelationshipType(edge.relationship_type)) return null
  return insight
}
