/**
 * The private model Aevron builds about one person.
 * Captures, threads, and the corpus map are outside these scopes.
 */

export const PERSONAL_MODEL_SCOPES = [
  'thinker_model',
  'linguistic',
  'learned_signals',
] as const

export type PersonalModelScope = (typeof PERSONAL_MODEL_SCOPES)[number]

export const PERSONAL_MODEL_DELETE_CONFIRMATION = 'DELETE'

export const PERSONAL_MODEL_PAGE_SIZE = 1000

const THINKER_INJECTION_KEYS = [
  'cognitive_map_injection',
  'thought_evolution_injection',
] as const

const LINGUISTIC_INJECTION_KEYS = [
  'language_injection',
  'content_voice_injection',
] as const

const PROFILE_KEYS = ['thinker_profile', 'writer_profile'] as const

export type PersonalModelSummary = {
  thinker_model: {
    map: boolean
    evolution: boolean
    history_count: number
    notification_count: number
  }
  linguistic: {
    profile: boolean
    fingerprint: boolean
    sample_count: number
    writer_voice: boolean
  }
  learned_signals: {
    priors: boolean
    calibrated: boolean
    agency_count: number
    behavior_count: number
    output_feedback_count: number
    development_feedback_count: number
    connection_feedback_count: number
    synthesis_verdict_count: number
    session_outcome_count: number
    correction_count: number
    implication_verdicts: boolean
  }
}

export type ThinkerModelExport = {
  cognitive_map: unknown
  thought_evolution: unknown
  cognitive_map_updated_at: string | null
  history: Array<{
    id: string
    cognitive_map: unknown
    model_confidence: number | null
    created_at: string | null
  }>
  notifications: Array<{
    id: string
    message: string | null
    payload: unknown
    is_read: boolean | null
    created_at: string | null
  }>
}

export type LinguisticExport = {
  linguistic_profile: unknown
  style_fingerprint: unknown
  expression_samples: string[]
  fingerprint_status: string | null
  writer_profile: {
    writing_samples: string | null
    voice_analysis: string | null
  } | null
}

export type LearnedSignalsExport = {
  connection_priors: unknown
  feedback_phase: string | null
  feedback_phase_updated_at: string | null
  development_feedback_yes_count: number | null
  connection_agency_events: unknown[]
  behavioral_events: unknown[]
  agent_output_feedback: unknown[]
  development_feedback: unknown[]
  connection_feedback: unknown[]
  synthesis_verdicts: unknown[]
  session_outcomes: unknown[]
  capture_corrections: unknown[]
  implication_verdicts: unknown[]
}

export type PersonalModelDocument = {
  product: 'Aevron'
  kind: 'personal_model'
  version: 1
  exported_at: string
  user_id: string
  scopes: PersonalModelScope[]
  note: string
  thinker_model?: ThinkerModelExport
  linguistic?: LinguisticExport
  learned_signals?: LearnedSignalsExport
}

export function parsePersonalModelScopes(input: unknown): PersonalModelScope[] | null {
  if (!Array.isArray(input) || input.length === 0) return null
  const out: PersonalModelScope[] = []
  for (const item of input) {
    if (typeof item !== 'string') return null
    if (!PERSONAL_MODEL_SCOPES.includes(item as PersonalModelScope)) return null
    const scope = item as PersonalModelScope
    if (!out.includes(scope)) out.push(scope)
  }
  return out.length > 0 ? out : null
}

export function personalModelFilename(date = new Date()): string {
  return `aevron-personal-model-${date.toISOString().slice(0, 10)}.json`
}

export function scopeIsStored(
  summary: PersonalModelSummary,
  scope: PersonalModelScope
): boolean {
  if (scope === 'thinker_model') {
    const row = summary.thinker_model
    return row.map || row.evolution || row.history_count > 0 || row.notification_count > 0
  }
  if (scope === 'linguistic') {
    const row = summary.linguistic
    return row.profile || row.fingerprint || row.sample_count > 0 || row.writer_voice
  }
  const row = summary.learned_signals
  return (
    row.priors ||
    row.calibrated ||
    row.implication_verdicts ||
    row.agency_count > 0 ||
    row.behavior_count > 0 ||
    row.output_feedback_count > 0 ||
    row.development_feedback_count > 0 ||
    row.connection_feedback_count > 0 ||
    row.synthesis_verdict_count > 0 ||
    row.session_outcome_count > 0 ||
    row.correction_count > 0
  )
}

