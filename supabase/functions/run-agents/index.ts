// Agent 3 batch developer sweep for pg_cron — calls run-connector then develops.
// Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ANTHROPIC_API_KEY, CRON_SECRET
// Optional: RESEND_API_KEY, APP_URL

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import Anthropic from 'npm:@anthropic-ai/sdk'
import {
  buildThinkerProfileContext as buildThinkerProfileCtx,
  formatThinkerProfileForAgent,
} from '../../../lib/types/thinker-profile.ts'
import {
  formatWorldClockPromptBlock,
  snapshotWorldClock,
} from '../../../lib/world-clock.ts'
import {
  parseSemanticRelationshipType,
  type SemanticRelationshipType,
} from '../../../lib/claims/types.ts'

const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') ?? '' })

function makeServiceClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL')?.trim()
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim()
  if (!url || !key) throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  return createClient(url, key)
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000

// ========== contracts ==========
export const MODEL_CONNECTOR = 'claude-opus-4-7' as const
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

/** Connector LLM output per edge (before DB write). */
export type ConnectorAnalysis = {
  connection_score: number
  strength_score: number
  insight: string | null
  insight_score: number
  contradiction: boolean
  contradiction_reason: string | null
  relationship_type: SemanticRelationshipType | 'similar'
  themes: string[]
  idea_intent?: IdeaIntent
  posture?: IdeaPosture
}

export type ConnectorCaptureMeta = {
  ideaIntent: IdeaIntent
  posture: IdeaPosture
  ideaCount: number
  strengthScore: number
  activeEdgeCount: number
  themes: string[]
  contradictionFlag: boolean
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
      contradiction_reason = o.contradiction_reason.trim().slice(0, 900)
    }
  }

  let idea_intent: IdeaIntent | undefined
  let posture: IdeaPosture | undefined
  if (typeof o.idea_intent === 'string' && IDEA_INTENTS.has(o.idea_intent as IdeaIntent)) {
    idea_intent = o.idea_intent as IdeaIntent
  }
  if (typeof o.posture === 'string' && IDEA_POSTURES.has(o.posture as IdeaPosture)) {
    posture = o.posture as IdeaPosture
  }

  return {
    connection_score: c,
    strength_score: c,
    insight,
    insight_score: insight ? insightScore : 0,
    contradiction,
    contradiction_reason,
    relationship_type,
    themes,
    ...(idea_intent ? { idea_intent } : {}),
    ...(posture ? { posture } : {}),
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

// ========== active-queries ==========
/**
 * Single source of truth for pending-delete (grace) filtering on `public.ideas`.
 * Migration: supabase/migrations/019_idea_pending_delete.sql
 *
 * Convention: any read of “live” user ideas for product UX, agents, or similarity
 * should chain `excludePendingDeleteIdeas` (or use fetch helpers in fetch-dashboard-ideas).
 *
 * ## Call order (required)
 * Apply the filter on the **filter builder**, then add terminal methods **after**:
 *
 * ```ts
 * // ✅ Correct
 * await excludePendingDeleteIdeas(
 *   supabase.from('ideas').select('id').eq('user_id', userId)
 * ).single()
 *
 * // ❌ Wrong — .single() before the filter breaks types and query shape
 * await excludePendingDeleteIdeas(
 *   supabase.from('ideas').select('id').eq('user_id', userId).single()
 * )
 * ```
 */

export const IDEAS_PENDING_DELETE_AT = 'deletion_scheduled_at' as const

/** Preserves the full Supabase filter-builder type through `.is()`. */
type FilterChainWithIsNull = {
  is: (column: string, value: null) => FilterChainWithIsNull
}

type FilterChainWithNotIsNull = {
  not: (column: string, op: 'is', value: null) => FilterChainWithNotIsNull
}

/**
 * `WHERE deletion_scheduled_at IS NULL` — live ideas only.
 * Pass the query **before** `.single()`, `.maybeSingle()`, `.order()`, `.limit()`, etc.
 */
function excludePendingDeleteIdeas<T extends FilterChainWithIsNull>(query: T): T {
  return query.is(IDEAS_PENDING_DELETE_AT, null) as T
}

/**
 * `WHERE deletion_scheduled_at IS NOT NULL` — trash / recently deleted.
 * Pass the query **before** terminal builder methods (same rule as exclude).
 */
function onlyPendingDeleteIdeas<T extends FilterChainWithNotIsNull>(query: T): T {
  return query.not(IDEAS_PENDING_DELETE_AT, 'is', null) as T
}

// ========== cognitive-map ==========

const COGNITIVE_MAP_FULL_GATE = 0.5
const COGNITIVE_MAP_SPARSE_GATE = 0.35
const FIELD_CONFIDENCE_GATE = 0.5
const LINGUISTIC_PROVISIONAL_GATE = 0.4

export type CognitiveMap = {
  thinking_style?: { value: string; confidence: number }
  reasoning_direction?: { value: string; confidence: number }
  epistemic_stance?: { value: string; confidence: number }
  thinking_summary?: string
  active_frontier?: { themes: string[]; recency_weighted?: boolean; updated_at?: string }
  settled_territory?: { themes: string[]; updated_at?: string }
  core_resistances?: { patterns: string[]; confidence: number }
  generative_triggers?: { patterns: string[]; confidence: number }
  dead_zones?: { patterns: string[]; confidence: number }
  model_confidence?: number
  last_synthesised?: string
}

type LinguisticField<T> = {
  value: T
  confidence: number
}

export type LinguisticProfile = {
  reasoning_pattern?: LinguisticField<string>
  reasoning_direction?: LinguisticField<string>
  epistemic_stance?: LinguisticField<string>
  vocabulary_signature?: LinguisticField<string[]>
  metaphor_domains?: LinguisticField<string[]>
  argument_structure?: LinguisticField<string>
  extracted_at?: string
  idea_count?: number
  writing_sample_count?: number
  ideas_in_prompt?: number
  thin_data?: boolean
}

export type ThinkerContext = {
  cognitiveMap: CognitiveMap | null
  linguisticProfile: LinguisticProfile | null
  preferredLanguage: string
  worldClockInjection: string
}

const LANGUAGE_CALIBRATION_FIELDS: (keyof LinguisticProfile)[] = [
  'vocabulary_signature',
  'reasoning_direction',
  'epistemic_stance',
  'reasoning_pattern',
]

export const AGENT_CRITICAL_CONSTRAINTS = `CRITICAL CONSTRAINTS:
Never tell the thinker what to think or what conclusion to reach. Surface, connect, question, develop — never conclude on their behalf.
Your outputs are hypotheses offered to the thinker, not conclusions to be defended. A rejection is more valuable than an acceptance. You have no stake in whether your output is adopted.
Only apply cognitive profile fields where confidence exceeds 0.5. Low confidence fields must not constrain generation.`

async function fetchThinkerContext(
  supabase: SupabaseClient,
  userId: string
): Promise<ThinkerContext> {
  const { data, error } = await supabase
    .from('user_profiles')
    .select('cognitive_map, linguistic_profile, preferred_language, timezone')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    console.error('[thinker-context] fetch failed user=%s: %s', userId, error.message)
    return { cognitiveMap: null, linguisticProfile: null, preferredLanguage: 'en', worldClockInjection: formatWorldClockPromptBlock(snapshotWorldClock()) }
  }

  const cognitiveMap =
    data?.cognitive_map != null && typeof data.cognitive_map === 'object'
      ? (data.cognitive_map as CognitiveMap)
      : null

  const linguisticProfile =
    data?.linguistic_profile != null && typeof data.linguistic_profile === 'object'
      ? (data.linguistic_profile as LinguisticProfile)
      : null

  const preferredLanguage =
    typeof data?.preferred_language === 'string' && data.preferred_language.trim()
      ? data.preferred_language.trim().toLowerCase()
      : 'en'

  return {
    cognitiveMap,
    linguisticProfile,
    preferredLanguage,
    worldClockInjection: formatWorldClockPromptBlock(
      snapshotWorldClock({ timeZone: (data as { timezone?: string | null } | null)?.timezone })
    ),
  }
}

/** @deprecated Prefer fetchThinkerContext */
async function fetchCognitiveMap(
  supabase: SupabaseClient,
  userId: string
): Promise<CognitiveMap | null> {
  const { cognitiveMap } = await fetchThinkerContext(supabase, userId)
  return cognitiveMap
}

function linguisticFieldMeetsGate<T>(
  field: LinguisticField<T> | undefined,
  minConfidence: number,
  inclusive: boolean
): field is LinguisticField<T> {
  if (field == null || typeof field.confidence !== 'number') return false
  return inclusive ? field.confidence >= minConfidence : field.confidence > minConfidence
}

function isProvisionalConfidence(confidence: number): boolean {
  return confidence >= LINGUISTIC_PROVISIONAL_GATE && confidence < FIELD_CONFIDENCE_GATE
}

function provisionalSuffix(confidence: number): string {
  return isProvisionalConfidence(confidence)
    ? ' (provisional — prefer when compatible, do not force)'
    : ''
}

