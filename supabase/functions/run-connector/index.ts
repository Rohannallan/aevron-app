// Agent 2 batch connector sweep for pg_cron — self-contained Edge Function.
// Secrets: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, ANTHROPIC_API_KEY, CRON_SECRET
// Optional: RESEND_API_KEY, APP_URL

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import Anthropic from 'npm:@anthropic-ai/sdk'
import {
  formatWorldClockPromptBlock,
  snapshotWorldClock,
} from '../../../lib/world-clock.ts'
import {
  isClaimRelationshipType,
  parseSemanticRelationshipType,
  type SemanticRelationshipType,
} from '../../../lib/claims/types.ts'
import { sanitizeClaimInsight, sanitizeRelationshipWhy } from '../../../lib/claims/language.ts'

const anthropic = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY') ?? '' })

function makeServiceClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL')?.trim()
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')?.trim()
  if (!url || !key) throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY')
  return createClient(url, key)
}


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

/** Connector LLM output per edge (before DB write). */
export type ConnectorAnalysis = {
  connection_score: number
  strength_score: number
  insight: string | null
  insight_score: number
  relationship_why: string | null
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

  return {
    connection_score: c,
    strength_score: c,
    insight,
    insight_score: insight ? insightScore : 0,
    relationship_why,
    contradiction,
    contradiction_reason,
    relationship_type,
    themes,
    ...(idea_intent ? { idea_intent } : {}),
    ...(posture ? { posture } : {}),
  }
}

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

