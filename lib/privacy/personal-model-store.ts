import type { SupabaseClient } from '@supabase/supabase-js'
import {
  PERSONAL_MODEL_PAGE_SIZE,
  buildPersonalModelDocument,
  implicationVerdictRows,
  personalModelFilename,
  profilePatchForScopes,
  scopeIsStored,
  stripFrozenPersonalModel,
  stripImplicationVerdicts,
  type LearnedSignalsExport,
  type LinguisticExport,
  type PersonalModelDocument,
  type PersonalModelScope,
  type PersonalModelSummary,
  type ThinkerModelExport,
} from '@/lib/privacy/personal-model'

type Result<T> = { ok: true; data: T } | { ok: false; error: string }

type Row = Record<string, unknown>

function fail(action: 'describe' | 'export' | 'delete', error: unknown): { ok: false; error: string } {
  const raw = error instanceof Error ? error.message : 'Unknown error'
  console.error(`[personal-model] ${action} failed:`, raw)
  if (/permission denied|row-level security|42501/i.test(raw)) {
    return {
      ok: false,
      error: 'The database has not allowed this yet. Apply the latest migrations, then try again.',
    }
  }
  if (action === 'describe') return { ok: false, error: 'Could not check what is stored.' }
  if (action === 'export') return { ok: false, error: 'Could not export your model.' }
  return {
    ok: false,
    error:
      'Could not finish deleting that data. Run it again to continue. Your captures were not removed.',
  }
}

type FilteredQuery = {
  eq: (column: string, value: string) => FilteredQuery
  not: (column: string, operator: string, value: null) => FilteredQuery
  then: PromiseLike<{ count: number | null; error: { message: string } | null }>['then']
}

async function countWhere(
  supabase: SupabaseClient,
  table: string,
  filters: Array<(query: FilteredQuery) => FilteredQuery>
): Promise<number> {
  let query = supabase.from(table).select('id', { count: 'exact', head: true }) as unknown as FilteredQuery
  for (const filter of filters) query = filter(query)
  const { count, error } = await query
  if (error) throw new Error(error.message)
  return count ?? 0
}

function eq(column: string, value: string) {
  return (query: FilteredQuery) => query.eq(column, value)
}

function notNull(column: string) {
  return (query: FilteredQuery) => query.not(column, 'is', null)
}

async function exhaust(
  label: string,
  existing: number,
  run: () => PromiseLike<{ error: { message: string } | null; count: number | null }>
): Promise<void> {
  if (existing <= 0) return
  let removed = 0
  for (let pass = 0; pass < 100; pass++) {
    const { error, count } = await run()
    if (error) throw new Error(`${label}: ${error.message}`)
    if (count == null) {
      throw new Error(`${label}: the database did not report how many rows changed`)
    }
    if (count === 0) break
    removed += count
  }
  if (removed === 0) throw new Error(`permission denied deleting ${label}`)
  if (removed < existing) {
    throw new Error(`${label}: still changing rows after 100 passes`)
  }
}

async function fetchAll(
  load: (
    from: number,
    to: number
  ) => PromiseLike<{ data: Row[] | null; error: { message: string } | null }>
): Promise<Row[]> {
  const rows: Row[] = []
  const maxRows = PERSONAL_MODEL_PAGE_SIZE * 100
  for (let from = 0; from < maxRows; from += PERSONAL_MODEL_PAGE_SIZE) {
    const { data, error } = await load(from, from + PERSONAL_MODEL_PAGE_SIZE - 1)
    if (error) throw new Error(error.message)
    const page = data ?? []
    rows.push(...page)
    if (page.length < PERSONAL_MODEL_PAGE_SIZE) return rows
  }
  throw new Error('This account has more rows than one export can hold')
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

async function loadProfile(supabase: SupabaseClient, userId: string): Promise<Row | null> {
  const { data, error } = await supabase
    .from('user_profiles')
    .select(
      `cognitive_map, thought_evolution, cognitive_map_updated_at,
       linguistic_profile, style_fingerprint, expression_samples, fingerprint_status,
       connection_priors, feedback_phase, feedback_phase_updated_at,
       development_feedback_yes_count`
    )
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as Row | null) ?? null
}