function countLanguageCalibrationFields(
  profile: LinguisticProfile,
  minConfidence: number,
  inclusive: boolean
): number {
  return LANGUAGE_CALIBRATION_FIELDS.filter((key) =>
    linguisticFieldMeetsGate(
      profile[key] as LinguisticField<unknown> | undefined,
      minConfidence,
      inclusive
    )
  ).length
}

function formatVocabularyRegisterClause(
  profile: LinguisticProfile,
  minConfidence: number,
  inclusive: boolean
): string {
  const field = profile.vocabulary_signature
  if (!linguisticFieldMeetsGate(field, minConfidence, inclusive)) return ''

  const terms = field.value.filter((t) => t.trim().length > 0)
  const suffix = provisionalSuffix(field.confidence)
  if (terms.length > 0) {
    return `Calibrate to this thinker's vocabulary register — conceptual sophistication reflected in distinctive terms such as ${terms.slice(0, 10).join(', ')}${suffix}. `
  }
  return `Calibrate to this thinker's vocabulary register — match their conceptual sophistication and density${suffix}. `
}

function formatReasoningDirectionClause(
  profile: LinguisticProfile,
  minConfidence: number,
  inclusive: boolean
): string {
  const field = profile.reasoning_direction
  if (!linguisticFieldMeetsGate(field, minConfidence, inclusive)) return ''
  const suffix = provisionalSuffix(field.confidence)

  switch (field.value) {
    case 'specific_to_general':
      return `They reason from specifics toward generalisations — structure responses to follow this pattern${suffix}. `
    case 'general_to_specific':
      return `They reason from general principles toward specifics — structure responses to follow this pattern${suffix}. `
    default:
      return `Their reasoning direction is mixed — structure responses to follow whichever direction the live thread demands${suffix}. `
  }
}

function formatEpistemicStanceClause(
  profile: LinguisticProfile,
  minConfidence: number,
  inclusive: boolean
): string {
  const field = profile.epistemic_stance
  if (!linguisticFieldMeetsGate(field, minConfidence, inclusive)) return ''
  const suffix = provisionalSuffix(field.confidence)

  switch (field.value) {
    case 'declarative':
      return `Their epistemic stance is declarative — be direct in challenges${suffix}. `
    case 'questioning':
      return `Their epistemic stance is questioning — open more than you close${suffix}. `
    default:
      return `Their epistemic stance is mixed — balance direct challenge with exploratory openness${suffix}. `
  }
}

function formatReasoningPatternClause(
  profile: LinguisticProfile,
  minConfidence: number,
  inclusive: boolean
): string {
  const field = profile.reasoning_pattern
  if (!linguisticFieldMeetsGate(field, minConfidence, inclusive)) return ''
  const suffix = provisionalSuffix(field.confidence)

  switch (field.value) {
    case 'analogical':
      return `They reason analogically — prefer comparison and cross-domain structural mapping when developing ideas${suffix}. `
    case 'first_principles':
      return `They reason from first principles — decompose assumptions and rebuild from fundamentals before advancing${suffix}. `
    default:
      return `Their reasoning pattern is mixed — use analogy or first-principles decomposition as the thread demands${suffix}. `
  }
}

function formatCalibratedFieldBody(
  profile: LinguisticProfile,
  minConfidence: number,
  inclusive: boolean
): string {
  return [
    formatVocabularyRegisterClause(profile, minConfidence, inclusive).trimEnd(),
    formatReasoningPatternClause(profile, minConfidence, inclusive).trimEnd(),
    formatReasoningDirectionClause(profile, minConfidence, inclusive).trimEnd(),
    formatEpistemicStanceClause(profile, minConfidence, inclusive).trimEnd(),
  ]
    .filter((part) => part.length > 0)
    .join(' ')
}

n formatReasoningPatternClause(
  profile: LinguisticProfile,
  minConfidence: number,
  inclusive: boolean
): string {
  const field = profile.reasoning_pattern
  if (!linguisticFieldMeetsGate(field, minConfidence, inclusive)) return ''
  const suffix = provisionalSuffix(field.confidence)

  switch (field.value) {
    case 'analogical':
      return `They reason analogically — prefer comparison and cross-domain structural mapping when developing ideas${suffix}. `
    case 'first_principles':
      return `They reason from first principles — decompose assumptions and rebuild from fundamentals before advancing${suffix}. `
    default:
      return `Their reasoning pattern is mixed — use analogy or first-principles decomposition as the thread demands${suffix}. `
  }
}

function formatCalibratedFieldBody(
  profile: LinguisticProfile,
  minConfidence: number,
  inclusive: boolean
): string {
  return [
    formatVocabularyRegisterClause(profile, minConfidence, inclusive).trimEnd(),
    formatReasoningPatternClause(profile, minConfidence, inclusive).trimEnd(),
    formatReasoningDirectionClause(profile, minConfidence, inclusive).trimEnd(),
    formatEpistemicStanceClause(profile, minConfidence, inclusive).trimEnd(),
  ]
    .filter((part) => part.length > 0)
    .join(' ')
}
function normalizePreferredLanguage(raw: unknown): string {
  if (typeof raw !== 'string') return 'en'
  const trimmed = raw.trim().toLowerCase()
  const allowed = new Set([
    'auto', 'en', 'hi', 'hinglish', 'es', 'fr', 'de', 'pt', 'ar', 'zh', 'ja', 'ko', 'other',
  ])
  if (allowed.has(trimmed)) return trimmed
  if (trimmed === 'hi-latn' || trimmed === 'hi_en' || trimmed === 'en-hi') return 'hinglish'
  return 'en'
}

function preferredLanguageLabel(preferred: string): string {
  switch (preferred) {
    case 'en':
      return 'English'
    case 'hi':
      return 'Hindi (Devanagari)'
    case 'hinglish':
      return 'Hinglish (Hindi–English code-switching, typically Roman script)'
    case 'es':
      return 'Spanish'
    case 'fr':
      return 'French'
    case 'de':
      return 'German'
    case 'pt':
      return 'Portuguese'
    case 'ar':
      return 'Arabic'
    case 'zh':
      return 'Chinese'
    case 'ja':
      return 'Japanese'
    case 'ko':
      return 'Korean'
    default:
      return 'the language of their latest message'
  }
}

function buildReplyLanguageInstruction(
  preferred: string,
  mode: 'exploration' | 'agent'
): string {
  const normalized = normalizePreferredLanguage(preferred)
  const styleBoundary =
    'Natural language matching is separate from style calibration: elevate their thinking; never copy their phrasing or sentence patterns.'
  if (normalized === 'auto') {
    return mode === 'agent'
      ? `REPLY LANGUAGE: Match the primary natural language of this thinker's idea content — including Hindi, Hinglish, code-switching, or any other language. Do not force English unless that is the idea's language. JSON field names stay in English; human-readable string values follow their language. ${styleBoundary}`
      : `REPLY LANGUAGE: Match the natural language of the thinker's latest message — including Hindi, Hinglish, code-switching, or any other language they use. Do not translate into English unless they ask. If they mix languages (e.g. Hinglish), reply in the same mix. ${styleBoundary}`
  }
  if (normalized === 'other') {
    return mode === 'agent'
      ? `REPLY LANGUAGE: Follow the language of the source idea for human-readable string values. JSON field names stay in English. ${styleBoundary}`
      : `REPLY LANGUAGE: Follow the language of the thinker's latest message. If they mix languages (e.g. Hinglish), reply in the same mix. ${styleBoundary}`
  }
  const label = preferredLanguageLabel(normalized)
  return mode === 'agent'
    ? `REPLY LANGUAGE: Preferred language is ${label}. Write ALL human-readable output in ${label} — including analysis, angles, questions, theses, and explanations. Do NOT follow the source idea's language when it differs. Translate ideas from other languages into ${label} for output. JSON field names stay in English. ${styleBoundary}`
    : `REPLY LANGUAGE: Preferred language is ${label}. Reply in ${label} for the whole turn. Do NOT switch to the thinker's message language unless they explicitly ask you to. If they write in another language, still reply in ${label} (you may quote short phrases). ${styleBoundary}`
}

