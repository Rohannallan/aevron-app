import type { SupabaseClient } from '@supabase/supabase-js'

/** One developments version for inline Timeline rendering on thread detail. */
export type ThreadIdeaDevelopment = {
  id: string
  idea_id: string
  version_number: number
  is_latest: boolean
  triggered_by: string | null
  opening_paragraph: string | null
  suggested_angles: string | null
  questions_to_explore: string[] | null
  development_mode: string | null
  generated_at: string
}

const THREAD_DEVELOPMENT_SELECT =
  'id, idea_id, version_number, is_latest, triggered_by, opening_paragraph, suggested_angles, questions_to_explore, development_mode, generated_at'

/**
 * Output agents that persist to idea_progressions and never write `developments`.
 * Developer / Signal / Explorer-live stay on the developments table.
 * Connector is graph work, not a timeline development.
 */
export const TIMELINE_PROGRESSION_AGENTS = [
  'advisor',
  'validator',
  'analyst',
  'explainer',
  'executor',
] as const

const THREAD_PROGRESSION_SELECT =
  'id, idea_id, agent_type, output, created_at, step_number'

/**
 * Full version history per member idea — not is_latest-only.
 * Also folds in idea_progressions for Advisor (and sibling output agents)
 * so the thread Timeline matches IdeaPanel. Empty map entries are omitted;
 * callers treat missing as [].
 */
export async function loadDevelopmentsForThreadIdeas(
  supabase: SupabaseClient,
  ideaIds: string[]
): Promise<Map<string, ThreadIdeaDevelopment[]>> {
  const byIdea = new Map<string, ThreadIdeaDevelopment[]>()
  if (!ideaIds.length) return byIdea

  const [devResult, progressionResult] = await Promise.all([
    supabase
      .from('developments')
      .select(THREAD_DEVELOPMENT_SELECT)
      .in('idea_id', ideaIds)
      .order('version_number', { ascending: true }),
    supabase
      .from('idea_progressions')
      .select(THREAD_PROGRESSION_SELECT)
      .in('idea_id', ideaIds)
      .in('agent_type', [...TIMELINE_PROGRESSION_AGENTS])
      .order('created_at', { ascending: true }),
  ])

  if (devResult.error) {
    console.error('[threads] developments join failed:', devResult.error.message)
    return byIdea
  }

  for (const row of devResult.data ?? []) {
    const ideaId = row.idea_id as string
    const list = byIdea.get(ideaId) ?? []
    list.push(mapDevelopmentRow(row as Record<string, unknown>))
    byIdea.set(ideaId, list)
  }

  if (progressionResult.error) {
    console.error(
      '[threads] idea_progressions join failed:',
      progressionResult.error.message
    )
    return byIdea
  }

  for (const row of progressionResult.data ?? []) {
    const projected = projectIdeaProgressionForTimeline({
      id: row.id as string,
      idea_id: row.idea_id as string,
      agent_type: row.agent_type as string,
      output: row.output,
      created_at: row.created_at as string,
      step_number: (row.step_number as number | null) ?? null,
    })
    if (!projected) continue
    const list = byIdea.get(projected.idea_id) ?? []
    list.push({ ...projected, is_latest: false })
    byIdea.set(projected.idea_id, list)
  }

  for (const list of byIdea.values()) {
    if (list.some((item) => item.is_latest)) continue
    const last = list[list.length - 1]
    if (last) last.is_latest = true
  }

  return byIdea
}

function mapDevelopmentRow(row: Record<string, unknown>): ThreadIdeaDevelopment {
  const ideaId = row.idea_id as string
  return {
    id: row.id as string,
    idea_id: ideaId,
    version_number: row.version_number as number,
    is_latest: row.is_latest as boolean,
    triggered_by: (row.triggered_by as string | null) ?? null,
    opening_paragraph: (row.opening_paragraph as string | null) ?? null,
    suggested_angles: (row.suggested_angles as string | null) ?? null,
    questions_to_explore: Array.isArray(row.questions_to_explore)
      ? (row.questions_to_explore as string[])
      : null,
    development_mode: (row.development_mode as string | null) ?? null,
    generated_at: row.generated_at as string,
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>
  }
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      return null
    }
  }
  return null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function textList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean)
}

function joinCallAndReasoning(call: string, reasoning: string): string {
  if (call && reasoning) {
    const prefix = call.replace(/_/g, ' ')
    if (reasoning.toLowerCase().startsWith(prefix.toLowerCase())) return reasoning
    return `${prefix}. ${reasoning}`
  }
  return reasoning || call
}

/** Map an idea_progressions row into the Timeline development shape. */
export function projectIdeaProgressionForTimeline(row: {
  id: string
  idea_id: string
  agent_type: string
  output: unknown
  created_at: string
  step_number?: number | null
}): ThreadIdeaDevelopment | null {
  const output = asRecord(row.output)
  if (!output) return null
  const agent = row.agent_type

  let opening = ''
  let angles: string[] = []
  let questions: string[] = []

  if (agent === 'advisor') {
    opening = joinCallAndReasoning(
      text(output.recommendation),
      text(output.recommendation_reasoning)
    )
    angles = textList(output.graph_references)
    if (!angles.length) {
      const fromThinking = asRecord(output.context_from_thinking)
      angles = textList(fromThinking?.relevant_captures)
    }
    const findOut = text(output.what_to_find_out_first)
    if (findOut) questions = [findOut]
  } else if (agent === 'validator') {
    opening = joinCallAndReasoning(
      text(output.verdict),
      text(output.verdict_reasoning)
    )
    angles = textList(output.graph_references)
    const conditions = text(output.conditions_that_change_this)
    if (conditions) questions = [conditions]
  } else if (agent === 'analyst') {
    opening = text(output.hidden_signal) || text(output.what_the_numbers_say)
    const compare = asRecord(output.how_you_compare)
    if (!opening && compare) {
      opening = [text(compare.your_position), text(compare.benchmark)]
        .filter(Boolean)
        .join(' — ')
    }
    angles = textList(output.graph_references)
    const next = text(output.what_to_measure_next)
    if (next) questions = [next]
  } else if (agent === 'explainer') {
    opening = text(output.explanation)
    angles = textList(output.graph_references)
    if (!angles.length) angles = textList(output.graph_connections)
    const test = text(output.test_question)
    if (test) questions = [test]
  } else if (agent === 'executor') {
    opening = text(output.evidence_basis)
    const artifact = asRecord(output.artifact)
    if (!opening && artifact) {
      opening =
        text(artifact.objective) ||
        text(artifact.first_action) ||
        text(output.artifact_type)
    }
    if (!opening) opening = text(output.artifact_type)
    angles = textList(output.graph_references)
  } else {
    return null
  }

  if (!opening && !angles.length && !questions.length) return null

  return {
    id: row.id,
    idea_id: row.idea_id,
    version_number: row.step_number ?? 1,
    is_latest: false,
    triggered_by: agent,
    opening_paragraph: opening || null,
    suggested_angles: angles.length ? angles.join('\n\n') : null,
    questions_to_explore: questions.length ? questions : null,
    development_mode: agent,
    generated_at: row.created_at,
  }
}
