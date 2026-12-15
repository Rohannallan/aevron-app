import { ENTITY_LINKED_RELATIONSHIP } from '@/lib/entities/types'

/**
 * Asserted (non-similarity) edge types — facts the user or system declared.
 * Exempt from Connector auto-archive; forced into agent retrieval.
 */
export const ASSERTED_EDGE_TYPES = new Set<string>([ENTITY_LINKED_RELATIONSHIP])

export function isAssertedRelationship(
  relationshipType: string | null | undefined
): boolean {
  return ASSERTED_EDGE_TYPES.has(relationshipType ?? '')
}