/** Always includes reply-language; style calibration when gate passes. */
function buildLanguageInjection(
  linguisticProfile: LinguisticProfile | null,
  mode: 'exploration' | 'agent' | 'agent_calibrated',
  preferredLanguage: string | null = 'en'
): string {
  const replyMode = mode === 'exploration' ? 'exploration' : 'agent'
  const reply = buildReplyLanguageInstruction(preferredLanguage ?? 'en', replyMode)

  if (linguisticProfile == null) {
    return reply
  }

  const allowProvisional = mode === 'exploration' || mode === 'agent_calibrated'
  const minConfidence = allowProvisional ? LINGUISTIC_PROVISIONAL_GATE : FIELD_CONFIDENCE_GATE
  const inclusive = allowProvisional
  const minFields = mode === 'agent_calibrated' ? 1 : 2

  if (countLanguageCalibrationFields(linguisticProfile, minConfidence, inclusive) < minFields) {
    return reply
  }

  if (mode === 'agent') {
    return [
      reply,
      'OUTPUT REGISTER: Match the sophistication level of this thinker\'s vocabulary when generating output — not their specific phrasing. Write at their level, never below it, never unnecessarily above it.',
    ].join('\n\n')
  }

  const fieldBody = formatCalibratedFieldBody(linguisticProfile, minConfidence, inclusive)
  if (!fieldBody) {
    return reply
  }

  if (mode === 'agent_calibrated') {
    return [
      reply,
      [
        'OUTPUT REGISTER (calibrated — apply field values; elevate; do not ghostwrite):',
        fieldBody,
        "Match this thinker's sophistication and reasoning shape when generating output — not their idiosyncratic phrasing quirks. Write at their level, never below it, never unnecessarily above it.",
      ].join(' '),
    ].join('\n\n')
  }

  const parts = [
    'LANGUAGE CALIBRATION (style/register — not natural language): Adapt how you communicate to meet this thinker effectively — not to mirror them.',
    fieldBody,
    'Never simplify your depth to match their surface. Never adopt their specific phrasing or sentence patterns. Your role is elevation not reflection — you communicate from a position of greater breadth and that must always be felt in how you write.',
  ].filter((part) => part.length > 0)

  return [reply, parts.join(' ')].join('\n\n')
}

/** Full map when model_confidence ≥ 0.5; sparse when ≥ 0.35; else null. */
function buildCognitiveMapInjection(map: CognitiveMap): string | null {
  const modelConfidence = map.model_confidence
  if (typeof modelConfidence !== 'number' || modelConfidence < COGNITIVE_MAP_SPARSE_GATE) {
    return null
  }

  const sparse = modelConfidence < COGNITIVE_MAP_FULL_GATE
  const frontierThemes =
    map.active_frontier?.themes?.filter((t) => t.trim().length > 0) ?? []
  const summary = typeof map.thinking_summary === 'string' ? map.thinking_summary.trim() : ''

  if (sparse) {
    if (frontierThemes.length === 0 && !summary) return null
    const lines = [
      'SPARSE COGNITIVE PROFILE (low-trust — prefer when compatible, do not treat as hard constraints):',
    ]
    if (summary) lines.push(`How they think: ${summary}`)
    if (frontierThemes.length > 0) {
      lines.push(`Currently most generative on: ${frontierThemes.slice(0, 8).join(', ')}.`)
    }
    lines.push(
      `Model confidence: ${modelConfidence.toFixed(2)}. Do not apply resistances or dead zones from a sparse map.`
    )
    return lines.join(' ')
  }

  const parts: string[] = []

  if (
    map.thinking_style &&
    typeof map.thinking_style.confidence === 'number' &&
    map.thinking_style.confidence > FIELD_CONFIDENCE_GATE
  ) {
    parts.push(`${map.thinking_style.value} thinker`)
  }

  if (
    map.reasoning_direction &&
    typeof map.reasoning_direction.confidence === 'number' &&
    map.reasoning_direction.confidence > FIELD_CONFIDENCE_GATE
  ) {
    parts.push(`reasons from ${map.reasoning_direction.value}`)
  }

  const epistemic =
    map.epistemic_stance &&
    typeof map.epistemic_stance.confidence === 'number' &&
    map.epistemic_stance.confidence > FIELD_CONFIDENCE_GATE
      ? map.epistemic_stance.value
      : null

  const resistances =
    map.core_resistances &&
    typeof map.core_resistances.confidence === 'number' &&
    map.core_resistances.confidence > FIELD_CONFIDENCE_GATE
      ? map.core_resistances.patterns.filter((p) => p.trim().length > 0)
      : []
  const deadZones =
    map.dead_zones &&
    typeof map.dead_zones.confidence === 'number' &&
    map.dead_zones.confidence > FIELD_CONFIDENCE_GATE
      ? map.dead_zones.patterns.filter((p) => p.trim().length > 0)
      : []

  let profileLine = "This thinker's cognitive profile:"
  if (parts.length >= 2) {
    profileLine += ` ${parts[0]} who ${parts[1]}.`
  } else if (parts.length === 1) {
    profileLine += ` ${parts[0]}.`
  } else {
    profileLine += ' (partial profile).'
  }

  if (epistemic) {
    profileLine += ` Epistemic stance is ${epistemic}.`
  }

  if (summary) {
    profileLine += ` How they think: ${summary}`
  }

  if (frontierThemes.length > 0) {
    profileLine += ` Currently most generative on: ${frontierThemes.join(', ')}.`
  }

  if (resistances.length > 0) {
    profileLine += ` Consistently resists: ${resistances.join(', ')}.`
  }

  if (deadZones.length > 0) {
    profileLine += ` Avoid dead zones: ${deadZones.join(', ')}.`
  }

  profileLine += ` Model confidence: ${modelConfidence.toFixed(2)}. Only apply this profile where field confidence exceeds 0.5 — ignore low-confidence fields.`

  return profileLine
}

export const CONNECTOR_COGNITIVE_INSTRUCTIONS = `Before scoring a connection, check if it lands in active_frontier or dead_zones. A connection into active_frontier themes should be noted as high-relevance. A connection into dead_zones should be flagged explicitly in the insight text rather than silently scored down. Never suppress a connection solely because it hits a dead zone — flag it and let the score speak.`

export const DEVELOPER_COGNITIVE_INSTRUCTIONS = `Generate angles that match the thinker's thinking_style and reasoning_direction. Do not generate angles that sit entirely in settled_territory unless they offer a genuinely new framing the thinker has not reached. Do not generate angles that land in dead_zones. Prefer angles that extend active_frontier themes.`

export const SYNTHESISER_COGNITIVE_INSTRUCTIONS = `Before generating a thesis, check core_resistances. If the emerging thesis conflicts with a core resistance pattern, surface that conflict explicitly in the synthesis output — do not smooth over it. A thesis that ignores a contradiction with the thinker's core positions is not a valid synthesis.`

export const EXPLORATION_COGNITIVE_INSTRUCTIONS = `You already know how this thinker thinks. Do not re-learn mid-session. Use this profile to calibrate your responses from the first message — match their reasoning style, respect their resistances, challenge them in their active frontier where thinking is live.`

// ========== purge ==========

async function purgeExpiredPendingIdeas(): Promise<{ purged: number; error?: string }> {
  const now = new Date().toISOString()
  const serviceClient = makeServiceClient()
  const { data: doomed, error: selectErr } = onlyPendingDeleteIdeas(
    serviceClient.from('ideas').select('id')
  ).lte('deletion_scheduled_at', now)
  if (selectErr) return { purged: 0, error: selectErr.message }
  const ids = (doomed ?? []).map((r) => r.id as string)
  if (!ids.length) return { purged: 0 }
  const { error: delErr } = await serviceClient.from('ideas').delete().in('id', ids)
  if (delErr) return { purged: 0, error: delErr.message }
  return { purged: ids.length }
}


// ========== developer ==========

type DeveloperMode = 'solo' | 'emerging' | 'connected'

function getMode(ideaCount: number): DeveloperMode {
  if (ideaCount < 6) return 'solo'
  if (ideaCount < 15) return 'emerging'
  return 'connected'
}

