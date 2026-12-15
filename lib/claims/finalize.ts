import { sanitizeClaimInsight, sanitizeRelationshipWhy } from './language'
import {
  isClaimRelationshipType,
  parseSemanticRelationshipType,
  type SemanticRelationshipType,
} from './types'

const TYPED_LINKS_WITH_WHY = new Set([
  'supports',
  'tests',
  'contradicts',
  'elaborates',
  'parent-child',
  'child-parent',
  'sibling',
  'co-capture',
])

export type FinalizeConnectorInput = {
  connection_score: number
  insight: string | null
  insight_score: number
  contradiction: boolean
  relationship_type?: string | null
  relationship_why?: string | null
}

export type FinalizeConnectorResult<T extends FinalizeConnectorInput> = T & {
  insight: string | null
  insight_score: number
  relationship_type: SemanticRelationshipType | 'similar'
  contradiction: boolean
  relationship_why: string | null
}

/**
 * Sync type ↔ contradiction, drop theses on restatements / proximity,
 * and null glib claims. Keeps the edge; only the sentence goes.
 */
export function finalizeConnectorClaim<T extends FinalizeConnectorInput>(
  analysis: T,
  sourceA = '',
  sourceB = '',
  vocabulary: string[] = []
): FinalizeConnectorResult<T> {
  let relationshipType: SemanticRelationshipType | 'similar' =
    parseSemanticRelationshipType(analysis.relationship_type) ?? 'similar'

  const contradiction = analysis.contradiction === true || relationshipType === 'contradicts'
  if (contradiction) relationshipType = 'contradicts'

  let insight = analysis.insight?.trim() || null
  if (relationshipType === 'same_thought' || relationshipType === 'similar') {
    insight = null
  } else if (insight) {
    insight = sanitizeClaimInsight(insight, sourceA, sourceB, vocabulary)
  }

  if (insight && !isClaimRelationshipType(relationshipType)) {
    insight = null
  }

  const insightScore = insight ? analysis.insight_score : 0

  const relationshipWhyRaw =
    relationshipType === 'same_thought' || relationshipType === 'similar'
      ? null
      : TYPED_LINKS_WITH_WHY.has(relationshipType)
        ? analysis.relationship_why
        : null
  const relationship_why = sanitizeRelationshipWhy(
    relationshipWhyRaw,
    sourceA,
    sourceB
  )

  return {
    ...analysis,
    insight,
    insight_score: insightScore,
    relationship_type: relationshipType,
    contradiction,
    relationship_why,
  }
}
