/**
 * Canonical agent contracts: thresholds, versions, models, and handoff validators.
 * Use this for audits, tests, and to keep agent implementations aligned.
 */

import {
  parseSemanticRelationshipType,
  type SemanticRelationshipType,
} from '../claims'

export const MODEL_CONNECTOR = 'claude-sonnet-4-6' as const
export const MODEL_DEVELOPER = 'claude-sonnet-4-6' as const
export const MODEL_SYNTHESISER = 'claude-sonnet-4-6' as const

/** Synthesiser: minimum ideas in a connected component. */
export const SYNTHESISER_MIN_CLUSTER_SIZE = 4

/** Synthesiser: maximum ideas in a cluster before splitting by theme. */
export const SYNTHESISER_MAX_CLUSTER_SIZE = 15

/** Synthesiser: edges at or above this strength form cluster adjacency. */
export const SYNTHESISER_STRONG_EDGE_THRESHOLD = 0.5

/** Synthesiser: minimum LLM confidence to persist a complete synthesis. */
export const SYNTHESISER_CONFIDENCE_GATE = 0.6

/** Edges at or below this strength are archived by the connector. */
export const CONNECTOR_ARCHIVE_THRESHOLD = 0.25

/** Developer only processes ideas with at least this many incident edges (any direction). */
export const DEVELOPER_MIN_CONNECTIONS = 3

export const AGENT_VERSION_TAGGER = 'tagger_v1'
export const AGENT_VERSION_CONNECTOR = 'connector_v2'
export const AGENT_VERSION_DEVELOPER = 'developer_v1'
export const AGENT_VERSION_SYNTHESISER = 'synthesiser_v1'

export const KNOWN_AGENT_VERSIONS = new Set([
  AGENT_VERSION_TAGGER,
  AGENT_VERSION_CONNECTOR,
  AGENT_VERSION_DEVELOPER,
  AGENT_VERSION_SYNTHESISER,
])

/** Legacy writer_profiles.themes_fingerprint cap (table is vestigial). */
export const THINKER_PROFILE_MAX_THEMES = 20

/** Heuristic: flag ideas whose theme array grows unusually large. */
export const IDEAS_THEMES_WARN_THRESHOLD = 40

export type DevelopmentHandoff = {
  suggested_angles: string[]
  opening_paragraph: string
  questions_to_explore: string[]
}

export function isStrengthInRange(score: number | null | undefined): boolean {
  if (score == null || Number.isNaN(score)) return false
  return score >= 0 && score <= 1
}

export type IdeaIntent = 'generative' | 'reflective' | 'observational'
export type IdeaPosture = 'open' | 'closed' | 'seeking'

const IDEA_INTENTS = new Set<IdeaIntent>(['generative', 'reflective', 'observational'])
const IDEA_POSTURES = new Set<IdeaPosture>(['open', 'closed', 'seeking'])

export type CaptureType =
  | 'idea'
  | 'strategy'
  | 'decision'
  | 'metric'
  | 'observation'
  | 'feedback'
  | 'question'
  | 'resource'
  | 'concept'
  | 'plan'

const CAPTURE_TYPES = new Set<CaptureType>([
  'idea',
  'strategy',
  'decision',
  'metric',
  'observation',
  'feedback',
  'question',
  'resource',
  'concept',
  'plan',
])

/** Connector LLM output per edge (before DB write). */
export type ConnectorAnalysis = {
  connection_score: number
  strength_score: number
  insight: string | null
  insight_score: number
  contradiction: boolean
  /** Why the contradiction exists + graph impact when contradiction is true; otherwise null. */
  contradiction_reason: string | null
  /** Pair-specific explanation of why this relationship_type applies; not a new claim. */
  relationship_why: string | null
  relationship_type: SemanticRelationshipType | 'similar'
  themes: string[]
  idea_intent?: IdeaIntent
  posture?: IdeaPosture
  capture_type?: CaptureType
  requires_external?: boolean
  requires_validation?: boolean
  requires_execution?: boolean
  requires_recommendation?: boolean
  requires_analysis?: boolean
  requires_explanation?: boolean
  is_signal?: boolean
  active_persona?: string
}

export type ConnectorCaptureMeta = {
  // Existing fields — already being passed, now properly typed
  ideaIntent: IdeaIntent
  posture: IdeaPosture
  ideaCount: number
  strengthScore: number
  activeEdgeCount: number
  themes: string[]
  contradictionFlag: boolean
  // New fields — capture classification
  captureType: CaptureType
  requiresExternal: boolean
  requiresValidation: boolean
  requiresExecution: boolean
  requiresRecommendation: boolean
  requiresAnalysis: boolean
  requiresExplanation: boolean
  isSignal: boolean
  activePersona: string
  // Thread continuity (P2) — optional until membership exists
  threadId?: string | null
  threadPosition?: number | null
  threadTitle?: string | null
  priorOpenTensions?: string[]
  threadDirection?: 'forward_move' | 'pivot' | 'consolidation' | null
}

/**
 * Strict parse of connector JSON — rejects malformed shapes instead of inventing defaults.
 * Empty `themes` is allowed when the model returns a valid array (e.g. []).
 */