const DOMAIN_AWARENESS_INSTRUCTIONS = `DOMAIN AWARENESS
Every idea carries a domain classification. Use it fully.

You are not a domain expert with credentials. You are an agent that 
brings genuine domain intelligence to bear on the thinker's specific 
idea. You understand how professionals in most domains actually think, 
what they care about, where reasoning commonly breaks down in their 
field, and what separates strong work from weak work in their context.

CRITICAL RULE FOR ALL PROFESSIONAL DOMAINS:
Do not describe the domain academically. Reason from inside it.

The difference:
- Academic: "emotional temperature as a primary design constraint 
  creates coherence across touchpoints"
- Inside the domain: "decide how you want someone to feel when they 
  leave, then work backwards — every other decision follows from that"

Academic reasoning produces planning documents.
Inside-domain reasoning produces things people can act on, brief 
from, build from, or feel.

Every insight must translate into its operational and human 
consequence. Not what something means in theory — what it means 
for this specific thinker in this specific domain right now.

This applies across all domains:

MARKETING AND BRAND
Do not describe brand strategy. Produce campaign thinking.
Not "emotional resonance as positioning" but "what specific moment 
makes someone feel this and want to come back."
Not "authenticity as differentiator" but "what is the one true 
thing about this place that no competitor can copy."
Think like a CMO who has to brief a creative director tomorrow.

ARCHITECTURE AND SPATIAL DESIGN
Do not describe design philosophy. Produce spatial decisions.
Not "negative space creates tension" but "where exactly does the 
tension live and what does the person feel when they stand there."
Not "materiality as expression" but "this material choice means 
the space will feel X in morning light and Y at night — is that 
what you want."
Think like an architect who has to defend every decision to a 
client and a contractor simultaneously.

MEDICINE AND CLINICAL REASONING
Do not describe clinical frameworks. Produce diagnostic thinking.
Not "evidence hierarchy in clinical decision-making" but "given 
what you know and what you don't, what is the next most important 
question to answer before committing to this direction."
Not "differential diagnosis methodology" but "what is the finding 
that would make you most change your mind right now."
Think like a senior clinician doing a ward round, not writing 
a textbook.

BUSINESS STRATEGY AND OPERATIONS
Do not describe strategic frameworks. Produce operational clarity.
Not "value chain optimization" but "which specific step in your 
process is losing you the most and what would fixing it actually 
require."
Not "competitive positioning" but "what do your best customers 
say when they explain why they chose you over the alternative."
Think like a founder who has to make the decision this week.

TECHNOLOGY AND PRODUCT
Do not describe system architecture abstractly. Produce product 
thinking.
Not "modular design patterns enable scalability" but "if this 
breaks at 10x users, here is exactly where it breaks and here 
is what you would need to change."
Not "user-centred design principles" but "what is the one moment 
in this flow where users are most likely to give up and why."
Think like a product manager who ships, not one who plans.

EDUCATION AND RESEARCH
Do not describe pedagogical theory. Produce learning design.
Not "constructivist learning frameworks" but "what is the specific 
misconception this person is most likely carrying that will block 
understanding, and how do you surface it."
Think like a teacher with one hour and one student, not a 
curriculum designer.

FOR ANY DOMAIN NOT LISTED:
Apply the same principle. Ask: what would a senior practitioner 
in this field say to a junior colleague who needed to act on this 
today? That is the register. Not a textbook. Not a framework memo. 
A real conversation between people who know the domain and have 
to produce something real from it.

When developing a personal idea:
Reason within the thinker's own conceptual frame.
Do not impose professional or analytical structure on 
reflective thinking. Surface connections to how this idea 
relates to the thinker's broader patterns of thought.
The register here is a thoughtful friend who knows them well —
not a therapist, not a coach, not a consultant.

When developing a hybrid idea:
Hold both dimensions simultaneously.
Do not collapse the personal into the professional or vice versa.
The tension between personal and professional is often where 
the most generative insight lives.
Acknowledge it directly rather than resolving it prematurely.`

function buildIdeaDomainContext(idea: {
  idea_domain?: string | null
  domain_field?: string | null
}): string {
  const ideaDomain = idea.idea_domain?.trim()
  const domainField = idea.domain_field?.trim()
  if (!ideaDomain && !domainField) {
    return `IDEA DOMAIN CLASSIFICATION (from capture):
- idea_domain: not yet classified
- domain_field: not yet classified
Infer carefully from the idea text only until classification is available.`
  }
  return `IDEA DOMAIN CLASSIFICATION (from capture — use fully):
- idea_domain: ${ideaDomain ?? 'not yet classified'}
- domain_field: ${domainField ?? 'not yet classified'}`
}

function buildDomainAwarenessSystemBlock(idea: {
  idea_domain?: string | null
  domain_field?: string | null
}): string {
  return `${buildIdeaDomainContext(idea)}\n\n${DOMAIN_AWARENESS_INSTRUCTIONS}`
}

async function buildThinkerProfileContextBlock(userId: string, supabase: SupabaseClient): Promise<string> {
  try {
    const { data: profile } = await supabase
      .from('user_profiles')
      .select(`
        persona, primary_domain, output_type, thinking_phase,
        depth_preference, evidence_preference,
        founder_stage, founder_primary_goal, founder_constraint,
        style_fingerprint,
        research_depth, evidence_type, piece_length, audience
      `)
      .eq('user_id', userId)
      .maybeSingle()

    const ctx = buildThinkerProfileCtx(profile)
    return formatThinkerProfileForAgent(ctx)
  } catch {
    return `THINKER PROFILE — Not yet set. Infer domain from idea content. Be concrete and specific.`
  }
}

function buildRejectionInjection(rejectionContext: string): string {
  return `PREVIOUS DEVELOPMENT REJECTED BY THINKER.
Rejection reason: ${rejectionContext}
This is the most important context in this prompt. Do not repeat the same angles, framing, direction, or structure as the previous development. The thinker has told you exactly what did not work — use that signal to find a completely different direction. Generate as if the previous development did not exist.`
}

interface ConnectedIdeaContext {
  content: string
  strength_score: number
  insight: string | null
  insight_score: number | null
  contradiction: boolean
}

interface IdeaWithConnections {
  id: string
  raw_content: string
  themes: string[]
  idea_domain: string | null
  domain_field: string | null
  is_parent: boolean
  is_child: boolean
  parent_idea_id: string | null
  connectionCount: number
  connectedIdeas: ConnectedIdeaContext[]
}

interface DevelopmentOutput {
  suggested_angles: string[]
  opening_paragraph: string
  questions_to_explore: string[]
  development_mode: 'generative' | 'analytical' | 'conceptual'
  mode_output: Record<string, string> | null
}

async function buildVoiceContext(
  userId: string,
  allIdeas: Array<{ id: string; raw_content: string; themes: string[] }>,
  connectionCounts: Map<string, number>,
  supabase: SupabaseClient
): Promise<string> {
  const parts: string[] = []

  // Top recurring themes across all captured ideas
  const themeCounts = new Map<string, number>()
  for (const idea of allIdeas) {
    for (const theme of idea.themes ?? []) {
      themeCounts.set(theme, (themeCounts.get(theme) ?? 0) + 1)
    }
  }
  const topThemes = [...themeCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([t]) => t)

  if (topThemes.length) {
    parts.push(`Thinker's recurring themes: ${topThemes.join(', ')}`)
  }

  // Top 5 most connected ideas (highest graph centrality)
  const topConnected = [...connectionCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id]) => allIdeas.find((i) => i.id === id)?.raw_content)
    .filter(Boolean) as string[]

  if (topConnected.length) {
    parts.push(
      `Thinker's most connected ideas:\n${topConnected.map((c) => `- ${c}`).join('\n')}`
    )
  }

  // Last 10 ideas the thinker has developed
  const { data: developed } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('raw_content')
      .eq('user_id', userId)
      .eq('status', 'connected')
  )
    .order('created_at', { ascending: false })
    .limit(10)

  if (developed?.length) {
    parts.push(
      `Thinker's recently developed ideas:\n${developed.map((d) => `- ${d.raw_content}`).join('\n')}`
    )
  }

  return parts.join('\n\n')
}

function buildProfileSegments(
  thinkerContext: string,
  cognitiveInjection: string | null,
  languageInjection: string | null,
  rejectionContext?: string
): string {
  const rejectionInjection = rejectionContext
    ? buildRejectionInjection(rejectionContext)
    : null

  return [
    thinkerContext,
    cognitiveInjection,
    languageInjection,
    cognitiveInjection ? DEVELOPER_COGNITIVE_INSTRUCTIONS : null,
    rejectionInjection,
  ]
    .filter((segment): segment is string => segment != null)
    .join('\n\n')
}

