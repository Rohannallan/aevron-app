/** Connector-written semantic types. Tagger `similar` and family types stay separate. */
export const SEMANTIC_RELATIONSHIP_TYPES = [
  'same_thought',
  'supports',
  'tests',
  'contradicts',
  'elaborates',
] as const

export type SemanticRelationshipType = (typeof SEMANTIC_RELATIONSHIP_TYPES)[number]

/** Types that may carry a new thought C (not restatement / proximity). */
export const CLAIM_RELATIONSHIP_TYPES = [
  'supports',
  'tests',
  'contradicts',
  'elaborates',
] as const

export type ClaimRelationshipType = (typeof CLAIM_RELATIONSHIP_TYPES)[number]

export const FAMILY_RELATIONSHIP_TYPES = [
  'parent-child',
  'child-parent',
  'sibling',
  'co-capture',
] as const

export type FamilyRelationshipType = (typeof FAMILY_RELATIONSHIP_TYPES)[number]

/** Tagger / untyped proximity. Not a claim. */
export const IMPLIED_RELATIONSHIP_TYPE = 'similar' as const

/** Map filter: typed structure vs proximity. */
export type EvidenceFilter = 'all' | 'grounded' | 'implied'
export type EvidenceKind = 'grounded' | 'implied'

export type ConnectorRelationshipType =
  | SemanticRelationshipType
  | typeof IMPLIED_RELATIONSHIP_TYPE

const SEMANTIC_SET = new Set<string>(SEMANTIC_RELATIONSHIP_TYPES)
const CLAIM_SET = new Set<string>(CLAIM_RELATIONSHIP_TYPES)
const FAMILY_SET = new Set<string>(FAMILY_RELATIONSHIP_TYPES)

export function isSemanticRelationshipType(
  value: string | null | undefined
): value is SemanticRelationshipType {
  return SEMANTIC_SET.has(value ?? '')
}

export function isClaimRelationshipType(
  value: string | null | undefined
): value is ClaimRelationshipType {
  return CLAIM_SET.has(value ?? '')
}

export function isFamilyRelationshipType(
  value: string | null | undefined
): value is FamilyRelationshipType {
  return FAMILY_SET.has(value ?? '')
}

export function parseSemanticRelationshipType(
  raw: unknown
): SemanticRelationshipType | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  return isSemanticRelationshipType(trimmed) ? trimmed : null
}

export const RELATIONSHIP_LABELS: Record<string, string> = {
  same_thought: 'same thought',
  supports: 'supports',
  tests: 'tests',
  contradicts: 'contradicts',
  elaborates: 'elaborates',
  similar: 'implied',
  'parent-child': 'parent',
  'child-parent': 'child',
  sibling: 'sibling',
  'co-capture': 'captured together',
}

export function relationshipLabel(type: string | null | undefined): string {
  if (!type) return 'implied'
  return RELATIONSHIP_LABELS[type] ?? type.replace(/_/g, ' ')
}

export function isImpliedRelationship(
  type: string | null | undefined
): boolean {
  return !type || type === IMPLIED_RELATIONSHIP_TYPE
}

/** Typed / family / contradiction = grounded. Tagger `similar` and untyped = implied. */
export function evidenceKind(edge: ClaimEdgeInput): EvidenceKind {
  if (edge.contradiction === true) return 'grounded'
  if (isFamilyRelationshipType(edge.relationship_type)) return 'grounded'
  if (isSemanticRelationshipType(edge.relationship_type)) return 'grounded'
  return 'implied'
}

/** Short map/list caption: type only, never a thesis. */
export function connectionCaption(edge: ClaimEdgeInput): string {
  if (edge.contradiction === true) return RELATIONSHIP_LABELS.contradicts
  if (edge.relationship_type === 'same_thought') return 'same thought'
  return relationshipLabel(edge.relationship_type)
}

/** One-line why for a type — not a thesis. Shown next to the type word. */
export const RELATIONSHIP_GLOSSES: Record<string, string> = {
  similar: 'close in the corpus, not a typed relation',
  same_thought: 'the same claim, said twice',
  supports: 'this capture makes the other stronger',
  tests: 'this capture could kill or confirm the other',
  contradicts: 'these two cannot both be true',
  elaborates: 'this capture adds detail to the other',
  'parent-child': 'this capture sits under that one',
  'child-parent': 'this capture contains that one',
  sibling: 'same parent, two parts of one project',
  'co-capture': 'captured in the same drop',
}

export function relationshipGloss(
  type: string | null | undefined,
  contradiction?: boolean | null
): string {
  if (contradiction) return RELATIONSHIP_GLOSSES.contradicts
  if (!type || type === IMPLIED_RELATIONSHIP_TYPE) return RELATIONSHIP_GLOSSES.similar
  return RELATIONSHIP_GLOSSES[type] ?? 'typed structure on the corpus map'
}

/** Type word plus gloss, e.g. "implied — close in the corpus, not a typed relation". */
export function connectionWhyLine(edge: ClaimEdgeInput): string {
  return `${connectionCaption(edge)} — ${relationshipGloss(edge.relationship_type, edge.contradiction)}`
}

function truncateSnippet(text: string, max = 88): string {
  const cleaned = text.replace(/\s+/g, ' ').trim()
  if (cleaned.length <= max) return cleaned
  return `${cleaned.slice(0, max - 1)}…`
}