function finalizeConnectorClaim(
  analysis: ConnectorAnalysis,
  sourceA: string,
  sourceB: string
): ConnectorAnalysis {
  let relationship_type = analysis.relationship_type
  const contradiction =
    analysis.contradiction === true || relationship_type === 'contradicts'
  if (contradiction) relationship_type = 'contradicts'

  let insight = analysis.insight?.trim() || null
  if (relationship_type === 'same_thought' || relationship_type === 'similar') {
    insight = null
  } else if (insight) {
    insight = sanitizeClaimInsight(insight, sourceA, sourceB)
  }
  if (insight && !isClaimRelationshipType(relationship_type)) {
    insight = null
  }

  const relationshipWhyRaw =
    relationship_type === 'same_thought' || relationship_type === 'similar'
      ? null
      : TYPED_LINKS_WITH_WHY.has(relationship_type)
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
    insight_score: insight ? analysis.insight_score : 0,
    relationship_type,
    contradiction,
    relationship_why,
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
    return {
      cognitiveMap: null,
      linguisticProfile: null,
      preferredLanguage: 'en',
      worldClockInjection: formatWorldClockPromptBlock(snapshotWorldClock()),
    }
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

function linguisticFieldAboveGate<T>(
  field: LinguisticField<T> | undefined
): field is LinguisticField<T> {
  return (
    field != null &&
    typeof field.confidence === 'number' &&
    field.confidence > FIELD_CONFIDENCE_GATE
  )
}

function countLanguageCalibrationFields(profile: LinguisticProfile): number {
  return LANGUAGE_CALIBRATION_FIELDS.filter((key) =>
    linguisticFieldAboveGate(profile[key] as LinguisticField<unknown> | undefined)
  ).length
}

function formatVocabularyRegisterClause(profile: LinguisticProfile): string {
  const field = profile.vocabulary_signature
  if (!linguisticFieldAboveGate(field)) return ''

  const terms = field.value.filter((t) => t.trim().length > 0)
  if (terms.length > 0) {
    return `Calibrate to this thinker's vocabulary register — conceptual sophistication reflected in distinctive terms such as ${terms.slice(0, 10).join(', ')}. `
  }
  return "Calibrate to this thinker's vocabulary register — match their conceptual sophistication and density. "
}

function formatReasoningDirectionClause(profile: LinguisticProfile): string {
  const field = profile.reasoning_direction
  if (!linguisticFieldAboveGate(field)) return ''

  switch (field.value) {
    case 'specific_to_general':
      return 'They reason from specifics toward generalisations — structure responses to follow this pattern. '
    case 'general_to_specific':
      return 'They reason from general principles toward specifics — structure responses to follow this pattern. '
    default:
      return 'Their reasoning direction is mixed — structure responses to follow whichever direction the live thread demands. '
  }
}

function formatEpistemicStanceClause(profile: LinguisticProfile): string {
  const field = profile.epistemic_stance
  if (!linguisticFieldAboveGate(field)) return ''

  switch (field.value) {
    case 'declarative':
      return 'Their epistemic stance is declarative — be direct in challenges. '
    case 'questioning':
      return 'Their epistemic stance is questioning — open more than you close. '
    default:
      return 'Their epistemic stance is mixed — balance direct challenge with exploratory openness. '
  }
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
  mode: 'exploration' | 'agent',
  preferredLanguage: string | null = 'en'
): string {
  const reply = buildReplyLanguageInstruction(preferredLanguage ?? 'en', mode)

  if (linguisticProfile == null || countLanguageCalibrationFields(linguisticProfile) < 2) {
    return reply
  }

  if (mode === 'agent') {
    return [
      reply,
      'OUTPUT REGISTER: Match the sophistication level of this thinker\'s vocabulary when generating output — not their specific phrasing. Write at their level, never below it, never unnecessarily above it.',
    ].join('\n\n')
  }

  const parts = [
    'LANGUAGE CALIBRATION (style/register — not natural language): Adapt how you communicate to meet this thinker effectively — not to mirror them.',
    formatVocabularyRegisterClause(linguisticProfile).trimEnd(),
    formatReasoningDirectionClause(linguisticProfile).trimEnd(),
    formatEpistemicStanceClause(linguisticProfile).trimEnd(),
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


// ========== connector ==========

interface Idea {
  id: string
  raw_content: string
  status: string
}

type IdeaRow = {
  id: string
  raw_content: string
  status: string | null
  created_at: string
  deletion_scheduled_at: string | null
  embedding: unknown
  last_agent_run: string | null
  developer_status: string | null
  validator_status: string | null
  advisor_status: string | null
  analyst_status: string | null
  executor_status: string | null
  explainer_status: string | null
}

type EdgeRow = {
  id: string
  source_idea_id: string
  target_idea_id: string
  strength_score: number | null
  archived_at: string | null
  user_archived: boolean | null
  user_pinned: boolean | null
  insight_locked?: boolean | null
  relationship_type?: string | null
}

type ConnectionPriorsLite = {
  aggressiveness: number
  dismissed_pairs: { key: string; until: string; themes?: string[] }[]
  boosted_pairs: { key: string; weight: number; themes?: string[] }[]
  theme_blocks: { theme: string; until: string; count: number }[]
  theme_boosts: { theme: string; weight: number }[]
  recalibrating_until: string | null
}

function parseConnectionPriorsLite(raw: unknown): ConnectionPriorsLite {
  const empty: ConnectionPriorsLite = {
    aggressiveness: 1,
    dismissed_pairs: [],
    boosted_pairs: [],
    theme_blocks: [],
    theme_boosts: [],
    recalibrating_until: null,
  }
  if (!raw || typeof raw !== 'object') return empty
  const obj = raw as Record<string, unknown>
  const aggressiveness =
    typeof obj.aggressiveness === 'number' && Number.isFinite(obj.aggressiveness)
      ? Math.min(1.2, Math.max(0.55, obj.aggressiveness))
      : 1
  return {
    aggressiveness,
    dismissed_pairs: Array.isArray(obj.dismissed_pairs)
      ? (obj.dismissed_pairs as ConnectionPriorsLite['dismissed_pairs'])
      : [],
    boosted_pairs: Array.isArray(obj.boosted_pairs)
      ? (obj.boosted_pairs as ConnectionPriorsLite['boosted_pairs'])
      : [],
    theme_blocks: Array.isArray(obj.theme_blocks)
      ? (obj.theme_blocks as ConnectionPriorsLite['theme_blocks'])
      : [],
    theme_boosts: Array.isArray(obj.theme_boosts)
      ? (obj.theme_boosts as ConnectionPriorsLite['theme_boosts'])
      : [],
    recalibrating_until:
      typeof obj.recalibrating_until === 'string' ? obj.recalibrating_until : null,
  }
}

function pairKey(a: string, b: string): string {
  const x = a.trim().toLowerCase()
  const y = b.trim().toLowerCase()
  return x < y ? `${x}|${y}` : `${y}|${x}`
}

function archiveThresholdForPriorsLite(base: number, priors: ConnectionPriorsLite): number {
  const delta = (1 - priors.aggressiveness) * 0.27
  return Math.min(0.55, Math.max(0.2, base + delta))
}

function applyPriorsToScoreLite(
  rawScore: number,
  priors: ConnectionPriorsLite,
  themes: string[],
  ideaAId: string,
  ideaBId: string
): number {
  let score = rawScore
  const key = pairKey(ideaAId, ideaBId)
  const boost = priors.boosted_pairs.find((p) => p.key === key)
  if (boost) {
    score = Math.min(1, score * (1 + Math.min(0.2, (boost.weight - 1) * 0.08)))
  }
  const now = Date.now()
  const shared = themes.map((t) => t.trim().toLowerCase()).filter(Boolean)
  for (const theme of shared) {
    const block = priors.theme_blocks.find(
      (tb) => tb.theme === theme && Date.parse(tb.until) > now
    )
    if (block && block.count >= 2) {
      score *= 1 - Math.min(0.25, 0.08 * block.count)
    }
    const themeBoost = priors.theme_boosts.find((tb) => tb.theme === theme)
    if (themeBoost && themeBoost.weight > 1) {
      score = Math.min(1, score * (1 + Math.min(0.12, (themeBoost.weight - 1) * 0.06)))
    }
  }
  if (score > 0.25 && score < 0.7) {
    score = score * (0.92 + priors.aggressiveness * 0.08)
  }
  return Math.min(1, Math.max(0, score))
}

function nextArchivedAtForConnector(opts: {
  willArchiveByScore: boolean
  userArchived: boolean
  userPinned: boolean
  currentArchivedAt: string | null
  asserted?: boolean
}): string | null {
  if (opts.userArchived) {
    return opts.currentArchivedAt ?? new Date().toISOString()
  }
  if (opts.userPinned || opts.asserted) return null
  if (opts.willArchiveByScore) return new Date().toISOString()
  return null
}

const DORMANCY_DAYS_MS = 30 * 24 * 60 * 60 * 1000
const DORMANCY_EDGE_SCORE_THRESHOLD = 0.3
const REACTIVATION_SIMILARITY_THRESHOLD = 0.5

function parseEmbedding(value: unknown): number[] | null {
  if (Array.isArray(value)) {
    return value.every((n) => typeof n === 'number') ? (value as number[]) : null
  }
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      return Array.isArray(parsed) ? parseEmbedding(parsed) : null
    } catch {
      return null
    }
  }
  const parts = trimmed.replace(/^\[|\]$/g, '').split(',')
  if (!parts.length || parts[0] === '') return null
  const nums = parts.map((part) => Number(part.trim()))
  return nums.every((n) => Number.isFinite(n)) ? nums : null
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0
  let dot = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    normA += a[i] * a[i]
    normB += b[i] * b[i]
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB)
  return denom === 0 ? 0 : dot / denom
}

function isOlderThanDays(iso: string | null | undefined, daysMs: number): boolean {
  if (!iso) return true
  return Date.now() - new Date(iso).getTime() >= daysMs
}

function shouldMarkDormant(idea: IdeaRow, edgesForIdea: EdgeRow[]): boolean {
  const status = idea.status ?? 'raw'
  if (status === 'dormant' || status === 'raw' || status === 'tagging') return false
  if (idea.deletion_scheduled_at) return false
  if (!isOlderThanDays(idea.created_at, DORMANCY_DAYS_MS)) return false
  // ideas.last_agent_run proxies edge recency because knowledge_graph_edges has no created_at column.
  if (!isOlderThanDays(idea.last_agent_run, DORMANCY_DAYS_MS)) return false
  if (edgesForIdea.some((edge) => (edge.strength_score ?? 0) >= DORMANCY_EDGE_SCORE_THRESHOLD)) return false
  return true
}

function edgesForIdea(ideaId: string, edges: EdgeRow[]): EdgeRow[] {
  return edges.filter((edge) => edge.source_idea_id === ideaId || edge.target_idea_id === ideaId)
}

