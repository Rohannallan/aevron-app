import type { SupabaseClient } from '@supabase/supabase-js'
import {
  buildThinkerProfileContext,
  type ThinkerProfileContext,
} from '@/lib/types/thinker-profile'
import {
  buildReplyLanguageInstruction,
  normalizePreferredLanguage,
  type PreferredLanguage,
} from '@/lib/language/reply-language'
import { fetchThreadContinuityInjection } from '@/lib/threads/agent-context'
import {
  formatWorldClockPromptBlock,
  loadWorldClockForUser,
} from '@/lib/world-clock'

export const COGNITIVE_MAP_FULL_GATE = 0.5
/** Mid-confidence maps get sparse (frontier + summary only), not full hard constraints. */
export const COGNITIVE_MAP_SPARSE_GATE = 0.35
export const FIELD_CONFIDENCE_GATE = 0.5
/** Aligns with linguistic thin-data cap — explore/agent_calibrated only; light agent stays firm. */
const LINGUISTIC_PROVISIONAL_GATE = 0.4

export type DriftFlag = {
  similarity: number
  in_flux: boolean
  previous_snapshot_id?: string
}

export type CognitiveMap = {
  thinking_style?: { value: string; confidence: number }
  reasoning_direction?: { value: string; confidence: number }
  epistemic_stance?: { value: string; confidence: number }
  /** 2–3 sentences on how this mind works — from thinker-model Pass 1. */
  thinking_summary?: string
  active_frontier?: { themes: string[]; recency_weighted?: boolean; updated_at?: string }
  import_signals?: { patterns: string[]; confidence: number; imported_at: string }
  settled_territory?: { themes: string[]; updated_at?: string }
  core_resistances?: { patterns: string[]; confidence: number }
  generative_triggers?: { patterns: string[]; confidence: number }
  dead_zones?: { patterns: string[]; confidence: number }
  model_confidence?: number
  last_synthesised?: string
  drift_flags?: Record<string, DriftFlag>
  drift_detected_at?: string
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
  /** Sentence rhythm, density, openings — for content mirror. */
  prose_habits?: LinguisticField<string>
  /** What published-them looks like vs raw captures — for mirror + elevate. */
  elevation_notes?: LinguisticField<string>
  extracted_at?: string
  idea_count?: number
  writing_sample_count?: number
  ideas_in_prompt?: number
  thin_data?: boolean
}

export type PositionShift = {
  session_id: string
  idea_id: string
  shift_description: string
  trigger: 'aevron_challenge' | 'thinker_initiated' | 'writer_initiated' | 'new_connection'
  confidence: number
}

export type ThoughtEvolution = {
  position_shifts: PositionShift[]
  accepted_challenges: Array<{
    session_id: string
    challenge_type: string
    outcome_description: string
  }>
  rejected_directions: Array<{
    session_id: string
    direction_type: string
    resistance_reason_inferred: string
  }>
  aevron_influence_ratio: number
  last_synthesised: string
}