/** Pair-specific fallback when Connector insight is absent — uses capture snippets. */
export function connectionPairContextLine(
  edge: ClaimEdgeInput & { contradiction_reason?: string | null },
  anchorSnippet: string | null | undefined,
  peerSnippet: string | null | undefined
): string | null {
  if (edge.contradiction_reason?.trim()) {
    return `${connectionCaption(edge)} — ${edge.contradiction_reason.trim()}`
  }
  if (!peerSnippet?.trim()) return null
  const peer = truncateSnippet(peerSnippet)
  if (edge.contradiction || edge.relationship_type === 'contradicts') {
    return `Contradicts: “${peer}”`
  }
  if (edge.relationship_type === 'elaborates') {
    return `Adds detail to: “${peer}”`
  }
  if (edge.relationship_type === 'supports') {
    return `Supports: “${peer}”`
  }
  if (edge.relationship_type === 'tests') {
    return `Tests: “${peer}”`
  }
  if (isImpliedRelationship(edge.relationship_type)) {
    if (anchorSnippet?.trim()) {
      return `Near “${truncateSnippet(anchorSnippet, 48)}” ↔ “${peer}”`
    }
    return `Near: “${peer}”`
  }
  return null
}

export function connectionDisplayWhy(
  edge: ClaimEdgeInput & { contradiction_reason?: string | null },
  anchorSnippet: string | null | undefined,
  peerSnippet: string | null | undefined
): string {
  return (
    connectionPairContextLine(edge, anchorSnippet, peerSnippet) ??
    connectionWhyLine(edge)
  )
}

/**
 * Popover copy when the peer capture is shown above and anchor is the timeline
 * capture the user opened connections from. `anchorIsEdgeSource` is true when
 * the anchor is the edge's source_idea_id in the graph.
 */
export function connectionPopoverWhy(
  edge: ClaimEdgeInput & { contradiction_reason?: string | null },
  anchorSnippet: string | null | undefined,
  peerSnippet: string | null | undefined,
  anchorIsEdgeSource: boolean
): string {
  if (edge.contradiction_reason?.trim()) {
    return `${connectionCaption(edge)} — ${edge.contradiction_reason.trim()}`
  }

  const anchor = anchorSnippet?.trim() ? truncateSnippet(anchorSnippet, 52) : null
  const peer = peerSnippet?.trim() ? truncateSnippet(peerSnippet, 52) : null
  const type = edge.relationship_type
  const contradiction = edge.contradiction === true

  if (contradiction || type === 'contradicts') {
    if (anchorIsEdgeSource) {
      return anchor
        ? `Contradicts — your capture conflicts with the linked thought above. Your note: “${anchor}”.`
        : 'Contradicts — your capture conflicts with the linked thought above.'
    }
    return anchor
      ? `Contradicts — this linked capture conflicts with yours (“${anchor}”).`
      : 'Contradicts — this linked capture conflicts with yours.'
  }

  if (type === 'elaborates') {
    if (anchorIsEdgeSource) {
      return anchor
        ? `Elaborates — your capture adds detail to the thought above. You extended: “${anchor}”.`
        : 'Elaborates — your capture adds detail to the linked thought above.'
    }
    return anchor
      ? `Elaborates — this capture adds detail to your note (“${anchor}”).`
      : 'Elaborates — this capture adds detail to yours.'
  }

  if (type === 'supports') {
    if (anchorIsEdgeSource) {
      return anchor
        ? `Supports — your capture strengthens the thought above (“${anchor}” backs it up).`
        : 'Supports — your capture strengthens the linked thought above.'
    }
    return anchor
      ? `Supports — this capture strengthens your note (“${anchor}”).`
      : 'Supports — this capture strengthens yours.'
  }

  if (type === 'tests') {
    if (anchorIsEdgeSource) {
      return anchor
        ? `Tests — your capture could confirm or falsify the thought above (“${anchor}” is the check).`
        : 'Tests — your capture could confirm or falsify the linked thought above.'
    }
    return anchor
      ? `Tests — this capture could confirm or falsify your note (“${anchor}”).`
      : 'Tests — this capture could confirm or falsify yours.'
  }

  if (type === 'same_thought') {
    return 'Same thought — both captures say the same thing in different words.'
  }

  if (type === 'parent-child') {
    return anchorIsEdgeSource
      ? 'Parent → child — your capture sits under the linked thought above.'
      : 'Parent → child — this capture sits under yours.'
  }

  if (type === 'child-parent') {
    return anchorIsEdgeSource
      ? 'Child → parent — your capture contains the linked thought above.'
      : 'Child → parent — this capture contains yours.'
  }

  if (type === 'sibling') {
    return 'Sibling — both captures are parts of the same parent idea.'
  }

  if (type === 'co-capture') {
    return 'Co-capture — both thoughts were captured in the same drop.'
  }

  if (isImpliedRelationship(type)) {
    if (anchor && peer) {
      return `Implied — semantically near your capture (“${anchor}”) and the linked one (“${peer}”), without a typed relation.`
    }
    return connectionWhyLine(edge)
  }

  if (type && RELATIONSHIP_GLOSSES[type]) {
    const caption = connectionCaption(edge)
    const gloss = relationshipGloss(type, contradiction)
    if (anchorIsEdgeSource) {
      return anchor
        ? `${caption} — ${gloss} (from your note: “${anchor}”).`
        : `${caption} — ${gloss}`
    }
    return anchor
      ? `${caption} — ${gloss} (relative to your note: “${anchor}”).`
      : `${caption} — ${gloss}`
  }

  return connectionWhyLine(edge)
}

export type ClaimEdgeInput = {
  relationship_type?: string | null
  insight?: string | null
  contradiction?: boolean | null
}

export type ClaimStory = {
  quoteA: string
  quoteB: string
  relationLabel: string
  relationshipType: string | null
  claim: string | null
  wrongIf: string | null
}