export function anyScopeStored(summary: PersonalModelSummary): boolean {
  return PERSONAL_MODEL_SCOPES.some((scope) => scopeIsStored(summary, scope))
}

export function profilePatchForScopes(
  scopes: readonly PersonalModelScope[]
): Record<string, unknown> {
  const patch: Record<string, unknown> = {}
  if (scopes.includes('thinker_model')) {
    patch.cognitive_map = null
    patch.thought_evolution = null
    patch.cognitive_map_updated_at = null
  }
  if (scopes.includes('linguistic')) {
    patch.linguistic_profile = null
    patch.style_fingerprint = null
    patch.expression_samples = []
    patch.fingerprint_status = 'none'
  }
  if (scopes.includes('learned_signals')) {
    patch.connection_priors = null
    patch.development_feedback_yes_count = 0
    patch.feedback_phase = 'learning'
    patch.feedback_phase_updated_at = null
  }
  return patch
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

/** Drop frozen model text saved on an Explorer session. Leaves the transcript alone. */
export function stripFrozenPersonalModel(
  context: unknown,
  scopes: readonly PersonalModelScope[]
): { value: unknown; changed: boolean } {
  if (!isRecord(context)) return { value: context, changed: false }
  const selected = new Set(scopes)
  const next: Record<string, unknown> = { ...context }
  let changed = false

  const clearKey = (key: string) => {
    if (next[key] != null) {
      next[key] = null
      changed = true
    }
  }

  if (selected.has('thinker_model')) {
    for (const key of THINKER_INJECTION_KEYS) clearKey(key)
  }
  if (selected.has('linguistic')) {
    for (const key of LINGUISTIC_INJECTION_KEYS) clearKey(key)
    for (const profileKey of PROFILE_KEYS) {
      const profile = next[profileKey]
      if (!isRecord(profile) || profile.style_fingerprint == null) continue
      next[profileKey] = { ...profile, style_fingerprint: null }
      changed = true
    }
  }

  return changed ? { value: next, changed: true } : { value: context, changed: false }
}

/** Remove keep/kill stamps from implication rows. The claim text stays. */
export function stripImplicationVerdicts(derived: unknown): { value: unknown; changed: boolean } {
  if (!isRecord(derived) || !Array.isArray(derived.implications)) {
    return { value: derived, changed: false }
  }
  let changed = false
  const implications = derived.implications.map((item) => {
    if (!isRecord(item) || !('verdict' in item)) return item
    changed = true
    const rest = { ...item }
    delete rest.verdict
    return rest
  })
  if (!changed) return { value: derived, changed: false }
  return { value: { ...derived, implications }, changed: true }
}

export function implicationVerdictRows(derived: unknown, progressionId: string): unknown[] {
  if (!isRecord(derived) || !Array.isArray(derived.implications)) return []
  const rows: unknown[] = []
  for (const item of derived.implications) {
    if (!isRecord(item)) continue
    const verdict = item.verdict
    if (verdict !== 'keep' && verdict !== 'kill') continue
    rows.push({
      progression_id: progressionId,
      verdict,
      implication: typeof item.implication === 'string' ? item.implication : null,
      premise_a_id: typeof item.premise_a_id === 'string' ? item.premise_a_id : null,
      premise_b_id: typeof item.premise_b_id === 'string' ? item.premise_b_id : null,
    })
  }
  return rows
}

export function buildPersonalModelDocument(input: {
  userId: string
  scopes: readonly PersonalModelScope[]
  exportedAt?: string
  thinker_model?: ThinkerModelExport
  linguistic?: LinguisticExport
  learned_signals?: LearnedSignalsExport
}): PersonalModelDocument {
  const document: PersonalModelDocument = {
    product: 'Aevron',
    kind: 'personal_model',
    version: 1,
    exported_at: input.exportedAt ?? new Date().toISOString(),
    user_id: input.userId,
    scopes: [...input.scopes],
    note: 'Thinker model, linguistic patterns, and learned signals for this account. Captures, threads, and the map are not in this file.',
  }
  if (input.scopes.includes('thinker_model') && input.thinker_model) {
    document.thinker_model = input.thinker_model
  }
  if (input.scopes.includes('linguistic') && input.linguistic) {
    document.linguistic = input.linguistic
  }
  if (input.scopes.includes('learned_signals') && input.learned_signals) {
    document.learned_signals = input.learned_signals
  }
  return document
}
