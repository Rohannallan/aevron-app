/**
 * Read contract for the plugin, MCP server, and connector.
 * Captures the person wrote, active connections, the current thinker model,
 * and linguistic patterns. One hop. Endpoint text rides on each connection.
 */

export const LAYER_MODEL_NOTE =
  'Inferences Aevron made about this person. Use them to calibrate. They are not quotes of something this person wrote.'

/** Search returns at most this many captures. */
export const LAYER_SEARCH_CAPTURE_CAP = 8

/** Active connections kept per primary capture, strongest first. */
export const LAYER_CONNECTIONS_PER_CAPTURE = 12

export const LAYER_IDEA_COLUMNS = 'id, raw_content, themes, created_at'
export const LAYER_PROFILE_COLUMNS = 'cognitive_map, linguistic_profile'
export const LAYER_EDGE_COLUMNS =
  'id, source_idea_id, target_idea_id, relationship_type, insight, contradiction, contradiction_reason, strength_score, insight_score, user_pinned, user_archived, archived_at'

/** Keys that must not appear anywhere on a layer read. */
export const LAYER_FORBIDDEN_KEYS = [
  'expression_samples',
  'writing_samples',
  'style_fingerprint',
  'thought_evolution',
  'synthesis',
  'syntheses',
  'hidden_thesis',
  'session_id',
  'sessions',
  'exploration_sessions',
  'learned_signals',
  'embedding',
  'embeddings',
  'verdict',
  'cognitive_map',
  'linguistic_profile',
  'raw_content',
  'strength_score',
  'insight_score',
  'user_archived',
  'archived_at',
  'origin',
] as const

export type LayerCapture = {
  id: string
  text: string
  created_at: string
  themes: string[]
}

export type LayerConnection = {
  id: string
  from_id: string
  to_id: string
  from_text: string
  to_text: string
  relationship: string
  insight: string | null
  contradiction: boolean
  contradiction_reason: string | null
  pinned: boolean
}

/** Summary and frontier only. Constraint fields are not on this object. */
export type LayerThinkerSparse = {
  depth: 'sparse'
  confidence: number
  summary: string | null
  active_frontier: string[]
}

export type LayerThinkerFull = {
  depth: 'full'
  confidence: number
  summary: string | null
  active_frontier: string[]
  thinking_style?: string
  reasoning_direction?: string
  epistemic_stance?: string
  settled_territory?: string[]
  resistances?: string[]
  triggers?: string[]
  dead_zones?: string[]
}

export type LayerThinkerModel = LayerThinkerSparse | LayerThinkerFull

/** Only fields whose confidence is above the agent gate. */
export type LayerLinguisticPattern = {
  vocabulary?: string[]
  reasoning_pattern?: string
  reasoning_direction?: string
  epistemic_stance?: string
  metaphor_domains?: string[]
  argument_structure?: string
  prose_habits?: string
  elevation_notes?: string
}

export type LayerRead = {
  model_note: typeof LAYER_MODEL_NOTE
  captures: LayerCapture[]
  connections: LayerConnection[]
  thinker_model: LayerThinkerModel | null
  linguistic_pattern: LayerLinguisticPattern
}

export type LayerQuery =
  | { kind: 'profile' }
  | { kind: 'search'; query: string }
  | { kind: 'neighborhood'; captureId: string; includeEndpoints?: boolean }

export type LayerReadOptions = {
  /** Injected by tests. Production search embeds with text-embedding-3-small. */
  embed?: (text: string) => Promise<number[]>
}

/** Row shape the selector understands. Extra database columns are ignored. */
export type LayerEdgeInput = {
  id: string
  source_idea_id: string
  target_idea_id: string
  relationship_type: string | null
  insight: string | null
  contradiction: boolean | null
  contradiction_reason: string | null
  strength_score: number | null
  insight_score: number | null
  user_pinned: boolean | null
  user_archived: boolean | null
  archived_at: string | null
}

export class LayerInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LayerInputError'
  }
}

export class LayerNotFoundError extends Error {
  readonly captureId: string
  constructor(captureId: string) {
    super('That capture is not available')
    this.name = 'LayerNotFoundError'
    this.captureId = captureId
  }
}
