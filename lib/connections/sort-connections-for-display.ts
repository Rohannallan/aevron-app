import { isAssertedRelationship } from '@/lib/connections/asserted-edges'
import {
  isFamilyRelationshipType,
  isRenderableClaim,
  isTypedSilentLink,
} from '@/lib/claims'

export const FAMILY_EDGE_TYPES = new Set([
  'parent-child',
  'child-parent',
  'sibling',
  'co-capture',
])

export type SortableConnection = {
  strength_score: number
  insight: string | null
  relationship_type?: string | null
  contradiction?: boolean | null
  user_pinned?: boolean
}

function connectionDisplayTier(conn: SortableConnection): number {
  if (conn.user_pinned) return -1
  if (isAssertedRelationship(conn.relationship_type)) return -1
  if (isFamilyRelationshipType(conn.relationship_type)) return 3
  if (isRenderableClaim(conn)) return 0
  if (isTypedSilentLink(conn)) return 1
  return 2
}

/** Display order: pinned, renderable claims, typed silent links, implied similar, then family. */
export function sortConnectionsForDisplay<T extends SortableConnection>(
  connections: T[]
): T[] {
  return [...connections].sort((a, b) => {
    const tierDiff = connectionDisplayTier(a) - connectionDisplayTier(b)
    if (tierDiff !== 0) return tierDiff
    return b.strength_score - a.strength_score
  })
}