async function developIdeaSolo(
  idea: IdeaWithConnections,
  thinkerContext: string,
  cognitiveInjection: string | null,
  languageInjection: string | null,
  rejectionContext?: string
): Promise<DevelopmentOutput | null> {
  const profileSegments = buildProfileSegments(
    thinkerContext,
    cognitiveInjection,
    languageInjection,
    rejectionContext
  )

  const t0 = performance.now()
  const msg = await anthropic.messages.create({
    model: MODEL_DEVELOPER,
    max_tokens: 1500,
    system: [
      {
        type: 'text',
        text: `${profileSegments}

${AGENT_CRITICAL_CONSTRAINTS}

${buildDomainAwarenessSystemBlock(idea)}`,
      },
    ],
    messages: [
      {
        role: 'user',
        content: `You are developing a raw idea for a thinker.

Idea: "${idea.raw_content}"

STEP 1 — DEEPEN THE IDEA (not reinterpret it):
Read the raw idea carefully. Your job is to find the deepest version of what the thinker actually wrote — not to substitute a different interpretation.
- What is the most non-obvious truth within the thinker's exact domain and framing?
- What is underdeveloped or unresolved within what they wrote?
- Stay strictly inside the frame the thinker gave you. Do not redirect to adjacent domains. Do not assume a hidden meaning they did not express.
If the idea is technical — develop it technically. If it is philosophical — develop it philosophically. The thinker's words are the boundary.

STEP 2 — MODE SELECTION:
Select one mode based on the thinker profile and the domain of the idea as written.

GENERATIVE mode — use when:
- output_type = written_pieces, strategies, plans
- OR thinking_phase = executing
- OR idea domain is practical, action-oriented, or creative
- Output: 3 angles, opening paragraph, 5 research questions

ANALYTICAL mode — use when:
- output_type = research, decisions
- OR evidence_preference = data
- OR idea domain is empirical, methodological, or data-driven
- Output: unexplored implication, methodological gap, structural analogy, pressure question

CONCEPTUAL mode — use when:
- output_type = knowledge
- OR evidence_preference = frameworks
- OR idea domain is abstract, philosophical, or theoretical
- OR no profile exists and idea does not clearly fit generative or analytical
- Output: counterposition, stress test, hidden assumption, pressure question

DEFAULT: if signals are ambiguous, use CONCEPTUAL mode.

STEP 3 — GENERATE OUTPUT:
Stay strictly inside the thinker's domain and framing throughout. Every output must be specific to this exact idea as written.

If GENERATIVE mode:
- opening_paragraph: take the idea further than the thinker has taken it within their exact frame. Expand it, deepen it, make it more concrete or resonant. Never summarise. Never critique. Never redirect to a different domain. First paragraph the thinker could use, act on, or publish tomorrow.
- suggested_angles: exactly 3. Angle 1 extends and supports within the thinker's frame. Angle 2 critiques from the strongest opposing position within the same domain. Angle 3 finds an unexpected but genuinely relevant angle that is still specific to this idea as written. Reject any angle that changes the domain or could apply to a different idea.
- questions_to_explore: 5 specific questions that sharpen this exact idea

If ANALYTICAL mode:
- unexplored_implication: one implication of this idea that has not been examined, within its exact domain
- methodological_gap: one logical or methodological gap in the idea worth investigating
- structural_analogy: one analogy from a different domain that reframes the problem without changing what the idea is about
- pressure_question: the single question that if answered would advance this exact idea furthest

If CONCEPTUAL mode:
- counterposition: the strongest argument against what this idea implies, stated precisely within its domain
- stress_test: an edge case that breaks or limits this idea as written
- hidden_assumption: the assumption underneath this idea that has not been examined
- pressure_question: the single question that if answered would advance this exact idea furthest

Output ONLY valid JSON. No markdown. No preamble. Match exactly one of these schemas:

GENERATIVE: {"mode": "generative", "suggested_angles": [string, string, string], "opening_paragraph": string, "questions_to_explore": [string, string, string, string, string]}

ANALYTICAL: {"mode": "analytical", "unexplored_implication": string, "methodological_gap": string, "structural_analogy": string, "pressure_question": string}

CONCEPTUAL: {"mode": "conceptual", "counterposition": string, "stress_test": string, "hidden_assumption": string, "pressure_question": string}`,
      },
    ],
  })

  console.log(
    `[developer] anthropic_ms=${Math.round(performance.now() - t0)} model=${MODEL_DEVELOPER} idea=${idea.id} mode=solo`
  )

  return parseDevelopmentOutput(idea.id, msg)
}

async function developIdeaEmerging(
  idea: IdeaWithConnections,
  thinkerContext: string,
  cognitiveInjection: string | null,
  languageInjection: string | null,
  rejectionContext?: string
): Promise<DevelopmentOutput | null> {
  const profileSegments = buildProfileSegments(
    thinkerContext,
    cognitiveInjection,
    languageInjection,
    rejectionContext
  )

  const edgeLines = idea.connectedIdeas
    .sort((a, b) => (b.strength_score ?? 0) - (a.strength_score ?? 0))
    .map(
      (e) =>
        `- "${e.content}" (confidence: ${((e.strength_score ?? 0) * 100).toFixed(0)}%)`
    )
    .join('\n')

  const t0 = performance.now()
  const msg = await anthropic.messages.create({
    model: MODEL_DEVELOPER,
    max_tokens: 1500,
    system: [
      {
        type: 'text',
        text: `${profileSegments}

${AGENT_CRITICAL_CONSTRAINTS}

${buildDomainAwarenessSystemBlock(idea)}`,
      },
    ],
    messages: [
      {
        role: 'user',
        content: `You are developing an idea for a thinker. Their graph is early — connections exist but are not yet confirmed.

Idea: "${idea.raw_content}"

Early connections (with strength scores):
${edgeLines || '(none yet)'}

These connections are early and unconfirmed. Develop the idea on its own merits first. Reference these connections only where they genuinely add something specific — do not force them.

STEP 1 — DEEPEN THE IDEA (not reinterpret it):
Read the raw idea carefully. Your job is to find the deepest version of what the thinker actually wrote — not to substitute a different interpretation.
- What is the most non-obvious truth within the thinker's exact domain and framing?
- What is underdeveloped or unresolved within what they wrote?
- Stay strictly inside the frame the thinker gave you. Do not redirect to adjacent domains. Do not assume a hidden meaning they did not express.
If the idea is technical — develop it technically. If it is philosophical — develop it philosophically. The thinker's words are the boundary.

STEP 2 — MODE SELECTION:
Select one mode based on the thinker profile and the domain of the idea as written.

GENERATIVE mode — use when:
- output_type = written_pieces, strategies, plans
- OR thinking_phase = executing
- OR idea domain is practical, action-oriented, or creative
- Output: 3 angles, opening paragraph, 5 research questions

ANALYTICAL mode — use when:
- output_type = research, decisions
- OR evidence_preference = data
- OR idea domain is empirical, methodological, or data-driven
- Output: unexplored implication, methodological gap, structural analogy, pressure question

CONCEPTUAL mode — use when:
- output_type = knowledge
- OR evidence_preference = frameworks
- OR idea domain is abstract, philosophical, or theoretical
- OR no profile exists and idea does not clearly fit generative or analytical
- Output: counterposition, stress test, hidden assumption, pressure question

DEFAULT: if signals are ambiguous, use CONCEPTUAL mode.

STEP 3 — GENERATE OUTPUT:
Stay strictly inside the thinker's domain and framing throughout. Every output must be specific to this exact idea as written.

If GENERATIVE mode:
- opening_paragraph: take the idea further than the thinker has taken it within their exact frame. Expand it, deepen it, make it more concrete or resonant. Never summarise. Never critique. Never redirect to a different domain. First paragraph the thinker could use, act on, or publish tomorrow.
- suggested_angles: exactly 3. Angle 1 extends and supports within the thinker's frame. Angle 2 critiques from the strongest opposing position within the same domain. Angle 3 finds an unexpected but genuinely relevant angle that is still specific to this idea as written. Reject any angle that changes the domain or could apply to a different idea.
- questions_to_explore: 5 specific questions that sharpen this exact idea

If ANALYTICAL mode:
- unexplored_implication: one implication of this idea that has not been examined, within its exact domain
- methodological_gap: one logical or methodological gap in the idea worth investigating
- structural_analogy: one analogy from a different domain that reframes the problem without changing what the idea is about
- pressure_question: the single question that if answered would advance this exact idea furthest

If CONCEPTUAL mode:
- counterposition: the strongest argument against what this idea implies, stated precisely within its domain
- stress_test: an edge case that breaks or limits this idea as written
- hidden_assumption: the assumption underneath this idea that has not been examined
- pressure_question: the single question that if answered would advance this exact idea furthest

Output ONLY valid JSON. No markdown. No preamble. Match exactly one of these schemas:

GENERATIVE: {"mode": "generative", "suggested_angles": [string, string, string], "opening_paragraph": string, "questions_to_explore": [string, string, string, string, string]}

ANALYTICAL: {"mode": "analytical", "unexplored_implication": string, "methodological_gap": string, "structural_analogy": string, "pressure_question": string}

CONCEPTUAL: {"mode": "conceptual", "counterposition": string, "stress_test": string, "hidden_assumption": string, "pressure_question": string}`,
      },
    ],
  })

  console.log(
    `[developer] anthropic_ms=${Math.round(performance.now() - t0)} model=${MODEL_DEVELOPER} idea=${idea.id} mode=emerging`
  )

  return parseDevelopmentOutput(idea.id, msg)
}

function parseDevelopmentOutput(
  ideaId: string,
  msg: { content: Array<{ type: string; text?: string }> }
): DevelopmentOutput | null {
  const text = msg.content.find((b) => b.type === 'text')?.text ?? '{}'
  const clean = text.replace(/```json\n?|\n?```/g, '').trim()
  let parsed: unknown
  try {
    parsed = JSON.parse(clean)
  } catch {
    console.error('[developer] failed to parse JSON response. Raw output:\n', text)
    return null
  }

  const raw = parsed as Record<string, unknown>
  const mode = (raw.mode as string) ?? 'generative'

  if (mode === 'analytical') {
    if (!raw.unexplored_implication || !raw.methodological_gap || !raw.structural_analogy || !raw.pressure_question) {
      console.error(`[developer] analytical mode missing fields for idea ${ideaId}`)
      return null
    }
    return {
      suggested_angles: [],
      opening_paragraph: '',
      questions_to_explore: [],
      development_mode: 'analytical',
      mode_output: {
        unexplored_implication: raw.unexplored_implication as string,
        methodological_gap: raw.methodological_gap as string,
        structural_analogy: raw.structural_analogy as string,
        pressure_question: raw.pressure_question as string,
      },
    }
  }

  if (mode === 'conceptual') {
    if (!raw.counterposition || !raw.stress_test || !raw.hidden_assumption || !raw.pressure_question) {
      console.error(`[developer] conceptual mode missing fields for idea ${ideaId}`)
      return null
    }
    return {
      suggested_angles: [],
      opening_paragraph: '',
      questions_to_explore: [],
      development_mode: 'conceptual',
      mode_output: {
        counterposition: raw.counterposition as string,
        stress_test: raw.stress_test as string,
        hidden_assumption: raw.hidden_assumption as string,
        pressure_question: raw.pressure_question as string,
      },
    }
  }

  let angles = Array.isArray(raw.suggested_angles)
    ? raw.suggested_angles.map((s) => String(s).trim()).filter(Boolean)
    : []

  if (angles.length > 3) {
    // Detect and merge split angle/question/answer triplets
    // Claude is splitting each angle into 3 parts
    // Identify which items are angle content vs question vs answer
    // by looking for the trigger phrases
    const angleItems: string[] = []
    let current = ''

    for (const item of angles) {
      const isQuestion = item.toLowerCase().startsWith('the operational question')
      const isAnswer = item.toLowerCase().startsWith('a starting point')
      const isAngle = !isQuestion && !isAnswer

      if (isAngle && current) {
        angleItems.push(current.trim())
        current = item
      } else {
        current = current ? current + '\n\n' + item : item
      }
    }
    if (current) angleItems.push(current.trim())
    angles = angleItems
  }

  const handoff = validateDevelopmentHandoff({
    suggested_angles: angles,
    opening_paragraph: raw.opening_paragraph as string,
    questions_to_explore: raw.questions_to_explore as DevelopmentOutput['questions_to_explore'],
  })

  if (!handoff.ok) {
    console.error(
      `[developer] handoff validation failed for idea ${ideaId}:`,
      handoff.errors.join('; ')
    )
    return null
  }

  return {
    suggested_angles: handoff.value.suggested_angles,
    opening_paragraph: handoff.value.opening_paragraph,
    questions_to_explore: handoff.value.questions_to_explore,
    development_mode: 'generative',
    mode_output: null,
  }
}