async function processBatch<T, R>(
  items: T[],
  fn: (item: T) => Promise<R>,
  concurrency: number
): Promise<R[]> {
  const results: R[] = []
  for (let i = 0; i < items.length; i += concurrency) {
    const batch = items.slice(i, i + concurrency)
    const batchResults = await Promise.all(batch.map(fn))
    results.push(...batchResults)
    if (i + concurrency < items.length) {
      await new Promise(resolve => setTimeout(resolve, 1200))
    }
  }
  return results
}

async function analyzeConnection(
  ideaA: Idea,
  ideaB: Idea,
  cognitiveInjection: string | null,
  languageInjection: string | null,
  worldClockInjection: string | null = null
): Promise<ConnectorAnalysis | null> {
  const t0 = performance.now()

  const baseSystem = `Aevron serves thinkers who make things. The cognitive process is the engine. The thinking is the work. Output is whatever form the thinker's domain demands — a paper, a decision, a position, a proof, a strategy. Aevron does not prescribe the destination. Every agent exists to serve both — advancing the quality of thinking and moving the thinker closer to something worth producing. No agent exists to produce output for its own sake. Output that does not advance the thinker's thinking or their work is failed output, regardless of how well-written it is.

I type links that already exist or I stay silent. I do not mint a unifying thesis on every pair. Shared vocabulary is not a type. A restatement is same_thought with insight null.

ETHICAL CONSTRAINT: When I cannot defend a type, I set relationship_type to similar and insight to null. I do not score a pair up to meet a threshold.

Given two ideas: type the relation or leave it similar. Write insight ONLY if it is a new thought neither capture contains — one clause, their nouns. Otherwise null.

You MUST output ONLY a raw JSON object. No markdown fences, no backticks, no explanation, no text before or after the JSON. Your entire response must start with { and end with }. Any other output format will cause a system failure.
{
  "connection_score": <0.0–1.0>,
  "relationship_type": "<same_thought|supports|tests|contradicts|elaborates|similar>",
  "insight": "<one clause using nouns from the two captures, or null>",
  "insight_score": <0.0–1.0; 0 when insight is null>,
  "relationship_why": "<why this relationship_type applies to THIS pair, or null>",
  "contradiction": <true|false>,
  "contradiction_reason": "<2–3 sentences ONLY when contradiction is true: why it exists + how it lands against the rest of this thinker's graph; otherwise null>",
  "themes": [<1–3 broad domain labels>],
  "idea_intent": "<generative|reflective|observational>",
  "posture": "<open|closed|seeking>"
}

Classify ONLY Idea A (the first idea in the pair) for idea_intent and posture:

Intent:
- generative: the thinker is building toward something — an observation, argument, concept, or question worth exploring
- reflective: the thinker is the subject, not the author — an emotion, fear, tension, or realisation about themselves. The test: is the thinker the subject of this idea or the author of it?
- observational: the thinker noticed something in the world, not yet formed into a position or personal feeling

Posture:
- open: half-formed, uncertain, exploratory — signals include "I wonder", "I keep noticing", "I can't figure out", unresolved tensions
- closed: the thinker has arrived somewhere — signals include declarations, firm commitments, statements of current state. "I am." "I have decided." "From tomorrow I will."
- seeking: thinker is inside a dilemma with context provided, explicitly confused or asking a question about their own situation — signals include confusion markers plus context plus an embedded question about what to do

connection_score: how strong the raw connection is (0=unrelated, 1=identical). Use the full range with genuine per-pair differentiation — score each connection on its own merits. Do NOT default multiple structurally different connections to the same band (e.g. all 0.82).
relationship_type: same_thought (insight null) | supports | tests | contradicts | elaborates | similar (insight null).
insight: optional. One clause, at most 25 words, nouns from the two captures. No em-dash. No "may function as" / "what becomes thinkable" / invented frames. Restatement → null.
relationship_why: REQUIRED when relationship_type is supports, tests, contradicts, elaborates, parent-child, child-parent, sibling, or co-capture. Null for same_thought and similar. One clause, at most 30 words, using nouns or phrases from BOTH captures. Explain why this type fits — what one adds, tests, supports, or conflicts with in the other. This is NOT a new claim beyond what they say; do NOT restate one capture alone. No em-dash. Same forbidden phrases as insight. Examples: elaborates → "The walkthrough capture names built features that answer the earlier question about how the app works."; tests → "The metric would falsify the growth rate assumed in the market note."; sibling → "Both captures are sections of the same product demo — capability vs positioning."
insight_score: 0 when insight is null. Otherwise quality of that claim (0=obvious, 1=surprising).
contradiction: true only if the ideas directly conflict. A contradiction means the two ideas make mutually exclusive claims — both cannot be true simultaneously. Tension, nuance, complexity, or ideas that challenge each other are NOT contradictions. Be conservative. When in doubt, contradiction = false.
contradiction_reason: ONLY when contradiction is true. Write it with the same care and specificity as insight — never a generic label. Two to three sentences that help the thinker understand and resolve the conflict: (1) WHY it exists — name the opposing claims and why both cannot be true; (2) IMPACT against the rest of the graph — using the thinker's cognitive map and thought evolution when available, say what beliefs, patterns, projects, or directions this contradiction puts under pressure. Do not restate the insight. Do not prescribe a resolution. When contradiction is false, set contradiction_reason to null.
themes: 1–3 broad reusable domain labels that both ideas belong to. Use general categories like "Leadership", "Creativity", "Sport", "Technology", "Psychology", "Business", "Writing", "Health", "Philosophy", "Culture", "Productivity", "Society", "Science", "Politics", "Art". Prefer labels that would apply to many different ideas, not phrases specific to this pair only. Never generate a theme longer than 2 words. Never use descriptive phrases like "Surface-Level Engagement" or "Rule Complexity" — use the broader domain those concepts belong to instead.`

  const systemSegments = [
    worldClockInjection,
    baseSystem,
  ].filter((s): s is string => s != null && s.length > 0)

  if (cognitiveInjection) {
    systemSegments.push(cognitiveInjection)
  }

  if (languageInjection) {
    systemSegments.push(languageInjection)
  }

  if (cognitiveInjection) {
    systemSegments.push(CONNECTOR_COGNITIVE_INSTRUCTIONS)
  }

  systemSegments.push(AGENT_CRITICAL_CONSTRAINTS)

  const msg = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 1000,
    system: systemSegments.map((text) => ({ type: 'text' as const, text })),
    messages: [
      {
        role: 'user',
        content: `Idea A: "${ideaA.raw_content}"\n\nIdea B: "${ideaB.raw_content}"`,
      },
    ],
  })

  const anthropicMs = Math.round(performance.now() - t0)
  console.log('[connector] anthropic_ms=%d model=%s', anthropicMs, 'claude-sonnet-4-6')

  const text = msg.content.find((b) => b.type === 'text')?.text ?? '{}'
  const clean = text.replace(/```json\n?|\n?```/g, '').trim()
  let parsed: unknown
  try {
    parsed = JSON.parse(clean)
  } catch {
    console.error('[connector] failed to parse JSON response. Raw output:\n', text)
    return null
  }

  const analysis = parseConnectorAnalysis(parsed)
  if (!analysis) {
    console.error('[connector] LLM JSON failed validation (shape/ranges). Raw:\n', clean)
    return null
  }
  return finalizeConnectorClaim(analysis, ideaA.raw_content, ideaB.raw_content)
}