export type ThinkerContext = {
  cognitiveMap: CognitiveMap | null
  linguisticProfile: LinguisticProfile | null
  thoughtEvolution: ThoughtEvolution | null
  thinkerProfile: ThinkerProfileContext
  preferredLanguage: PreferredLanguage
  /** V1 activity brief + instructions; empty/null if no threads or load failed. */
  threadContinuityInjection: string | null
  /** Authoritative world clock for this request. Always set. */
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
Only apply cognitive profile fields where confidence exceeds 0.5. Low confidence fields must not constrain generation.
You are graph-grounded when the graph is relevant. If retrieved ideas connect meaningfully to the current turn, reference them explicitly by their content — not by number. If retrieved ideas are not genuinely relevant to this turn, do not force a connection. A fabricated graph reference is worse than no reference. The standard: would a reader who knew this thinker's graph say "yes, that connection was real"? If not, leave it out.`

export async function fetchThinkerContext(
  supabase: SupabaseClient,
  userId: string
): Promise<ThinkerContext> {
  const { data, error } = await supabase
    .from('user_profiles')
    .select(`
      cognitive_map,
      linguistic_profile,
      thought_evolution,
      style_fingerprint,
      preferred_language,
      persona,
      primary_domain,
      domain_frame,
      audience_level,
      output_type,
      thinking_phase,
      depth_preference,
      evidence_preference,
      founder_stage,
      founder_primary_goal,
      founder_constraint,
      research_depth,
      evidence_type,
      piece_length,
      audience
    `)
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    console.error('[thinker-context] fetch failed user=%s: %s', userId, error.message)
    const clock = await loadWorldClockForUser(supabase, userId)
    const threadContinuityInjection = await fetchThreadContinuityInjection(
      supabase,
      userId,
      clock
    ).catch(() => null)
    return {
      cognitiveMap: null,
      linguisticProfile: null,
      thoughtEvolution: null,
      thinkerProfile: buildThinkerProfileContext(null),
      preferredLanguage: 'en',
      threadContinuityInjection,
      worldClockInjection: formatWorldClockPromptBlock(clock),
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

  const thoughtEvolution =
    data?.thought_evolution != null && typeof data.thought_evolution === 'object'
      ? (data.thought_evolution as ThoughtEvolution)
      : null

  const clock = await loadWorldClockForUser(supabase, userId)
  const threadContinuityInjection = await fetchThreadContinuityInjection(
    supabase,
    userId,
    clock
  ).catch(() => null)

  return {
    cognitiveMap,
    linguisticProfile,
    thoughtEvolution,
    thinkerProfile: buildThinkerProfileContext(data),
    preferredLanguage: normalizePreferredLanguage(data?.preferred_language),
    threadContinuityInjection,
    worldClockInjection: formatWorldClockPromptBlock(clock),
  }
}

/** @deprecated Prefer fetchThinkerContext */
export async function fetchCognitiveMap(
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

export type LanguageInjectionMode = 'exploration' | 'agent' | 'agent_calibrated'

/**
 * Reply-language instruction plus optional style/register calibration.
 * Always returns at least REPLY LANGUAGE so non-English thinkers are not forced into English.
 *
 * - exploration: elevate; allows provisional linguistic band ≥0.4
 * - agent: light OUTPUT REGISTER only (firm >0.5) — Connector, Signal, etc.
 * - agent_calibrated: field-level; allows provisional ≥0.4 — Developer, Synthesiser, Advisor
 */
export function buildLanguageInjection(
  linguisticProfile: LinguisticProfile | null,
  mode: LanguageInjectionMode,
  preferredLanguage: PreferredLanguage | null = 'en'
): string {
  const replyMode = mode === 'exploration' ? 'exploration' : 'agent'
  const reply = buildReplyLanguageInstruction(
    normalizePreferredLanguage(preferredLanguage),
    replyMode
  )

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
      "OUTPUT REGISTER: Match the sophistication level of this thinker's vocabulary when generating output — not their specific phrasing. Write at their level, never below it, never unnecessarily above it.",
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

  const styleParts = [
    'LANGUAGE CALIBRATION (style/register — not natural language): Adapt how you communicate to meet this thinker effectively — not to mirror them.',
    fieldBody,
    'Never simplify your depth to match their surface. Never adopt their specific phrasing or sentence patterns. Your role is elevation not reflection — you communicate from a position of greater breadth and that must always be felt in how you write.',
  ].filter((part) => part.length > 0)

  return [reply, styleParts.join(' ')].join('\n\n')
}

/** Full map when model_confidence ≥ 0.5; sparse (frontier + summary) when ≥ 0.35; else null. */
export function buildCognitiveMapInjection(map: CognitiveMap): string | null {
  const modelConfidence = map.model_confidence
  if (typeof modelConfidence !== 'number' || modelConfidence < COGNITIVE_MAP_SPARSE_GATE) {
    return null
  }

  const sparse = modelConfidence < COGNITIVE_MAP_FULL_GATE
  const frontierThemes =
    map.active_frontier?.themes?.filter((t) => t.trim().length > 0) ?? []
  const summary = map.thinking_summary?.trim() ?? ''

  if (sparse) {
    if (frontierThemes.length === 0 && !summary) return null

    const lines = [
      "SPARSE COGNITIVE PROFILE (low-trust — prefer when compatible, do not treat as hard constraints):",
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

  const driftFlags = map.drift_flags ?? {}
  const inFluxFields = Object.entries(driftFlags)
    .filter(([, flag]) => flag.in_flux)
    .map(([field]) => field)

  if (inFluxFields.length > 0) {
    profileLine += `\nNOTE: The following cognitive map fields are currently in flux (recently shifted): ${inFluxFields.join(', ')}. Treat these with lower confidence than stable fields.`
  }

  return profileLine
}

export function buildThoughtEvolutionInjection(
  evolution: ThoughtEvolution | null | undefined,
  mode: 'explorer' | 'developer' | 'agent',
  ideaId?: string
): string | null {
  if (!evolution) return null

  const hasShifts = evolution.position_shifts?.length > 0
  const hasAccepted = evolution.accepted_challenges?.length > 0
  const hasRejected = evolution.rejected_directions?.length > 0

  if (!hasShifts && !hasAccepted && !hasRejected) return null

  const parts: string[] = ['THOUGHT EVOLUTION — how this thinker changes their mind:']

  const rejected = (evolution.rejected_directions ?? []).slice(-5)
  if (rejected.length > 0) {
    parts.push('Directions this thinker consistently resists:')
    rejected.forEach((r) =>
      parts.push(`- ${r.direction_type}: ${r.resistance_reason_inferred}`)
    )
  }

  const accepted = (evolution.accepted_challenges ?? []).slice(-5)
  if (accepted.length > 0) {
    parts.push('What lands when this thinker is challenged:')
    accepted.forEach((a) =>
      parts.push(`- ${a.challenge_type}: ${a.outcome_description}`)
    )
  }

  const recentShifts = (evolution.position_shifts ?? [])
    .filter((s) => s.confidence >= 0.6)
    .slice(-5)
  if (recentShifts.length > 0) {
    parts.push('Recent position shifts:')
    recentShifts.forEach((s) =>
      parts.push(`- ${s.shift_description} (triggered by: ${s.trigger === 'writer_initiated' ? 'thinker_initiated' : s.trigger})`)
    )
  }

  if ((mode === 'developer' || mode === 'agent') && ideaId) {
    const ideaShifts = (evolution.position_shifts ?? [])
      .filter((s) => s.idea_id === ideaId && s.confidence >= 0.6)
      .slice(-3)
    if (ideaShifts.length > 0) {
      parts.push('How thinking on this specific idea has shifted:')
      ideaShifts.forEach((s) =>
        parts.push(`- ${s.shift_description} (${s.trigger === 'writer_initiated' ? 'thinker_initiated' : s.trigger})`)
      )
    }
  }

  if (mode === 'explorer' && evolution.aevron_influence_ratio !== undefined) {
    const ratio = evolution.aevron_influence_ratio
    const pattern =
      ratio > 0.5
        ? 'responds strongly to external challenge'
        : ratio < 0.2
          ? 'primarily self-directed, resists external steering'
          : 'balanced between self-direction and external challenge'
    parts.push(`Influence pattern: ${pattern}`)
  }

  return parts.length > 1 ? parts.join('\n') : null
}

export const CONNECTOR_COGNITIVE_INSTRUCTIONS = `Before scoring a connection, check if it lands in active_frontier or dead_zones. A connection into active_frontier themes should be noted as high-relevance. A connection into dead_zones should be flagged explicitly in the insight text rather than silently scored down. Never suppress a connection solely because it hits a dead zone — flag it and let the score speak. When contradiction is true, use core_resistances, settled_territory, and active_frontier to write contradiction_reason impact — say what elsewhere in the thinker's graph this conflict puts under pressure.`

export const DEVELOPER_COGNITIVE_INSTRUCTIONS = `Generate angles that match the thinker's thinking_style and reasoning_direction. Do not generate angles that sit entirely in settled_territory unless they offer a genuinely new framing the thinker has not reached. Do not generate angles that land in dead_zones. Prefer angles that extend active_frontier themes.`

export const SYNTHESISER_COGNITIVE_INSTRUCTIONS = `Before generating a thesis, check core_resistances. If the emerging thesis conflicts with a core resistance pattern, surface that conflict explicitly in the synthesis output — do not smooth over it. A thesis that ignores a contradiction with the thinker's core positions is not a valid synthesis.`

export const EXPLORATION_COGNITIVE_INSTRUCTIONS = `You already know how this thinker thinks. Do not re-learn mid-session. Use this profile to calibrate your responses from the first message — match their reasoning style, respect their resistances, challenge them in their active frontier where thinking is live.`