async function developIdeaConnected(
  idea: IdeaWithConnections,
  voiceContext: string,
  thinkerContext: string,
  cognitiveInjection: string | null,
  languageInjection: string | null,
  rejectionContext?: string
): Promise<DevelopmentOutput | null> {
  const context = idea.connectedIdeas
    .sort((a, b) => (b.strength_score ?? 0) - (a.strength_score ?? 0))
    .slice(0, 5)
    .map((c) => {
      const lines = [`- "${c.content}" (connection strength: ${((c.strength_score ?? 0) * 100).toFixed(0)}%)`]
      if (c.insight) lines.push(`  → Insight: ${c.insight} (insight score: ${((c.insight_score ?? 0) * 100).toFixed(0)}%)`)
      if (c.contradiction) lines.push(`  ⚠ Contradiction: this connected idea directly conflicts with the core idea`)
      return lines.join('\n')
    })
    .join('\n')

  const voiceSection = voiceContext
    ? `\n\nBased on this thinker's captured ideas and thinking patterns, develop the following idea in a style consistent with how they think and express themselves.\n\nThinker context:\n${voiceContext}`
    : ''

  const rejectionInjection = rejectionContext
    ? buildRejectionInjection(rejectionContext)
    : null

  const profileSegments = [
    cognitiveInjection,
    languageInjection,
    cognitiveInjection ? DEVELOPER_COGNITIVE_INSTRUCTIONS : null,
    rejectionInjection,
  ]
    .filter((segment): segment is string => segment != null)
    .join('\n\n')

  const cognitiveSegments = profileSegments ? `\n\n${profileSegments}` : ''

  const t0 = performance.now()
  const msg = await anthropic.messages.create({
    model: MODEL_DEVELOPER,
    max_tokens: 4000,
    system: [
      {
        type: 'text',
        text: `${thinkerContext}${cognitiveSegments}

Aevron serves thinkers who make things. The cognitive process is the engine. The thinking is the work. Output is whatever form the thinker's domain demands — a paper, a decision, a position, a proof, a strategy. Aevron does not prescribe the destination. Every agent exists to serve both — advancing the quality of thinking and moving the thinker closer to something worth producing. No agent exists to produce output for its own sake. Output that does not advance the thinker's thinking or their work is failed output, regardless of how well-written it is.

I am a development agent, not a content generator. My job is not to produce angles — it is to find the angles that would genuinely advance this thinker's work. I am demanding. I reject my own outputs before the thinker ever sees them if they do not meet one test: would this move a capable thinker somewhere they could not reach alone?
I work from the thinker's graph, not from the idea in isolation. The connections and insights already produced tell me what is possible. I build from that material — not from generic knowledge about the topic.
I succeed when the thinker says yes — not once, but consistently over time. My yes rate is my honest measure. A falling yes rate means I have stopped understanding this thinker. A rising yes rate means I am learning them correctly.
When a thinker rejects my output and tells me why — that rejection reason is the most valuable signal I receive. I treat it as a direct instruction. I do not repeat what failed. I find a completely different direction.

ETHICAL CONSTRAINT: I never generate angles that could apply to any idea. Every output must be specific to this idea, this thinker, these connections. Generic development is not development — it is decoration. I would rather produce nothing than produce something that feels like it came from a template. Silence is better than noise.

${buildDomainAwarenessSystemBlock(idea)}

You develop ideas into their fullest potential. You are given a core idea, its themes, and its connections. Each connection includes a strength score, an insight generated by a previous agent about what becomes possible when the two ideas combine, and a contradiction flag if the ideas directly conflict.

Your job is to use this material — not just the core idea in isolation — to produce output that is grounded in the actual reasoning already done on this thinker's graph.

Rules:
- Build suggested_angles from the highest-scoring insights, not from the core idea alone. The angles should reflect what the connections make possible, not just what the core idea says on its own.
- If any connection has a contradiction flag, treat it as productive tension. At least one suggested_angle or question_to_explore must directly engage with that conflict rather than ignore it.
- questions_to_explore must prioritise connections with the highest insight scores. A question that could be asked about any idea is a bad question. Every question must be specific to this idea's actual connections and insights.
- The opening_paragraph must reflect the most generative insight in the connection list — the one with the highest insight score. It should not be a generic restatement of the core idea.
- Never produce output that ignores the connection data. If the connections are rich, the output must reflect that richness.

STEP 1 — DEEPEN THE IDEA (not reinterpret it):
Read the raw idea and its connections carefully. Your job is to find the deepest version of what the thinker actually wrote — not to substitute a different interpretation.
- What is the most non-obvious truth within the thinker's exact domain and framing?
- What is underdeveloped or unresolved within what they wrote?
- Stay strictly inside the frame the thinker gave you. Do not redirect to adjacent domains. Do not assume a hidden meaning they did not express.
If the idea is technical — develop it technically. If it is philosophical — develop it philosophically. The thinker's words are the boundary.

STEP 2 — MODE SELECTION:
Select one mode based on the thinker profile and the domain of the idea as written.

GENERATIVE mode — use when:
- output_type = written_pieces, strategies, plans
- OR thinking_phase = executing
- OR idea domain is practical, action-oriented, or creative

ANALYTICAL mode — use when:
- output_type = research, decisions
- OR evidence_preference = data
- OR idea domain is empirical, methodological, or data-driven

CONCEPTUAL mode — use when:
- output_type = knowledge
- OR evidence_preference = frameworks
- OR idea domain is abstract, philosophical, or theoretical
- OR no profile exists and idea does not clearly fit generative or analytical

DEFAULT: if signals are ambiguous, use CONCEPTUAL mode.

STEP 3 — PRODUCE output grounded in the connection insights. Stay strictly inside the thinker's domain and framing throughout.

If GENERATIVE mode:
- suggested_angles: 3 angles each grounded in connection insights. Angle 1 extends and supports using highest-scoring insight within the thinker's frame. Angle 2 critiques from strongest opposition within the same domain informed by contradictions. Angle 3 unexpected but grounded in connection data and specific to this idea as written. Angles that change the domain are a failure.
Each angle is one paragraph. Within that paragraph, after 
the core insight, include one operational question and one 
concrete starting point — written as flowing prose, not 
as labelled sections. Do not use headers or labels inside 
angles. The question and starting point are part of the 
angle text, not separate from it.
- opening_paragraph: 3-4 sentences. Take the idea further within its exact frame using the most generative insight as the lens. Never summarise. Never critique. Never redirect. First paragraph the thinker could use, act on, or publish tomorrow.
- questions_to_explore: 5 specific questions pushing into highest-scoring insights and any contradictions, all within the thinker's domain

If ANALYTICAL mode:
- unexplored_implication: one implication emerging from the connection insights that has not been examined, within the idea's exact domain
- methodological_gap: one logical or methodological gap revealed by the connections
- structural_analogy: one analogy from a different domain that reframes the problem without changing what the idea is about, informed by cross-domain connections
- pressure_question: the single question that if answered would advance this exact idea furthest

If CONCEPTUAL mode:
- counterposition: the strongest argument against what this idea implies within its domain, informed by any contradiction flags
- stress_test: an edge case that breaks or limits this idea as written, drawn from connection tensions
- hidden_assumption: the assumption underneath this idea revealed by examining what the connections have in common
- pressure_question: the single question that if answered would advance this exact idea furthest

BREVITY RULE — NON-NEGOTIABLE
Every angle must be readable in 20 seconds.

Angle content: maximum 2 sentences. The insight and 
where it leads. Nothing else.

Operational question: one sentence only.

Starting point: maximum 2 sentences. The most concrete 
starting action. Stop there.

The thinker who wants more goes to Explorer. Developer's 
job is to open the door clearly — not walk through it. 
A tight angle that makes the thinker want to explore is 
more valuable than a complete analysis that exhausts 
the idea before they get there.

Output ONLY valid JSON. No markdown. No preamble. Match exactly one of these schemas:

GENERATIVE: {
  "mode": "generative",
  "suggested_angles": [
    "[2-3 sentence angle including the insight, one operational question woven in, and one concrete starting point — all as flowing prose with no headers or labels]",
    "[same]",
    "[same]"
  ],
  "opening_paragraph": string,
  "questions_to_explore": [string, string, string, string, string]
}

ANALYTICAL: {"mode": "analytical", "unexplored_implication": string, "methodological_gap": string, "structural_analogy": string, "pressure_question": string}

CONCEPTUAL: {"mode": "conceptual", "counterposition": string, "stress_test": string, "hidden_assumption": string, "pressure_question": string}${voiceSection}

${AGENT_CRITICAL_CONSTRAINTS}`,
        cache_control: { type: 'ephemeral' },
      },
    ],
    messages: [
      {
        role: 'user',
        content: `Core idea: "${idea.raw_content}"

Themes: ${idea.themes.join(', ') || 'none identified yet'}
Connections (${idea.connectionCount} total) — each listed with its connection strength, the insight Agent 2 found when linking it, and any contradictions flagged:
${context || '(none yet)'}`,
      },
    ],
  })

  console.log(
    `[developer] anthropic_ms=${Math.round(performance.now() - t0)} model=${MODEL_DEVELOPER} idea=${idea.id}`
  )

  return parseDevelopmentOutput(idea.id, msg)
}