function pickClassification(
  analysis: ConnectorAnalysis | null
): { ideaIntent: IdeaIntent; posture: IdeaPosture } | null {
  if (!analysis?.idea_intent || !analysis.posture) return null
  return { ideaIntent: analysis.idea_intent, posture: analysis.posture }
}

export async function runConnector(
  userId: string,
  ideaId?: string
): Promise<{
  processed: number
  skipped_llm_parse: number
  avg_strength: number
  strongInsights: { ideaId: string; insight: string; insight_score: number }[]
  captureMeta?: ConnectorCaptureMeta
}> {
  const supabase = makeServiceClient()

  const { data: profileRow } = await supabase
    .from('user_profiles')
    .select('connection_priors')
    .eq('user_id', userId)
    .maybeSingle()
  const connectionPriors = parseConnectionPriorsLite(profileRow?.connection_priors)
  const archiveThreshold = archiveThresholdForPriorsLite(
    CONNECTOR_ARCHIVE_THRESHOLD,
    connectionPriors
  )
  if (connectionPriors.recalibrating_until) {
    console.info(
      `[connector] user=${userId} recalibrating aggressiveness=${connectionPriors.aggressiveness.toFixed(2)} threshold=${archiveThreshold.toFixed(3)}`
    )
  }

  const { cognitiveMap, linguisticProfile, preferredLanguage, worldClockInjection } = await fetchThinkerContext(supabase, userId)
  const cognitiveInjection = cognitiveMap ? buildCognitiveMapInjection(cognitiveMap) : null
  const languageInjection = buildLanguageInjection(linguisticProfile, 'agent', preferredLanguage)

  const { data: ideas, error: ideasError } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('id, raw_content, status, created_at, deletion_scheduled_at, embedding, last_agent_run, developer_status, validator_status, advisor_status, analyst_status, executor_status, explainer_status')
      .eq('user_id', userId)
  )

  if (ideasError) throw ideasError
  if (!ideas?.length) {
    return { processed: 0, skipped_llm_parse: 0, avg_strength: 0, strongInsights: [] }
  }

  const ideaRows = ideas as IdeaRow[]
  const ideaMap = new Map(
    ideaRows.map((i) => [
      i.id,
      {
        id: i.id,
        raw_content: i.raw_content,
        status: i.status ?? 'raw',
        developer_status: i.developer_status,
        validator_status: i.validator_status,
        advisor_status: i.advisor_status,
        analyst_status: i.analyst_status,
        executor_status: i.executor_status,
        explainer_status: i.explainer_status,
      },
    ])
  )
  const ideaIds = [...ideaMap.keys()]
  const sweepMode = ideaId === undefined
  const dormantIdeaIds = new Set<string>()

  const [{ data: edgesAsSource, error: srcErr }, { data: edgesAsTarget, error: tgtErr }] =
    await Promise.all([
      supabase
        .from('knowledge_graph_edges')
        .select('id, source_idea_id, target_idea_id, strength_score, archived_at, user_archived, user_pinned, insight_locked, relationship_type')
        .eq('user_id', userId)
        .in('source_idea_id', ideaIds),
      supabase
        .from('knowledge_graph_edges')
        .select('id, source_idea_id, target_idea_id, strength_score, archived_at, user_archived, user_pinned, insight_locked, relationship_type')
        .eq('user_id', userId)
        .in('target_idea_id', ideaIds),
    ])

  if (srcErr) throw srcErr
  if (tgtErr) throw tgtErr

  const edgeById = new Map<string, EdgeRow>()
  for (const e of [...(edgesAsSource ?? []), ...(edgesAsTarget ?? [])]) {
    edgeById.set(e.id, e as EdgeRow)
  }
  const edges = [...edgeById.values()]

  const ideaThemes = new Map<string, Set<string>>()
  const ideaContradictions = new Map<string, boolean>()
  const ideaContradictionReasons = new Map<string, string>()
  const contradictionPairs: Array<{
    sourceIdeaId: string
    targetIdeaId: string
    reason: string | null
  }> = []
  ideaRows.forEach((i) => {
    ideaThemes.set(i.id, new Set())
    ideaContradictions.set(i.id, false)
    if (i.status === 'dormant') dormantIdeaIds.add(i.id)
  })

  const filteredEdges = ideaId
    ? edges.filter((e) => e.source_idea_id === ideaId || e.target_idea_id === ideaId)
    : edges.filter(
        (e) =>
          !dormantIdeaIds.has(e.source_idea_id) && !dormantIdeaIds.has(e.target_idea_id)
      )

  let processed = 0
  let skippedLlmParse = 0
  let totalStrength = 0
  const strongInsights: { ideaId: string; insight: string; insight_score: number }[] = []
  let capturedClassification: { ideaIntent: IdeaIntent; posture: IdeaPosture } | null = null

  const processEdge = async (edge: (typeof filteredEdges)[number]) => {
    const sourceIdea = ideaMap.get(edge.source_idea_id)
    const targetIdea = ideaMap.get(edge.target_idea_id)
    if (!sourceIdea || !targetIdea) {
      return { edge, sourceIdea, targetIdea, analysis: null, error: null as unknown }
    }
    const ideaA =
      ideaId !== undefined && edge.source_idea_id === ideaId
        ? sourceIdea
        : ideaId !== undefined && edge.target_idea_id === ideaId
          ? targetIdea
          : sourceIdea
    const ideaB = ideaA.id === sourceIdea.id ? targetIdea : sourceIdea
    try {
      const analysis = await analyzeConnection(
        ideaA,
        ideaB,
        cognitiveInjection,
        languageInjection,
        worldClockInjection
      )
      return { edge, sourceIdea, targetIdea, analysis, error: null as unknown }
    } catch (error) {
      return { edge, sourceIdea, targetIdea, analysis: null, error }
    }
  }

  if (filteredEdges.length > 0) {
    const edgeAnalyses = await processBatch(filteredEdges, processEdge, 5)

    for (const { edge, sourceIdea, targetIdea, analysis, error } of edgeAnalyses) {
      if (!sourceIdea || !targetIdea) continue
      if (error) {
        console.error(`[connector] edge ${edge.id}:`, error)
        continue
      }
      if (!analysis) {
        skippedLlmParse++
        continue
      }

      if (ideaId !== undefined && !capturedClassification) {
        const picked = pickClassification(analysis)
        if (picked) capturedClassification = picked
      }

      // Only flag contradiction if edge is strong enough to matter
      const contradictionFinal =
        analysis.contradiction && analysis.strength_score >= 0.6

      const score = applyPriorsToScoreLite(
        analysis.connection_score,
        connectionPriors,
        analysis.themes ?? [],
        edge.source_idea_id,
        edge.target_idea_id
      )
      const willArchiveByScore =
        sweepMode &&
        score < archiveThreshold &&
        !analysis.contradiction
      const archivedAt = nextArchivedAtForConnector({
        willArchiveByScore: Boolean(willArchiveByScore),
        userArchived: Boolean(edge.user_archived),
        userPinned: Boolean(edge.user_pinned),
        asserted: edge.relationship_type === 'entity_linked',
        currentArchivedAt: edge.archived_at,
      })

      const contradictionReason = contradictionFinal
        ? analysis.contradiction_reason
        : null
      const updatePayload = edge.insight_locked
        ? {
            strength_score: score,
            contradiction: contradictionFinal,
            contradiction_reason: contradictionReason,
            archived_at: archivedAt,
            relationship_type: analysis.relationship_type,
          }
        : {
            strength_score: score,
            contradiction: contradictionFinal,
            contradiction_reason: contradictionReason,
            insight: analysis.insight,
            insight_score: analysis.insight_score,
            relationship_why: analysis.relationship_why,
            archived_at: archivedAt,
            relationship_type: analysis.relationship_type,
          }

      await supabase
        .from('knowledge_graph_edges')
        .update(updatePayload)
        .eq('id', edge.id)

      if (archivedAt && !edge.user_archived) {
        console.log('[agent1-survival] edge archived:', edge.id, 'strength:', score)
      }

      edge.strength_score = score
      edge.archived_at = archivedAt

      if (analysis.insight && analysis.insight_score >= 0.55) {
        strongInsights.push({
          ideaId: edge.source_idea_id,
          insight: analysis.insight,
          insight_score: analysis.insight_score,
        })
      }

      analysis.themes.forEach((t) => {
        ideaThemes.get(edge.source_idea_id)?.add(t)
        ideaThemes.get(edge.target_idea_id)?.add(t)
      })

      if (contradictionFinal) {
        ideaContradictions.set(edge.source_idea_id, true)
        ideaContradictions.set(edge.target_idea_id, true)
        const reason = analysis.contradiction_reason?.trim()
        contradictionPairs.push({
          sourceIdeaId: edge.source_idea_id,
          targetIdeaId: edge.target_idea_id,
          reason: reason || null,
        })
        if (reason) {
          if (!ideaContradictionReasons.has(edge.source_idea_id)) {
            ideaContradictionReasons.set(edge.source_idea_id, reason)
          }
          if (!ideaContradictionReasons.has(edge.target_idea_id)) {
            ideaContradictionReasons.set(edge.target_idea_id, reason)
          }
        }
      }

      totalStrength += score
      processed++
    }
  }

  if (sweepMode) {
    for (const row of ideaRows) {
      if (dormantIdeaIds.has(row.id)) continue
      const relatedEdges = edgesForIdea(row.id, edges)
      if (!shouldMarkDormant(row, relatedEdges)) continue

      await supabase.from('ideas').update({ status: 'dormant' }).eq('id', row.id)
      dormantIdeaIds.add(row.id)
    }
  }

  const reactivationCandidates = ideaId
    ? ideaRows.filter((row) => row.id === ideaId && row.status === 'tagged')
    : ideaRows.filter((row) => row.status === 'tagged')

  if (reactivationCandidates.length > 0) {
    const { data: dormantIdeas, error: dormantErr } = await excludePendingDeleteIdeas(
      supabase
        .from('ideas')
        .select('id, embedding')
        .eq('user_id', userId)
        .eq('status', 'dormant')
    )

    if (dormantErr) throw dormantErr

    for (const candidate of reactivationCandidates) {
      const candidateEmbedding = parseEmbedding(candidate.embedding)
      if (!candidateEmbedding) continue

      for (const dormantIdea of dormantIdeas ?? []) {
        const dormantEmbedding = parseEmbedding(dormantIdea.embedding)
        if (!dormantEmbedding) continue

        const similarity = cosineSimilarity(candidateEmbedding, dormantEmbedding)
        if (similarity < REACTIVATION_SIMILARITY_THRESHOLD) continue

        const { error: edgeError } = await supabase.from('knowledge_graph_edges').upsert(
          {
            source_idea_id: candidate.id,
            target_idea_id: dormantIdea.id,
            user_id: userId,
            relationship_type: 'similar',
            strength_score: Math.min(1, Math.max(0, similarity)),
          },
          { onConflict: 'source_idea_id,target_idea_id' }
        )
        if (edgeError) {
          console.error(`[connector] reactivation edge ${candidate.id}↔${dormantIdea.id}:`, edgeError)
          continue
        }

        await supabase.from('ideas').update({ status: 'tagged' }).eq('id', dormantIdea.id)
        dormantIdeaIds.delete(dormantIdea.id)

        await supabase.from('notifications').insert({
          user_id: userId,
          idea_id: dormantIdea.id,
          type: 'new_development',
          message: 'A thought you set aside is back on the map.',
          payload: { kind: 'reactivation' },
        })
      }
    }
  }

  const agentRunAt = new Date().toISOString()

  for (const [touchedIdeaId, themes] of ideaThemes) {
    if (dormantIdeaIds.has(touchedIdeaId)) continue
    if (themes.size === 0 && touchedIdeaId !== ideaId) continue
    const row = ideaMap.get(touchedIdeaId)
    const terminal =
      row?.status === 'published' ||
      row?.developer_status === 'completed' ||
      row?.validator_status === 'completed' ||
      row?.advisor_status === 'completed' ||
      row?.analyst_status === 'completed' ||
      row?.executor_status === 'completed' ||
      row?.explainer_status === 'completed'

    const themeCounts = new Map<string, number>()
    for (const t of themes) {
      themeCounts.set(t, (themeCounts.get(t) ?? 0) + 1)
    }
    const topThemes = [...themeCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([t]) => t)

    await supabase
      .from('ideas')
      .update({
        themes: topThemes,
        contradiction_flag: ideaContradictions.get(touchedIdeaId) ?? false,
        ...(terminal ? {} : { status: 'connected' as const }),
        last_agent_run: agentRunAt,
        agent_version: AGENT_VERSION_CONNECTOR,
      })
      .eq('id', touchedIdeaId)
  }

  // Write contradiction notifications (in-thread vs cross-thread scoped)
  const contradictionIdeaIds = [
    ...new Set(
      contradictionPairs.flatMap((p) => [p.sourceIdeaId, p.targetIdeaId])
    ),
  ]
  const threadByIdea = new Map<string, string>()
  if (contradictionIdeaIds.length) {
    const { data: memberships } = await supabase
      .from('thread_memberships')
      .select('idea_id, thread_id')
      .eq('user_id', userId)
      .in('idea_id', contradictionIdeaIds)
    for (const row of memberships ?? []) {
      if (typeof row.idea_id === 'string' && typeof row.thread_id === 'string') {
        threadByIdea.set(row.idea_id, row.thread_id)
      }
    }
  }
  const contradictionByIdea = new Map<
    string,
    { type: 'contradiction' | 'cross_thread'; pair: (typeof contradictionPairs)[number] }
  >()
  for (const pair of contradictionPairs) {
    const sourceThreadId = threadByIdea.get(pair.sourceIdeaId) ?? null
    const targetThreadId = threadByIdea.get(pair.targetIdeaId) ?? null
    const type =
      sourceThreadId && targetThreadId && sourceThreadId === targetThreadId
        ? 'contradiction'
        : 'cross_thread'
    for (const ideaId of [pair.sourceIdeaId, pair.targetIdeaId]) {
      if (dormantIdeaIds.has(ideaId)) continue
      const existing = contradictionByIdea.get(ideaId)
      if (!existing || (type === 'contradiction' && existing.type !== 'contradiction')) {
        contradictionByIdea.set(ideaId, { type, pair })
      }
    }
  }
  for (const [id, decision] of contradictionByIdea) {
    const sourceThreadId = threadByIdea.get(decision.pair.sourceIdeaId) ?? null
    const targetThreadId = threadByIdea.get(decision.pair.targetIdeaId) ?? null
    const partnerId =
      id === decision.pair.sourceIdeaId
        ? decision.pair.targetIdeaId
        : decision.pair.sourceIdeaId
    await supabase.from('notifications').insert({
      user_id: userId,
      idea_id: id,
      thread_id: threadByIdea.get(id) ?? null,
      type: decision.type,
      message:
        decision.pair.reason ||
        (decision.type === 'cross_thread'
          ? 'Two of your ideas across threads appear to contradict each other'
          : 'Two of your ideas appear to contradict each other'),
      payload: {
        kind: 'contradiction',
        partner_idea_id: partnerId,
        source_idea_id: decision.pair.sourceIdeaId,
        target_idea_id: decision.pair.targetIdeaId,
        source_thread_id: sourceThreadId,
        target_thread_id: targetThreadId,
      },
    })
  }

  const avgStrength = processed > 0 ? Math.round((totalStrength / processed) * 1000) / 1000 : 0

  let captureMeta: ConnectorCaptureMeta | undefined
  if (ideaId !== undefined) {
    const focalIdea = ideaMap.get(ideaId)
    if (focalIdea) {
      if (!capturedClassification) {
        try {
          const soloAnalysis = await analyzeConnection(
            focalIdea,
            { id: focalIdea.id, raw_content: focalIdea.raw_content, status: focalIdea.status },
            cognitiveInjection,
            languageInjection,
            worldClockInjection
          )
          capturedClassification = pickClassification(soloAnalysis)
        } catch (e) {
          console.error('[connector] classification-only call failed:', e)
        }
      }

      if (capturedClassification) {
        await supabase
          .from('ideas')
          .update({
            idea_intent: capturedClassification.ideaIntent,
            posture: capturedClassification.posture,
          })
          .eq('id', ideaId)
      }

      const { count: ideaCount } = await excludePendingDeleteIdeas(
        supabase
          .from('ideas')
          .select('*', { count: 'exact', head: true })
          .eq('user_id', userId)
      )

      const focalEdges = edgesForIdea(ideaId, edges).filter(
        (e) => (e.strength_score ?? 0) >= archiveThreshold
      )
      const activeEdgeCount = focalEdges.length
      const strengthScore =
        focalEdges.length > 0
          ? focalEdges.reduce((sum, e) => sum + (e.strength_score ?? 0), 0) / focalEdges.length
          : 0

      const themeSet = ideaThemes.get(ideaId) ?? new Set<string>()
      const themes = [...themeSet].slice(0, 5)

      if (capturedClassification) {
        captureMeta = {
          ideaIntent: capturedClassification.ideaIntent,
          posture: capturedClassification.posture,
          ideaCount: ideaCount ?? 0,
          strengthScore,
          activeEdgeCount,
          themes,
          contradictionFlag: ideaContradictions.get(ideaId) ?? false,
        }
      }
    }
  }

  return {
    processed,
    skipped_llm_parse: skippedLlmParse,
    avg_strength: avgStrength,
    strongInsights,
    ...(captureMeta ? { captureMeta } : {}),
  }
}


