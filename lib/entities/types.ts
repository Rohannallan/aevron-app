export const ENTITY_TYPES = [
  'person',
  'org',
  'source',
  'theme',
  'other',
] as const

export type EntityType = (typeof ENTITY_TYPES)[number]

export type EntityRow = {
  id: string
  user_id: string
  name: string
  normalized_name: string
  entity_type: EntityType
  notes: string | null
  created_at: string
}

export type ResolvedEntityMention = {
  id: string
  name: string
  entity_type?: EntityType
}

/** Max co-member ideas to materialize as entity_linked edges per capture. */
export const ENTITY_LINKED_EDGE_CAP = 50

export const ENTITY_LINKED_RELATIONSHIP = 'entity_linked' as const