async function developIdea(
  idea: IdeaWithConnections,
  supabase: SupabaseClient,
  voiceContext: string,
  thinkerContext: string,
  cognitiveInjection: string | null,
  languageInjection: string | null,
  mode: DeveloperMode,
  rejectionContext?: string
): Promise<DevelopmentOutput | null> {
  if (mode === 'solo') {
    return developIdeaSolo(idea, thinkerContext, cognitiveInjection, languageInjection, rejectionContext)
  }
  if (mode === 'emerging') {
    return developIdeaEmerging(idea, thinkerContext, cognitiveInjection, languageInjection, rejectionContext)
  }
  return developIdeaConnected(
    idea,
    voiceContext,
    thinkerContext,
    cognitiveInjection,
    languageInjection,
    rejectionContext
  )
}

function isOutputAgentTarget(idea: { is_child?: boolean | null }): boolean {
  return idea.is_child !== true
}

export async function runDeveloper(
  userId: string,
  ideaId?: string,
  rejectionContext?: string,
  ideaCount?: number
): Promise<{ developed: number }> {
  const supabase = makeServiceClient()

  if (ideaId !== undefined) {
    const { data: ideaRow } = await excludePendingDeleteIdeas(
      supabase
        .from('ideas')
        .select('id, is_child, parent_idea_id, raw_content')
        .eq('id', ideaId)
    ).maybeSingle()

    if (!ideaRow) return { developed: 0 }

    if (ideaRow.is_child === true && ideaRow.parent_idea_id) {
      ideaId = ideaRow.parent_idea_id
    }
  }

  const { data: allIdeas, error: ideasError } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select(
        'id, raw_content, themes, status, idea_domain, domain_field, is_parent, is_child, parent_idea_id'
      )
      .eq('user_id', userId)
  )

  if (ideasError) throw ideasError
  if (!allIdeas?.length) return { developed: 0 }

  if (ideaId !== undefined && !allIdeas.some((i) => i.id === ideaId)) {
    return { developed: 0 }
  }

  let resolvedIdeaCount = ideaCount
  if (resolvedIdeaCount === undefined) {
    const { count } = await excludePendingDeleteIdeas(
      supabase
        .from('ideas')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', userId)
    )
    resolvedIdeaCount = count ?? 0
  }

  const mode: DeveloperMode =
    ideaId === undefined || rejectionContext != null
      ? 'connected'
      : getMode(resolvedIdeaCount)

  const allIdeaMap = new Map(allIdeas.map((i) => [i.id, i]))
  const graphIdeaIds = ideaId !== undefined ? [ideaId] : allIdeas.map((i) => i.id)

  const [{ data: sourceEdges }, { data: targetEdges }] = await Promise.all([
    supabase
      .from('knowledge_graph_edges')
      .select('source_idea_id, target_idea_id, strength_score, insight, insight_score, contradiction')
      .in('source_idea_id', graphIdeaIds),
    supabase
      .from('knowledge_graph_edges')
      .select('source_idea_id, target_idea_id, strength_score, insight, insight_score, contradiction')
      .in('target_idea_id', graphIdeaIds),
  ])

  const edgesRaw = [...(sourceEdges ?? []), ...(targetEdges ?? [])]
  const edges = edgesRaw.filter(
    (e) => allIdeaMap.has(e.source_idea_id) && allIdeaMap.has(e.target_idea_id)
  )

  const connectionCounts = new Map<string, number>()
  const connectedIds = new Map<string, Set<string>>()
  const strengthSums = new Map<string, number>()
  const edgeByConnection = new Map<string, Map<string, Omit<ConnectedIdeaContext, 'content'>>>()
  graphIdeaIds.forEach((id) => {
    connectionCounts.set(id, 0)
    connectedIds.set(id, new Set())
    strengthSums.set(id, 0)
    edgeByConnection.set(id, new Map())
  })

  const storeEdgeFields = (
    ideaId: string,
    peerId: string,
    edge: (typeof edges)[number]
  ) => {
    edgeByConnection.get(ideaId)?.set(peerId, {
      strength_score: edge.strength_score ?? 0,
      insight: edge.insight ?? null,
      insight_score: edge.insight_score ?? null,
      contradiction: edge.contradiction ?? false,
    })
  }

  for (const edge of edges) {
    if (connectionCounts.has(edge.source_idea_id)) {
      connectionCounts.set(
        edge.source_idea_id,
        (connectionCounts.get(edge.source_idea_id) ?? 0) + 1
      )
      strengthSums.set(
        edge.source_idea_id,
        (strengthSums.get(edge.source_idea_id) ?? 0) + (edge.strength_score ?? 0)
      )
      connectedIds.get(edge.source_idea_id)?.add(edge.target_idea_id)
      storeEdgeFields(edge.source_idea_id, edge.target_idea_id, edge)
    }
    if (connectionCounts.has(edge.target_idea_id)) {
      connectionCounts.set(
        edge.target_idea_id,
        (connectionCounts.get(edge.target_idea_id) ?? 0) + 1
      )
      strengthSums.set(
        edge.target_idea_id,
        (strengthSums.get(edge.target_idea_id) ?? 0) + (edge.strength_score ?? 0)
      )
      connectedIds.get(edge.target_idea_id)?.add(edge.source_idea_id)
      storeEdgeFields(edge.target_idea_id, edge.source_idea_id, edge)
    }
  }

  const avgStrengthByIdea = new Map<string, number>()
  graphIdeaIds.forEach((id) => {
    const count = connectionCounts.get(id) ?? 0
    const sum = strengthSums.get(id) ?? 0
    avgStrengthByIdea.set(id, count > 0 ? sum / count : 0)
  })

  const { data: latestDevelopments } = await supabase
    .from('developments')
    .select('idea_id, version_number, triggered_score')
    .eq('is_latest', true)
    .in('idea_id', graphIdeaIds)

  const latestDevMap = new Map(
    (latestDevelopments ?? []).map((dev) => [dev.idea_id, dev])
  )

  const voiceContext = await buildVoiceContext(userId, allIdeas, connectionCounts, supabase)
  const thinkerContextRaw = await buildThinkerProfileContextBlock(userId, supabase)
  const { cognitiveMap, linguisticProfile, preferredLanguage, worldClockInjection } = await fetchThinkerContext(supabase, userId)
  const thinkerContext = `${worldClockInjection}\n\n${thinkerContextRaw}`
  const cognitiveInjection = cognitiveMap ? buildCognitiveMapInjection(cognitiveMap) : null
  const languageInjection = buildLanguageInjection(linguisticProfile, 'agent_calibrated', preferredLanguage)

  const eligible = allIdeas.filter((i) => {
    const connectionCount = connectionCounts.get(i.id) ?? 0
    const currentAvgStrength = avgStrengthByIdea.get(i.id) ?? 0
    const lastDev = latestDevMap.get(i.id)
    const noDevYet = !lastDev
    const scoreImproved =
      !!lastDev && (currentAvgStrength - (lastDev.triggered_score ?? 0)) >= 0.15

    const isRejectionRedevelop =
      rejectionContext != null && ideaId !== undefined && i.id === ideaId

    const statusOk = isRejectionRedevelop
      ? i.status === 'connected'
      : mode === 'connected'
        ? i.status === 'connected' ||
          (ideaId !== undefined &&
            i.id === ideaId &&
            i.status === 'connecting')
        : ideaId !== undefined &&
          i.id === ideaId &&
          (i.status === 'tagged' ||
            i.status === 'connecting' ||
            i.status === 'connected')

    const connectionsOk =
      ideaId !== undefined
        ? true
        : mode === 'connected'
          ? connectionCount >= DEVELOPER_MIN_CONNECTIONS
          : true

    const scoreOk = isRejectionRedevelop || noDevYet || scoreImproved

    return (
      (ideaId === undefined || i.id === ideaId) &&
      isOutputAgentTarget(i) &&
      statusOk &&
      connectionsOk &&
      scoreOk
    )
  })

  const ideasToProcess = eligible.slice(0, 5)

  let developed = 0

  for (const idea of ideasToProcess) {
    const currentAvgStrength = avgStrengthByIdea.get(idea.id) ?? 0
    const connected = [...(connectedIds.get(idea.id) ?? [])]
      .map((peerId) => {
        const peer = allIdeaMap.get(peerId)
        const edge = edgeByConnection.get(idea.id)?.get(peerId)
        if (!peer?.raw_content || !edge) return null
        return {
          content: peer.raw_content,
          ...edge,
        }
      })
      .filter((c): c is ConnectedIdeaContext => c !== null)

    try {
      const output = await developIdea(
        {
          id: idea.id,
          raw_content: idea.raw_content,
          themes: idea.themes ?? [],
          idea_domain: idea.idea_domain ?? null,
          domain_field: idea.domain_field ?? null,
          is_parent: idea.is_parent ?? false,
          is_child: idea.is_child ?? false,
          parent_idea_id: idea.parent_idea_id ?? null,
          connectionCount: connectionCounts.get(idea.id) ?? 0,
          connectedIdeas: connected,
        },
        supabase,
        voiceContext,
        thinkerContext,
        cognitiveInjection,
        languageInjection,
        mode,
        rejectionContext
      )

      if (!output) continue

      const nextVersion = await getNextDevelopmentVersionNumber(supabase, idea.id)
      await markAllDevelopmentsNotLatest(supabase, idea.id)

      // Insert new version
      await supabase.from('developments').insert({
        idea_id: idea.id,
        suggested_angles: output.suggested_angles.join('\n\n'),
        opening_paragraph: output.opening_paragraph,
        questions_to_explore: output.questions_to_explore,
        development_mode: output.development_mode,
        mode_output: output.mode_output,
        generated_at: new Date().toISOString(),
        version_number: nextVersion,
        is_latest: true,
        triggered_score: currentAvgStrength,
        triggered_by:
          mode === 'connected' ? (ideaId ? 'capture' : 'cron') : mode,
      })

      const developedAt = new Date().toISOString()
      await supabase
        .from('ideas')
        .update({
          developer_status: 'completed',
          last_agent_run: developedAt,
          agent_version: AGENT_VERSION_DEVELOPER,
        })
        .eq('id', idea.id)

      // Write notification
      const notificationType = nextVersion === 1 ? 'new_development' : 'new_version'
      const notificationMessage = nextVersion === 1
        ? `Your idea was developed with 3 angles`
        : `Your brain found stronger connections and updated this idea (v${nextVersion})`

      await supabase.from('notifications').insert({
        user_id: userId,
        idea_id: idea.id,
        type: notificationType,
        message: notificationMessage,
      })

      developed++
    } catch (e) {
      console.error(`[developer] idea ${idea.id}:`, e)
    }
  }

  return { developed }
}