// ========== trigger ==========

const APP_URL = Deno.env.get('APP_URL') ?? Deno.env.get('NEXT_PUBLIC_APP_URL') ?? 'https://www.aevron.co'
const FROM_EMAIL = 'explorer@aevron.co'

type TriggerType =
  | 'unresolved_contradiction'
  | 'dense_cluster_no_synthesis'
  | 'returning_idea'
  | 'dormant_thinker'
  | 'new_connection_post_session'

type Trigger = {
  type: TriggerType
  context: Record<string, unknown>
  message: string
  emailSubject: string
  emailBody: string
}

async function runExplorerTriggerDetection(
  userId: string,
  supabase: SupabaseClient
): Promise<void> {
  try {
    // Get user email
    const { data: userData } = await supabase.auth.admin.getUserById(userId)
    const userEmail = userData?.user?.email
    if (!userEmail) return

    // Check if user already has a pending notification from last 3 days
    const { data: recentNotifs } = await supabase
      .from('explorer_notifications')
      .select('id')
      .eq('user_id', userId)
      .eq('dismissed', false)
      .gt('created_at', new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString())
      .limit(1)

    if (recentNotifs && recentNotifs.length > 0) return

    const triggers: Trigger[] = []

    // Trigger 1 — Unresolved contradiction
    const { data: contradictions } = await supabase
      .from('knowledge_graph_edges')
      .select('source_idea_id, target_idea_id, insight, contradiction_reason')
      .eq('user_id', userId)
      .eq('contradiction', true)
      .is('archived_at', null)
      .limit(1)

    if (contradictions && contradictions.length > 0) {
      const { data: sessionForContradiction } = await supabase
        .from('exploration_sessions')
        .select('id')
        .eq('user_id', userId)
        .or(`idea_id.eq.${contradictions[0].source_idea_id},idea_id.eq.${contradictions[0].target_idea_id}`)
        .limit(1)

      if (!sessionForContradiction || sessionForContradiction.length === 0) {
        const { data: ideaA } = await supabase
          .from('ideas')
          .select('raw_content')
          .eq('id', contradictions[0].source_idea_id)
          .single()

        const { data: ideaB } = await supabase
          .from('ideas')
          .select('raw_content')
          .eq('id', contradictions[0].target_idea_id)
          .single()

        if (ideaA && ideaB) {
          const reason =
            (contradictions[0] as { contradiction_reason?: string | null }).contradiction_reason?.trim() ||
            null
          triggers.push({
            type: 'unresolved_contradiction',
            context: {
              idea_a_id: contradictions[0].source_idea_id,
              idea_b_id: contradictions[0].target_idea_id,
              idea_a: ideaA.raw_content,
              idea_b: ideaB.raw_content,
              contradiction_reason: reason,
            },
            message:
              reason ??
              `Two of your captures contradict each other — a tension to resolve or keep.`,
            emailSubject: `A tension in your thinking`,
            emailBody: reason
              ? `${reason}\n\n"${ideaA.raw_content.slice(0, 120)}"\n\nvs.\n\n"${ideaB.raw_content.slice(0, 120)}"\n\nThis tension might be more generative than it looks.`
              : `Two of your captures contradict each other:\n\n"${ideaA.raw_content.slice(0, 120)}"\n\nvs.\n\n"${ideaB.raw_content.slice(0, 120)}"\n\nThis tension might be more generative than it looks.`,
          })
        }
      }
    }

    // Trigger 2 — Returning idea (developed 3+ versions)
    if (triggers.length === 0) {
      const { data: multiVersionIdeas } = await supabase
        .from('developments')
        .select('idea_id, version_number')
        .eq('user_id', userId)
        .gte('version_number', 3)
        .eq('is_latest', true)
        .limit(1)

      if (multiVersionIdeas && multiVersionIdeas.length > 0) {
        const { data: idea } = await supabase
          .from('ideas')
          .select('raw_content')
          .eq('id', multiVersionIdeas[0].idea_id)
          .single()

        if (idea) {
          triggers.push({
            type: 'returning_idea',
            context: {
              idea_id: multiVersionIdeas[0].idea_id,
              version_count: multiVersionIdeas[0].version_number,
            },
            message: `Aevron has developed this idea ${multiVersionIdeas[0].version_number} times — it might be ready for deep exploration`,
            emailSubject: `One of your ideas keeps coming back`,
            emailBody: `Aevron has now developed "${idea.raw_content.slice(0, 100)}" ${multiVersionIdeas[0].version_number} times. An idea that keeps evolving is usually one worth exploring in depth. Aevron is ready when you are.`,
          })
        }
      }
    }

    // Trigger 3 — Dormant thinker (no capture in 3 days)
    if (triggers.length === 0) {
      const { data: recentIdeas } = await supabase
        .from('ideas')
        .select('id')
        .eq('user_id', userId)
        .gt('created_at', new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString())
        .limit(1)

      if (!recentIdeas || recentIdeas.length === 0) {
        const { data: unresolvedEdges } = await supabase
          .from('knowledge_graph_edges')
          .select('id')
          .eq('user_id', userId)
          .is('archived_at', null)
          .limit(1)

        if (unresolvedEdges && unresolvedEdges.length > 0) {
          triggers.push({
            type: 'dormant_thinker',
            context: {},
            message: `There's a thought that follows from your captures. Keep it or kill it.`,
            emailSubject: `A thought to keep or kill`,
            emailBody: `You haven't captured anything in a few days. Open Aevron — if something follows from what you already wrote, keep it or kill it.`,
          })
        }
      }
    }

    if (triggers.length === 0) return

    const trigger = triggers[0]

    // Write notification to DB
    const { data: notification } = await supabase
      .from('explorer_notifications')
      .insert({
        user_id: userId,
        trigger_type: trigger.type,
        trigger_context: trigger.context,
        dismissed: false,
        email_sent: false,
      })
      .select('id')
      .single()

    if (!notification) return

    // Send email via Resend
    const explorerUrl = `${APP_URL}/exploration`
    const resendKey = Deno.env.get('RESEND_API_KEY')?.trim()
    if (!resendKey) {
      console.error('[trigger-detection] RESEND_API_KEY not set, skipping email')
      return
    }
    const emailRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resendKey}`,
      },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to: userEmail,
        subject: trigger.emailSubject,
        html: `
        <div style="font-family: Inter, sans-serif; max-width: 560px; margin: 0 auto; padding: 40px 24px; background: #08080f; color: #e2e8f0;">
          <p style="font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: #8b5cf6; margin: 0 0 24px;">AEVRON</p>
          <h1 style="font-size: 24px; font-weight: 300; color: #f0f0f8; line-height: 1.35; margin: 0 0 20px; letter-spacing: -0.02em;">${trigger.emailSubject}</h1>
          <p style="font-size: 15px; color: #94a3b8; line-height: 1.7; margin: 0 0 32px; white-space: pre-line;">${trigger.emailBody}</p>
          <a href="${explorerUrl}" style="display: inline-block; padding: 12px 24px; background: rgba(139,92,246,0.15); border: 1px solid rgba(139,92,246,0.35); border-radius: 10px; color: #a78bfa; text-decoration: none; font-size: 14px; font-weight: 500;">
            Open Explorer →
          </a>
          <p style="font-size: 12px; color: #334155; margin: 32px 0 0; line-height: 1.6;">
            Aevron kept working while you were away.<br>
            <a href="${APP_URL}" style="color: #475569; text-decoration: none;">www.aevron.co</a>
          </p>
        </div>
      `,
      }),
    })

    if (!emailRes.ok) {
      console.error('[trigger-detection] email send failed:', await emailRes.text())
      return
    }

    // Mark email as sent
    await supabase
      .from('explorer_notifications')
      .update({ email_sent: true, email_sent_at: new Date().toISOString() })
      .eq('id', notification.id)

    console.log(`[trigger-detection] fired ${trigger.type} for user ${userId}`)
  } catch (error) {
    console.error('[trigger-detection] failed for user:', userId, error)
  }
}

// ========== sweeps ==========
function authorizeCronRequest(req: Request): Response | null {
  const secret = Deno.env.get('CRON_SECRET')?.trim() ?? ''
  if (!secret) {
    console.error('[run-connector] CRON_SECRET must be set to a non-empty value')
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

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000

// ---------------------------------------------------------------------------
// Agent 2 batch sweep — mirrors app/api/agents/connector/route.ts (no idea_id)
// ---------------------------------------------------------------------------

async function runConnectorSweep(supabase: SupabaseClient): Promise<{ ok: boolean; result: Record<string, unknown> }> {
  const t0 = performance.now()

  const purgeResult = await purgeExpiredPendingIdeas()
  if (purgeResult.error) {
    console.error('[run-connector] connector purge pending ideas:', purgeResult.error)
  }

  const { data: eligibleSessions, error } = await supabase
    .from('user_sessions')
    .select('user_id')
    .eq('needs_agent_sweep', true)
    .lt('sweep_eligible_after', new Date().toISOString())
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

  const eligibleUserIds: string[] = []
  for (const session of eligibleSessions) {
    const { count: ideaCount } = await supabase
      .from('ideas')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', session.user_id)

    const { count: edgeCount } = await supabase
      .from('knowledge_graph_edges')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', session.user_id)
      .is('archived_at', null)

    if ((ideaCount ?? 0) >= 10 && (edgeCount ?? 0) >= 15) {
      eligibleUserIds.push(session.user_id)
    }
  }

  if (eligibleUserIds.length === 0) {
    return {
      ok: true,
      result: {
        message: 'No users meet density threshold — exiting early',
        purged_expired_pending: purgeResult.purged,
        duration_ms: Math.round(performance.now() - t0),
      },
    }
  }

  const results: Record<string, number> = {}
  const skipped_llm_parse: Record<string, number> = {}
  const user_failures: string[] = []

  await Promise.all(
    eligibleUserIds.map(async (userId) => {
      try {
        const { processed, skipped_llm_parse: skipped } = await runConnector(userId)
        results[userId] = processed
        skipped_llm_parse[userId] = skipped
      } catch (e) {
        user_failures.push(userId)
        console.error(`[run-connector] connector user ${userId}:`, e)
      }
    })
  )

  const duration_ms = Math.round(performance.now() - t0)
  const payload: Record<string, unknown> = {
    purged_expired_pending: purgeResult.purged,
    results,
    skipped_llm_parse,
    user_failures,
    duration_ms,
  }

  const successfulUsers = eligibleUserIds.filter((id) => !user_failures.includes(id))
  if (successfulUsers.length > 0) {
    const { error: clearErr } = await supabase
      .from('user_sessions')
      .update({ needs_agent_sweep: false })
      .in('user_id', successfulUsers)
    if (clearErr) {
      console.error('[run-connector] clear needs_agent_sweep:', clearErr.message)
    }

    void Promise.all(
      successfulUsers.map((userId) =>
        runExplorerTriggerDetection(userId, supabase).catch((e) =>
          console.error('[run-connector] trigger detection failed for user:', userId, e)
        )
      )
    )
  }

  return { ok: user_failures.length === 0, result: payload }
}

// ---------------------------------------------------------------------------
// HTTP handler
// ---------------------------------------------------------------------------

serve(async (req) => {
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405)
  }

  const denied = authorizeCronRequest(req)
  if (denied) return denied

  const t0 = performance.now()
  try {
    const supabase = makeServiceClient()
    const sweep = await runConnectorSweep(supabase)
    const body = {
      ok: sweep.ok,
      result: sweep.result,
      duration_ms: Math.round(performance.now() - t0),
    }
    return jsonResponse(body, sweep.ok ? 200 : 503)
  } catch (e) {
    console.error('[run-connector] fatal:', e)
    const message = e instanceof Error ? e.message : String(e)
    return jsonResponse(
      { ok: false, result: { error: message }, duration_ms: Math.round(performance.now() - t0) },
      503
    )
  }
})