async function implicationVerdictsPresent(
  supabase: SupabaseClient,
  userId: string,
  full = false
): Promise<boolean> {
  const limit = PERSONAL_MODEL_PAGE_SIZE * (full ? 100 : 5)
  for (let from = 0; from < limit; from += PERSONAL_MODEL_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('idea_progressions')
      .select('id, derived_implications')
      .eq('user_id', userId)
      .eq('agent_type', 'implication')
      .not('derived_implications', 'is', null)
      .order('id', { ascending: true })
      .range(from, from + PERSONAL_MODEL_PAGE_SIZE - 1)
    if (error) throw new Error(error.message)
    const page = (data ?? []) as Array<{ id: string; derived_implications: unknown }>
    for (const row of page) {
      if (implicationVerdictRows(row.derived_implications, row.id).length > 0) return true
    }
    if (page.length < PERSONAL_MODEL_PAGE_SIZE) return false
  }
  return true
}

async function scanImplicationVerdicts(
  supabase: SupabaseClient,
  userId: string
): Promise<{ present: boolean; rows: unknown[] }> {
  const progressions = await fetchAll((from, to) =>
    supabase
      .from('idea_progressions')
      .select('id, derived_implications')
      .eq('user_id', userId)
      .eq('agent_type', 'implication')
      .not('derived_implications', 'is', null)
      .order('id', { ascending: true })
      .range(from, to)
  )
  const rows: unknown[] = []
  for (const progression of progressions) {
    const id = typeof progression.id === 'string' ? progression.id : ''
    rows.push(...implicationVerdictRows(progression.derived_implications, id))
  }
  return { present: rows.length > 0, rows }
}

export async function describePersonalModel(
  supabase: SupabaseClient,
  userId: string,
  options?: { fullImplicationScan?: boolean }
): Promise<Result<PersonalModelSummary>> {
  try {
    const [
      profile,
      writer,
      historyCount,
      notificationCount,
      agencyCount,
      behaviorCount,
      outputFeedbackCount,
      developmentFeedbackCount,
      connectionFeedbackCount,
      synthesisVerdictCount,
      sessionOutcomeCount,
      correctionCount,
      implicationVerdicts,
    ] = await Promise.all([
      loadProfile(supabase, userId),
      supabase
        .from('writer_profiles')
        .select('writing_samples, voice_analysis')
        .eq('user_id', userId)
        .maybeSingle(),
      countWhere(supabase, 'cognitive_map_history', [eq('user_id', userId)]),
      countWhere(supabase, 'notifications', [
        eq('user_id', userId),
        eq('type', 'thought_evolution'),
      ]),
      countWhere(supabase, 'connection_agency_events', [eq('user_id', userId)]),
      countWhere(supabase, 'behavioral_events', [eq('user_id', userId)]),
      countWhere(supabase, 'agent_output_feedback', [eq('user_id', userId)]),
      countWhere(supabase, 'developments', [eq('user_id', userId), notNull('feedback')]),
      countWhere(supabase, 'knowledge_graph_edges', [eq('user_id', userId), notNull('feedback')]),
      countWhere(supabase, 'syntheses', [eq('user_id', userId), notNull('surprise_reaction')]),
      countWhere(supabase, 'exploration_sessions', [eq('user_id', userId), notNull('session_moved')]),
      countWhere(supabase, 'capture_orchestrator_corrections', [eq('user_id', userId)]),
      implicationVerdictsPresent(supabase, userId, options?.fullImplicationScan === true),
    ])

    if (writer.error) throw new Error(writer.error.message)
    const writerRow = writer.data as { writing_samples?: string | null; voice_analysis?: string | null } | null
    const samples = asStringArray(profile?.expression_samples)
    const phase = typeof profile?.feedback_phase === 'string' ? profile.feedback_phase : null
    const yesCount =
      typeof profile?.development_feedback_yes_count === 'number'
        ? profile.development_feedback_yes_count
        : 0

    return {
      ok: true,
      data: {
        thinker_model: {
          map: profile?.cognitive_map != null,
          evolution: profile?.thought_evolution != null,
          history_count: historyCount,
          notification_count: notificationCount,
        },
        linguistic: {
          profile: profile?.linguistic_profile != null,
          fingerprint: profile?.style_fingerprint != null,
          sample_count: samples.length,
          writer_voice: Boolean(writerRow?.writing_samples?.trim() || writerRow?.voice_analysis?.trim()),
        },
        learned_signals: {
          priors: profile?.connection_priors != null,
          calibrated: phase === 'confident' || phase === 'recalibrating' || yesCount > 0,
          agency_count: agencyCount,
          behavior_count: behaviorCount,
          output_feedback_count: outputFeedbackCount,
          development_feedback_count: developmentFeedbackCount,
          connection_feedback_count: connectionFeedbackCount,
          synthesis_verdict_count: synthesisVerdictCount,
          session_outcome_count: sessionOutcomeCount,
          correction_count: correctionCount,
          implication_verdicts: implicationVerdicts,
        },
      },
    }
  } catch (error) {
    return fail('describe', error)
  }
}