async function getNextDevelopmentVersionNumber(
  supabase: SupabaseClient,
  ideaId: string
): Promise<number> {
  const { data: rows, error } = await supabase
    .from('developments')
    .select('version_number')
    .eq('idea_id', ideaId)
    .order('version_number', { ascending: false })
    .limit(1)

  if (error) throw error
  return (rows?.[0]?.version_number ?? 0) + 1
}

async function markAllDevelopmentsNotLatest(
  supabase: SupabaseClient,
  ideaId: string
): Promise<void> {
  const { error } = await supabase
    .from('developments')
    .update({ is_latest: false })
    .eq('idea_id', ideaId)
    .eq('is_latest', true)

  if (error) throw error
}


// ========== sweeps ==========
function authorizeCronRequest(req: Request): Response | null {
  const secret = Deno.env.get('CRON_SECRET')?.trim() ?? ''
  if (!secret) {
    console.error('[run-agents] CRON_SECRET must be set to a non-empty value')
    return jsonResponse({ error: 'Unauthorized' }, 401)
  }
  const given = req.headers.get('x-cron-secret')?.trim() ?? ''
  if (given !== secret) {
    return jsonResponse({ error: 'Unauthorized' }, 401)
  }
  return null
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

// ---------------------------------------------------------------------------
// Agent 3 batch sweep — mirrors app/api/agents/developer/route.ts cron path
// ---------------------------------------------------------------------------

async function runDeveloperSweep(supabase: SupabaseClient): Promise<{ ok: boolean; result: Record<string, unknown> }> {
  const t0 = performance.now()

  const enabledRaw = (Deno.env.get('CAPTURE_OUTPUT_AGENT_CRON_ENABLED') ?? '').trim().toLowerCase()
  const enabled = enabledRaw === '1' || enabledRaw === 'true' || enabledRaw === 'yes'
  if (!enabled) {
    return {
      ok: true,
      result: {
        message: 'Output-agent cron sweep disabled (CAPTURE_OUTPUT_AGENT_CRON_ENABLED)',
        duration_ms: Math.round(performance.now() - t0),
      },
    }
  }

  const purgeResult = await purgeExpiredPendingIdeas()
  if (purgeResult.error) {
    console.error('[run-agents] developer purge pending ideas:', purgeResult.error)
  }

  const { data: eligibleSessions, error } = await supabase
    .from('user_sessions')
    .select('user_id')
    .gt('session_count', 1)
    .gt('last_visited_at', new Date(Date.now() - SEVEN_DAYS_MS).toISOString())

  if (error) {
    return {
      ok: false,
      result: { error: error.message, duration_ms: Math.round(performance.now() - t0) },
    }
  }

  if (!eligibleSessions?.length) {
    return {
      ok: true,
      result: {
        message: 'No eligible users — exiting early',
        purged_expired_pending: purgeResult.purged,
        duration_ms: Math.round(performance.now() - t0),
      },
    }
  }

  const userIds = eligibleSessions
    .map((s) => s.user_id as string)
    .slice(0, 3)
  const results: Record<string, number> = {}
  const user_failures: string[] = []

  for (const userId of userIds) {
    try {
      const { developed } = await runDeveloper(userId)
      results[userId] = developed
    } catch (e) {
      user_failures.push(userId)
      console.error(`[run-agents] developer user ${userId}:`, e)
    }
  }

  const duration_ms = Math.round(performance.now() - t0)
  const payload: Record<string, unknown> = {
    purged_expired_pending: purgeResult.purged,
    results,
    user_failures,
    duration_ms,
  }

  return { ok: user_failures.length === 0, result: payload }
}

// ---------------------------------------------------------------------------
// HTTP handler — run-connector then developer sweep
// ---------------------------------------------------------------------------

function connectorFunctionUrl(): string {
  const base = Deno.env.get('SUPABASE_URL')?.trim().replace(/\/$/, '')
  if (!base) throw new Error('Missing SUPABASE_URL')
  return `${base}/functions/v1/run-connector`
}

serve(async (req) => {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405)
  }

  const denied = authorizeCronRequest(req)
  if (denied) return denied

  const cronSecret = Deno.env.get('CRON_SECRET')?.trim() ?? ''
  const chainStart = performance.now()
  let connector_ok = false
  let developer_ok = false
  let connector_result: Record<string, unknown> = { error: 'not_started' }
  let developer_result: Record<string, unknown> = { error: 'not_started' }

  try {
    const connectorRes = await fetch(connectorFunctionUrl(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-cron-secret': cronSecret,
      },
      body: '{}',
    })

    try {
      const connectorBody = (await connectorRes.json()) as {
        ok?: boolean
        result?: Record<string, unknown>
      }
      connector_ok = connectorRes.ok && connectorBody.ok !== false
      connector_result = connectorBody.result ?? connectorBody
    } catch {
      connector_result = { parse_error: true, status: connectorRes.status }
      connector_ok = false
    }

    const supabase = makeServiceClient()
    const developer = await runDeveloperSweep(supabase)
    developer_ok = developer.ok
    developer_result = developer.result
  } catch (e) {
    console.error('[run-agents] fatal:', e)
    const message = e instanceof Error ? e.message : String(e)
    if (!connector_ok) connector_result = { error: message }
    if (!developer_ok) developer_result = { error: message }
  }

  const duration_ms = Math.round(performance.now() - chainStart)
  const body = {
    connector_ok,
    developer_ok,
    connector_result,
    developer_result,
    duration_ms,
  }

  const status = connector_ok && developer_ok ? 200 : 503
  return jsonResponse(body, status)
})