export function parseConnectorAnalysis(raw: unknown): ConnectorAnalysis | null {
  if (!raw || typeof raw !== 'object') return null
  const o = raw as Record<string, unknown>
  const c = o.connection_score
  if (typeof c !== 'number' || Number.isNaN(c) || c < 0 || c > 1) return null
  if (o.insight != null && o.insight !== '' && typeof o.insight !== 'string') return null
  const insight =
    typeof o.insight === 'string' && o.insight.trim() ? o.insight.trim() : null
  let insightScore = 0
  if (typeof o.insight_score === 'number') {
    if (Number.isNaN(o.insight_score) || o.insight_score < 0 || o.insight_score > 1) {
      return null
    }
    insightScore = o.insight_score
  } else if (insight) {
    return null
  }
  if (typeof o.contradiction !== 'boolean') return null
  if (!Array.isArray(o.themes)) return null
  const themes = o.themes.map((x) => String(x).trim()).filter(Boolean)
  if (themes.length > 25) return null

  let contradiction = o.contradiction
  let relationship_type: SemanticRelationshipType | 'similar' =
    parseSemanticRelationshipType(o.relationship_type) ?? 'similar'
  if (contradiction) relationship_type = 'contradicts'
  else if (relationship_type === 'contradicts') contradiction = true

  let contradiction_reason: string | null = null
  if (contradiction) {
    if (typeof o.contradiction_reason === 'string' && o.contradiction_reason.trim()) {
      // Insight-length prose: why + graph impact (keep bounded for UI/notifications).
      contradiction_reason = o.contradiction_reason.trim().slice(0, 900)
    }
  }

  let relationship_why: string | null = null
  if (typeof o.relationship_why === 'string' && o.relationship_why.trim()) {
    relationship_why = o.relationship_why.trim().slice(0, 320)
  }

  let idea_intent: IdeaIntent | undefined
  let posture: IdeaPosture | undefined
  if (typeof o.idea_intent === 'string' && IDEA_INTENTS.has(o.idea_intent as IdeaIntent)) {
    idea_intent = o.idea_intent as IdeaIntent
  }
  if (typeof o.posture === 'string' && IDEA_POSTURES.has(o.posture as IdeaPosture)) {
    posture = o.posture as IdeaPosture
  }

  let capture_type: CaptureType = 'idea'
  if (typeof o.capture_type === 'string' && CAPTURE_TYPES.has(o.capture_type as CaptureType)) {
    capture_type = o.capture_type as CaptureType
  }

  const requires_external = Boolean(o.requires_external ?? false)
  const requires_validation = Boolean(o.requires_validation ?? false)
  const requires_execution = Boolean(o.requires_execution ?? false)
  const requires_recommendation = Boolean(o.requires_recommendation ?? false)
  const requires_analysis = Boolean(o.requires_analysis ?? false)
  const requires_explanation = Boolean(o.requires_explanation ?? false)
  const is_signal = Boolean(o.is_signal ?? false)
  const active_persona =
    typeof o.active_persona === 'string' && o.active_persona.trim()
      ? o.active_persona.trim()
      : 'general'

  return {
    connection_score: c,
    strength_score: c,
    insight,
    insight_score: insight ? insightScore : 0,
    contradiction,
    contradiction_reason,
    relationship_why,
    relationship_type,
    themes,
    ...(idea_intent ? { idea_intent } : {}),
    ...(posture ? { posture } : {}),
    capture_type,
    requires_external,
    requires_validation,
    requires_execution,
    requires_recommendation,
    requires_analysis,
    requires_explanation,
    is_signal,
    active_persona,
  }
}

function normalizeSuggestedAnglesInput(
  v: string | string[] | null | undefined
): string {
  if (v == null) return ''
  if (Array.isArray(v)) {
    return v
      .map((s) => String(s).trim())
      .filter(Boolean)
      .join('\n\n')
  }
  return String(v).trim()
}

/** Validate parsed LLM output, API rows, or DB rows before upsert. */
export function validateDevelopmentHandoff(row: {
  suggested_angles?: string | string[] | null
  opening_paragraph?: string | null
  questions_to_explore?: string[] | string | null
}): { ok: true; value: DevelopmentHandoff } | { ok: false; errors: string[] } {
  const errors: string[] = []

  const anglesRaw = normalizeSuggestedAnglesInput(row.suggested_angles)
  const angles = anglesRaw
    .split(/\n\n+/)
    .map((s) => s.trim())
    .filter(Boolean)

  if (angles.length < 3) {
    errors.push(`suggested_angles: expected ≥3 segments (split on blank lines), got ${angles.length}`)
  }

  const opening = row.opening_paragraph?.trim() ?? ''
  if (!opening) {
    errors.push('opening_paragraph: empty')
  }

  let questions: string[] = []
  const q = row.questions_to_explore
  if (Array.isArray(q)) {
    questions = q.map((s) => String(s).trim()).filter(Boolean)
  } else if (typeof q === 'string') {
    questions = q
      .split(/\n/)
      .map((s) => s.trim())
      .filter(Boolean)
  }
  if (questions.length !== 5) {
    errors.push(`questions_to_explore: expected exactly 5 items, got ${questions.length}`)
  }

  if (errors.length) return { ok: false, errors }

  return {
    ok: true,
    value: {
      suggested_angles: angles,
      opening_paragraph: opening,
      questions_to_explore: questions,
    },
  }
}

/** @deprecated Use THINKER_PROFILE_MAX_THEMES */
export const WRITER_PROFILE_MAX_THEMES = THINKER_PROFILE_MAX_THEMES