async function loadThinkerModel(
  supabase: SupabaseClient,
  userId: string,
  profile: Row | null
): Promise<ThinkerModelExport> {
  const [history, notifications] = await Promise.all([
    fetchAll((from, to) =>
      supabase
        .from('cognitive_map_history')
        .select('id, cognitive_map, model_confidence, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: true })
        .range(from, to)
    ),
    fetchAll((from, to) =>
      supabase
        .from('notifications')
        .select('id, message, payload, is_read, created_at')
        .eq('user_id', userId)
        .eq('type', 'thought_evolution')
        .order('created_at', { ascending: true })
        .range(from, to)
    ),
  ])

  return {
    cognitive_map: profile?.cognitive_map ?? null,
    thought_evolution: profile?.thought_evolution ?? null,
    cognitive_map_updated_at:
      typeof profile?.cognitive_map_updated_at === 'string' ? profile.cognitive_map_updated_at : null,
    history: history.map((row) => ({
      id: String(row.id),
      cognitive_map: row.cognitive_map ?? null,
      model_confidence: typeof row.model_confidence === 'number' ? row.model_confidence : null,
      created_at: typeof row.created_at === 'string' ? row.created_at : null,
    })),
    notifications: notifications.map((row) => ({
      id: String(row.id),
      message: typeof row.message === 'string' ? row.message : null,
      payload: row.payload ?? null,
      is_read: typeof row.is_read === 'boolean' ? row.is_read : null,
      created_at: typeof row.created_at === 'string' ? row.created_at : null,
    })),
  }
}

async function loadLinguistic(
  supabase: SupabaseClient,
  userId: string,
  profile: Row | null
): Promise<LinguisticExport> {
  const { data, error } = await supabase
    .from('writer_profiles')
    .select('writing_samples, voice_analysis')
    .eq('user_id', userId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  const writer = data as { writing_samples?: string | null; voice_analysis?: string | null } | null
  return {
    linguistic_profile: profile?.linguistic_profile ?? null,
    style_fingerprint: profile?.style_fingerprint ?? null,
    expression_samples: asStringArray(profile?.expression_samples),
    fingerprint_status:
      typeof profile?.fingerprint_status === 'string' ? profile.fingerprint_status : null,
    writer_profile: writer
      ? {
          writing_samples: writer.writing_samples ?? null,
          voice_analysis: writer.voice_analysis ?? null,
        }
      : null,
  }
}

async function loadLearnedSignals(
  supabase: SupabaseClient,
  userId: string,
  profile: Row | null
): Promise<LearnedSignalsExport> {
  const [
    agency,
    behavior,
    outputFeedback,
    developmentFeedback,
    connectionFeedback,
    synthesisVerdicts,
    sessionOutcomes,
    corrections,
    implications,
  ] = await Promise.all([
    fetchAll((from, to) =>
      supabase
        .from('connection_agency_events')
        .select('id, action, themes, meta, edge_id, source_idea_id, target_idea_id, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: true })
        .range(from, to)
    ),
    fetchAll((from, to) =>
      supabase
        .from('behavioral_events')
        .select('id, event_type, idea_id, session_id, metadata, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: true })
        .range(from, to)
    ),
    fetchAll((from, to) =>
      supabase
        .from('agent_output_feedback')
        .select('id, idea_id, progression_id, development_id, task_role, signal, reason, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: true })
        .range(from, to)
    ),
    fetchAll((from, to) =>
      supabase
        .from('developments')
        .select('id, idea_id, feedback, feedback_reason, feedback_given_at')
        .eq('user_id', userId)
        .not('feedback', 'is', null)
        .order('id', { ascending: true })
        .range(from, to)
    ),
    fetchAll((from, to) =>
      supabase
        .from('knowledge_graph_edges')
        .select('id, feedback, feedback_given_at')
        .eq('user_id', userId)
        .not('feedback', 'is', null)
        .order('id', { ascending: true })
        .range(from, to)
    ),
    fetchAll((from, to) =>
      supabase
        .from('syntheses')
        .select('id, surprise_reaction, surprise_given_at')
        .eq('user_id', userId)
        .not('surprise_reaction', 'is', null)
        .order('id', { ascending: true })
        .range(from, to)
    ),
    fetchAll((from, to) =>
      supabase
        .from('exploration_sessions')
        .select('id, session_moved, session_moved_given_at')
        .eq('user_id', userId)
        .not('session_moved', 'is', null)
        .order('id', { ascending: true })
        .range(from, to)
    ),
    fetchAll((from, to) =>
      supabase
        .from('capture_orchestrator_corrections')
        .select('id, idea_id, capture_text, model_state, effective_state, confidence, event_type, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: true })
        .range(from, to)
    ),
    scanImplicationVerdicts(supabase, userId),
  ])

  return {
    connection_priors: profile?.connection_priors ?? null,
    feedback_phase: typeof profile?.feedback_phase === 'string' ? profile.feedback_phase : null,
    feedback_phase_updated_at:
      typeof profile?.feedback_phase_updated_at === 'string'
        ? profile.feedback_phase_updated_at
        : null,
    development_feedback_yes_count:
      typeof profile?.development_feedback_yes_count === 'number'
        ? profile.development_feedback_yes_count
        : null,
    connection_agency_events: agency,
    behavioral_events: behavior,
    agent_output_feedback: outputFeedback,
    development_feedback: developmentFeedback,
    connection_feedback: connectionFeedback,
    synthesis_verdicts: synthesisVerdicts,
    session_outcomes: sessionOutcomes,
    capture_corrections: corrections,
    implication_verdicts: implications.rows,
  }
}

export async function exportPersonalModel(
  supabase: SupabaseClient,
  userId: string,
  scopes: readonly PersonalModelScope[]
): Promise<Result<{ filename: string; document: PersonalModelDocument }>> {
  try {
    const profile = await loadProfile(supabase, userId)
    const [thinker, linguistic, learned] = await Promise.all([
      scopes.includes('thinker_model') ? loadThinkerModel(supabase, userId, profile) : null,
      scopes.includes('linguistic') ? loadLinguistic(supabase, userId, profile) : null,
      scopes.includes('learned_signals') ? loadLearnedSignals(supabase, userId, profile) : null,
    ])
    const exportedAt = new Date().toISOString()
    return {
      ok: true,
      data: {
        filename: personalModelFilename(new Date(exportedAt)),
        document: buildPersonalModelDocument({
          userId,
          scopes,
          exportedAt,
          thinker_model: thinker ?? undefined,
          linguistic: linguistic ?? undefined,
          learned_signals: learned ?? undefined,
        }),
      },
    }
  } catch (error) {
    return fail('export', error)
  }
}

async function stripSessionCopies(
  supabase: SupabaseClient,
  userId: string,
  scopes: readonly PersonalModelScope[]
): Promise<void> {
  const maxRows = PERSONAL_MODEL_PAGE_SIZE * 100
  for (let from = 0; from < maxRows; from += PERSONAL_MODEL_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('exploration_sessions')
      .select('id, static_context')
      .eq('user_id', userId)
      .not('static_context', 'is', null)
      .order('id', { ascending: true })
      .range(from, from + PERSONAL_MODEL_PAGE_SIZE - 1)
    if (error) throw new Error(error.message)
    const page = (data ?? []) as Array<{ id: string; static_context: unknown }>
    for (const row of page) {
      const stripped = stripFrozenPersonalModel(row.static_context, scopes)
      if (!stripped.changed) continue
      const { error: writeError, count } = await supabase
        .from('exploration_sessions')
        .update({ static_context: stripped.value }, { count: 'exact' })
        .eq('id', row.id)
        .eq('user_id', userId)
      if (writeError) throw new Error(writeError.message)
      if (!count) throw new Error('Explorer session still holds a copy of the model')
    }
    if (page.length < PERSONAL_MODEL_PAGE_SIZE) return
  }
  throw new Error('Could not finish clearing Explorer copies of the model')
}

async function clearImplicationVerdicts(supabase: SupabaseClient, userId: string): Promise<void> {
  const maxRows = PERSONAL_MODEL_PAGE_SIZE * 100
  for (let from = 0; from < maxRows; from += PERSONAL_MODEL_PAGE_SIZE) {
    const { data, error } = await supabase
      .from('idea_progressions')
      .select('id, derived_implications')
      .eq('user_id', userId)
      .eq('agent_type', 'implication')
      .not('derived_implications', 'is', null)
      .order('id', { ascending: true })
      .range(from, from + PERSONAL_MODEL_PAGE_SIZE - 1)
    if (error) throw new Error(error.message)
    const page = (data ?? []) as Array<{ id: string; derived_implications: unknown }>
    for (const row of page) {
      const stripped = stripImplicationVerdicts(row.derived_implications)
      if (!stripped.changed) continue
      const { error: writeError, count } = await supabase
        .from('idea_progressions')
        .update({ derived_implications: stripped.value }, { count: 'exact' })
        .eq('id', row.id)
        .eq('user_id', userId)
      if (writeError) throw new Error(writeError.message)
      if (!count) throw new Error('A keep or kill stamp could not be cleared')
    }
    if (page.length < PERSONAL_MODEL_PAGE_SIZE) return
  }
  throw new Error('Could not finish clearing keep and kill stamps')
}

export async function deletePersonalModelData(
  supabase: SupabaseClient,
  userId: string,
  scopes: readonly PersonalModelScope[]
): Promise<Result<{ scopes: PersonalModelScope[] }>> {
  try {
    const selected = new Set(scopes)

    if (selected.has('thinker_model')) {
      const [historyCount, noticeCount] = await Promise.all([
        countWhere(supabase, 'cognitive_map_history', [eq('user_id', userId)]),
        countWhere(supabase, 'notifications', [eq('user_id', userId), eq('type', 'thought_evolution')]),
      ])
      await exhaust('cognitive map history', historyCount, () =>
        supabase.from('cognitive_map_history').delete({ count: 'exact' }).eq('user_id', userId)
      )
      await exhaust('thought evolution notices', noticeCount, () =>
        supabase
          .from('notifications')
          .delete({ count: 'exact' })
          .eq('user_id', userId)
          .eq('type', 'thought_evolution')
      )
    }

    if (selected.has('learned_signals')) {
      const [
        agencyCount,
        behaviorCount,
        outputFeedbackCount,
        correctionCount,
        developmentFeedbackCount,
        connectionFeedbackCount,
        synthesisVerdictCount,
        sessionOutcomeCount,
      ] = await Promise.all([
        countWhere(supabase, 'connection_agency_events', [eq('user_id', userId)]),
        countWhere(supabase, 'behavioral_events', [eq('user_id', userId)]),
        countWhere(supabase, 'agent_output_feedback', [eq('user_id', userId)]),
        countWhere(supabase, 'capture_orchestrator_corrections', [eq('user_id', userId)]),
        countWhere(supabase, 'developments', [eq('user_id', userId), notNull('feedback')]),
        countWhere(supabase, 'knowledge_graph_edges', [eq('user_id', userId), notNull('feedback')]),
        countWhere(supabase, 'syntheses', [eq('user_id', userId), notNull('surprise_reaction')]),
        countWhere(supabase, 'exploration_sessions', [eq('user_id', userId), notNull('session_moved')]),
      ])
      await exhaust('connection agency', agencyCount, () =>
        supabase.from('connection_agency_events').delete({ count: 'exact' }).eq('user_id', userId)
      )
      await exhaust('behavioral events', behaviorCount, () =>
        supabase.from('behavioral_events').delete({ count: 'exact' }).eq('user_id', userId)
      )
      await exhaust('agent feedback', outputFeedbackCount, () =>
        supabase.from('agent_output_feedback').delete({ count: 'exact' }).eq('user_id', userId)
      )
      await exhaust('capture corrections', correctionCount, () =>
        supabase
          .from('capture_orchestrator_corrections')
          .delete({ count: 'exact' })
          .eq('user_id', userId)
      )
      await exhaust('development feedback', developmentFeedbackCount, () =>
        supabase
          .from('developments')
          .update(
            { feedback: null, feedback_reason: null, feedback_given_at: null },
            { count: 'exact' }
          )
          .eq('user_id', userId)
          .not('feedback', 'is', null)
      )
      await exhaust('connection feedback', connectionFeedbackCount, () =>
        supabase
          .from('knowledge_graph_edges')
          .update({ feedback: null, feedback_given_at: null }, { count: 'exact' })
          .eq('user_id', userId)
          .not('feedback', 'is', null)
      )
      await exhaust('synthesis verdicts', synthesisVerdictCount, () =>
        supabase
          .from('syntheses')
          .update({ surprise_reaction: null, surprise_given_at: null }, { count: 'exact' })
          .eq('user_id', userId)
          .not('surprise_reaction', 'is', null)
      )
      await exhaust('session outcomes', sessionOutcomeCount, () =>
        supabase
          .from('exploration_sessions')
          .update({ session_moved: null, session_moved_given_at: null }, { count: 'exact' })
          .eq('user_id', userId)
          .not('session_moved', 'is', null)
      )
      await clearImplicationVerdicts(supabase, userId)
    }

    if (selected.has('thinker_model') || selected.has('linguistic')) {
      await stripSessionCopies(supabase, userId, scopes)
    }

    const patch = profilePatchForScopes(scopes)
    if (Object.keys(patch).length > 0) {
      const { error } = await supabase.from('user_profiles').update(patch).eq('user_id', userId)
      if (error) throw new Error(error.message)
    }

    if (selected.has('linguistic')) {
      const { error } = await supabase
        .from('writer_profiles')
        .update({ writing_samples: '', voice_analysis: null })
        .eq('user_id', userId)
      if (error) throw new Error(error.message)
    }

    const after = await describePersonalModel(supabase, userId, { fullImplicationScan: true })
    if (!after.ok) return after
    if (scopes.some((scope) => scopeIsStored(after.data, scope))) {
      return {
        ok: false,
        error:
          'Some of that data is still stored. Apply the latest migrations, then delete again. Your captures were not removed.',
      }
    }

    return { ok: true, data: { scopes: [...scopes] } }
  } catch (error) {
    return fail('delete', error)
  }
}
