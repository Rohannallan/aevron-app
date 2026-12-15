import type { SupabaseClient } from '@supabase/supabase-js'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'
import type { DevelopmentMatch, SynthesisMatch } from '@/lib/exploration/universal-context/types'

function truncate(text: string, max: number): string {
  const trimmed = text.trim().replace(/\s+/g, ' ')
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max - 1)}…`
}

function normalizeSuggestedAnglesText(
  value: string | string[] | null | undefined
): string | null {
  if (value == null) return null
  if (Array.isArray(value)) {
    const joined = value.map((item) => String(item).trim()).filter(Boolean).join('\n\n')
    return joined || null
  }
  const trimmed = String(value).trim()
  return trimmed || null
}

function firstDevelopmentQuestion(
  value: string[] | string | null | undefined
): string | null {
  if (value == null) return null
  if (Array.isArray(value)) {
    const found = value.find((item) => typeof item === 'string' && item.trim())
    return found?.trim() ?? null
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed || null
  }
  return null
}

export function summariseDevelopment(row: {
  opening_paragraph?: string | null
  suggested_angles?: string | string[] | null
  questions_to_explore?: string[] | string | null
  development_mode?: string | null
}): string {
  const opening = row.opening_paragraph?.trim()
  if (opening) return truncate(opening, 220)

  const angles = normalizeSuggestedAnglesText(row.suggested_angles)
  if (angles) return truncate(angles, 220)

  const questions = firstDevelopmentQuestion(row.questions_to_explore)
  if (questions) return truncate(questions, 220)

  return row.development_mode ? `${row.development_mode} development` : 'Development output available.'
}

async function attachIdeaContent(
  supabase: SupabaseClient,
  rows: Array<{ idea_id: string } & Record<string, unknown>>
): Promise<Map<string, string>> {
  const ideaIds = [...new Set(rows.map((row) => row.idea_id))]
  if (!ideaIds.length) return new Map()

  const { data: ideas } = await excludePendingDeleteIdeas(
    supabase.from('ideas').select('id, raw_content').in('id', ideaIds)
  )

  return new Map((ideas ?? []).map((row) => [row.id as string, row.raw_content as string]))
}

export async function fetchRecentDevelopments(
  supabase: SupabaseClient,
  userId: string,
  limit = 2,
  ideaIds?: string[]
): Promise<DevelopmentMatch[]> {
  let query = supabase
    .from('developments')
    .select(
      'id, idea_id, opening_paragraph, suggested_angles, questions_to_explore, development_mode, generated_at'
    )
    .eq('user_id', userId)
    .eq('is_latest', true)
    .order('generated_at', { ascending: false })
    .limit(limit)

  if (ideaIds?.length) {
    query = query.in('idea_id', ideaIds)
  }

  const { data: rows } = await query
  if (!rows?.length) return []

  const contentById = await attachIdeaContent(supabase, rows as Array<{ idea_id: string }>)

  return rows.map((row) => ({
    id: row.id as string,
    idea_id: row.idea_id as string,
    idea_content: contentById.get(row.idea_id as string) ?? 'Idea',
    summary: summariseDevelopment(row as Record<string, unknown>),
    development_mode: (row.development_mode as string | null) ?? null,
    created_at: (row.generated_at as string) ?? new Date().toISOString(),
  }))
}

export async function fetchRecentSyntheses(
  supabase: SupabaseClient,
  userId: string,
  limit = 2,
  ideaIds?: string[]
): Promise<SynthesisMatch[]> {
  let query = supabase
    .from('syntheses')
    .select(
      'id, title, hidden_thesis, development_angle, cluster_idea_ids, created_at'
    )
    .eq('user_id', userId)
    .eq('status', 'complete')
    .order('created_at', { ascending: false })
    .limit(Math.max(limit, ideaIds?.length ? limit * 2 : limit))

  const { data: rows } = await query
  if (!rows?.length) return []

  let filtered = rows
  if (ideaIds?.length) {
    const linked = new Set(ideaIds)
    filtered = rows.filter((row) =>
      ((row.cluster_idea_ids as string[]) ?? []).some((id) => linked.has(id))
    )
  }

  return filtered.slice(0, limit).map((row) => ({
    id: row.id as string,
    title: (row.title as string | null) ?? null,
    hidden_thesis: truncate((row.hidden_thesis as string) ?? '', 400),
    development_angle: (row.development_angle as string | null) ?? null,
    cluster_idea_ids: (row.cluster_idea_ids as string[]) ?? [],
    created_at: row.created_at as string,
  }))
}

export function mergeUniqueById<T extends { id: string }>(primary: T[], secondary: T[]): T[] {
  const seen = new Set<string>()
  const merged: T[] = []

  for (const item of [...primary, ...secondary]) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    merged.push(item)
  }

  return merged
}

export function mergeAgentOutputs(
  primary: Array<{ idea_id: string; agent_type: string; created_at: string } & Record<string, unknown>>,
  secondary: typeof primary
): typeof primary {
  const seen = new Set<string>()
  const merged: typeof primary = []

  for (const item of [...primary, ...secondary]) {
    const key = `${item.idea_id}:${item.agent_type}:${item.created_at}`
    if (seen.has(key)) continue
    seen.add(key)
    merged.push(item)
  }

  return merged
}
