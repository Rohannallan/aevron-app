import type { SupabaseClient } from '@supabase/supabase-js'
import {
  fetchIdeasSince,
  fetchNewConnectionsSince,
} from '@/lib/exploration/universal-context/recency'
import { summariseDevelopment } from '@/lib/exploration/universal-context/cross-feature'
import { summariseAgentOutput } from '@/lib/exploration/universal-context/named-lookup'
import type {
  AgentOutputMatch,
  DevelopmentMatch,
  SynthesisMatch,
} from '@/lib/exploration/universal-context/types'

export const MIN_ABSENCE_MS = 4 * 60 * 60 * 1000
export const AMBIENT_INJECTION_TTL_TURNS = 3

export type AmbientDigestProjectDelta = {
  id: string
  title: string
  status: string
  summary: string | null
  openQuestions: string[]
  lastActivityAt: string
}

export type AmbientDigestSessionDelta = {
  id: string
  entryAngle: string
  turnCount: number
  updatedAt: string
}

export type AmbientDigest = {
  sinceIso: string
  builtAt: string
  newCaptures: Array<{ content: string; createdAt: string }>
  newConnections: Array<{ source: string; target: string; insight: string | null }>
  projectDeltas: AmbientDigestProjectDelta[]
  sessionDeltas: AmbientDigestSessionDelta[]
  developments: DevelopmentMatch[]
  syntheses: SynthesisMatch[]
  agentOutputs: AgentOutputMatch[]
}

type UserSessionAmbientRow = {
  last_visited_at: string
  previous_visited_at: string | null
  ambient_digest: AmbientDigest | null
  ambient_digest_since: string | null
  ambient_digest_built_at: string | null
}

function truncate(text: string, max: number): string {
  const trimmed = text.trim().replace(/\s+/g, ' ')
  if (trimmed.length <= max) return trimmed
  const slice = trimmed.slice(0, max)
  const lastSpace = slice.lastIndexOf(' ')
  const base = lastSpace > max * 0.55 ? slice.slice(0, lastSpace) : slice
  return `${base}…`
}

function isDigestEmpty(digest: AmbientDigest): boolean {
  return (
    digest.newCaptures.length === 0 &&
    digest.newConnections.length === 0 &&
    digest.projectDeltas.length === 0 &&
    digest.sessionDeltas.length === 0 &&
    digest.developments.length === 0 &&
    digest.syntheses.length === 0 &&
    digest.agentOutputs.length === 0
  )
}

async function fetchProjectsSince(
  supabase: SupabaseClient,
  userId: string,
  sinceIso: string,
  limit = 4
): Promise<AmbientDigestProjectDelta[]> {
  const { data } = await supabase
    .from('exploration_projects')
    .select('id, title, summary, open_questions, status, last_activity_at')
    .eq('user_id', userId)
    .gt('last_activity_at', sinceIso)
    .order('last_activity_at', { ascending: false })
    .limit(limit)

  return (data ?? []).map((row) => ({
    id: row.id as string,
    title: row.title as string,
    status: row.status as string,
    summary: (row.summary as string | null) ?? null,
    openQuestions: ((row.open_questions as string[] | null) ?? []).slice(0, 4),
    lastActivityAt: row.last_activity_at as string,
  }))
}

async function fetchSessionsSince(
  supabase: SupabaseClient,
  userId: string,
  sinceIso: string,
  limit = 4
): Promise<AmbientDigestSessionDelta[]> {
  const { data } = await supabase
    .from('exploration_sessions')
    .select('id, entry_angle, turn_count, updated_at')
    .eq('user_id', userId)
    .gt('updated_at', sinceIso)
    .order('updated_at', { ascending: false })
    .limit(limit)

  return (data ?? []).map((row) => ({
    id: row.id as string,
    entryAngle: row.entry_angle as string,
    turnCount: (row.turn_count as number) ?? 0,
    updatedAt: row.updated_at as string,
  }))
}

async function fetchDevelopmentsSince(
  supabase: SupabaseClient,
  userId: string,
  sinceIso: string,
  limit = 3
): Promise<DevelopmentMatch[]> {
  const { data: rows } = await supabase
    .from('developments')
    .select(
      'id, idea_id, opening_paragraph, suggested_angles, questions_to_explore, development_mode, generated_at'
    )
    .eq('user_id', userId)
    .eq('is_latest', true)
    .gt('generated_at', sinceIso)
    .order('generated_at', { ascending: false })
    .limit(limit)

  if (!rows?.length) return []

  const ideaIds = [...new Set(rows.map((row) => row.idea_id as string))]
  const { data: ideas } = await supabase
    .from('ideas')
    .select('id, raw_content')
    .in('id', ideaIds)
    .eq('user_id', userId)

  const contentById = new Map(
    (ideas ?? []).map((row) => [row.id as string, row.raw_content as string])
  )

  return rows.map((row) => {
    const summary = summariseDevelopment(row as Record<string, unknown>)

    return {
      id: row.id as string,
      idea_id: row.idea_id as string,
      idea_content: contentById.get(row.idea_id as string) ?? 'Idea',
      summary,
      development_mode: (row.development_mode as string | null) ?? null,
      created_at: (row.generated_at as string) ?? new Date().toISOString(),
    }
  })
}

async function fetchSynthesesSince(
  supabase: SupabaseClient,
  userId: string,
  sinceIso: string,
  limit = 2
): Promise<SynthesisMatch[]> {
  const { data: rows } = await supabase
    .from('syntheses')
    .select('id, title, hidden_thesis, development_angle, cluster_idea_ids, created_at')
    .eq('user_id', userId)
    .eq('status', 'complete')
    .gt('created_at', sinceIso)
    .order('created_at', { ascending: false })
    .limit(limit)

  return (rows ?? []).map((row) => ({
    id: row.id as string,
    title: (row.title as string | null) ?? null,
    hidden_thesis: (row.hidden_thesis as string) ?? '',
    development_angle: (row.development_angle as string | null) ?? null,
    cluster_idea_ids: (row.cluster_idea_ids as string[]) ?? [],
    created_at: row.created_at as string,
  }))
}

async function fetchAgentOutputsSince(
  supabase: SupabaseClient,
  userId: string,
  sinceIso: string,
  limit = 2
): Promise<AgentOutputMatch[]> {
  const { data: rows } = await supabase
    .from('idea_progressions')
    .select('idea_id, agent_type, output, created_at')
    .eq('user_id', userId)
    .gt('created_at', sinceIso)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (!rows?.length) return []

  const ideaIds = [...new Set(rows.map((row) => row.idea_id as string))]
  const { data: ideas } = await supabase
    .from('ideas')
    .select('id, raw_content')
    .in('id', ideaIds)
    .eq('user_id', userId)

  const contentById = new Map(
    (ideas ?? []).map((row) => [row.id as string, row.raw_content as string])
  )

  return rows.map((row) => ({
    idea_id: row.idea_id as string,
    idea_content: contentById.get(row.idea_id as string) ?? 'Idea',
    agent_type: row.agent_type as string,
    summary: summariseAgentOutput(
      row.agent_type as string,
      (row.output ?? {}) as Record<string, unknown>
    ),
    created_at: row.created_at as string,
  }))
}

/** Build a full cross-feature digest for everything that changed since `sinceIso`. */
export async function buildAmbientDigest(
  supabase: SupabaseClient,
  userId: string,
  sinceIso: string
): Promise<AmbientDigest> {
  const [
    newCaptures,
    newConnections,
    projectDeltas,
    sessionDeltas,
    developments,
    syntheses,
    agentOutputs,
  ] = await Promise.all([
    fetchIdeasSince(supabase, userId, sinceIso, 6),
    fetchNewConnectionsSince(supabase, userId, sinceIso, 5),
    fetchProjectsSince(supabase, userId, sinceIso),
    fetchSessionsSince(supabase, userId, sinceIso),
    fetchDevelopmentsSince(supabase, userId, sinceIso),
    fetchSynthesesSince(supabase, userId, sinceIso),
    fetchAgentOutputsSince(supabase, userId, sinceIso),
  ])

  return {
    sinceIso,
    builtAt: new Date().toISOString(),
    newCaptures: newCaptures.map((idea) => ({
      content: idea.content,
      createdAt: idea.created_at,
    })),
    newConnections,
    projectDeltas,
    sessionDeltas,
    developments,
    syntheses,
    agentOutputs,
  }
}

export function serializeAmbientDigest(digest: AmbientDigest): string | null {
  if (isDigestEmpty(digest)) return null

  const lines = [
    'WHILE YOU WERE AWAY (background only — weave in only when load-bearing for this turn; never open with a recap):',
  ]

  if (digest.newCaptures.length) {
    lines.push('', 'New captures:')
    for (const capture of digest.newCaptures) {
      lines.push(`- "${truncate(capture.content, 140)}" (${capture.createdAt.slice(0, 10)})`)
    }
  }

  if (digest.newConnections.length) {
    lines.push('', 'New graph connections:')
    for (const edge of digest.newConnections) {
      lines.push(
        `- ${truncate(edge.source, 60)} ↔ ${truncate(edge.target, 60)}${edge.insight ? ` — ${truncate(edge.insight, 100)}` : ''}`
      )
    }
  }

  if (digest.projectDeltas.length) {
    lines.push('', 'Project movement:')
    for (const project of digest.projectDeltas) {
      lines.push(
        `- "${truncate(project.title, 80)}" (${project.status}, ${project.lastActivityAt.slice(0, 10)})`
      )
      if (project.summary?.trim()) {
        lines.push(`  ${truncate(project.summary, 180)}`)
      }
      for (const question of project.openQuestions.slice(0, 2)) {
        lines.push(`  Open: ${truncate(question, 140)}`)
      }
    }
  }

  if (digest.sessionDeltas.length) {
    lines.push('', 'Exploration sessions touched:')
    for (const session of digest.sessionDeltas) {
      lines.push(
        `- "${truncate(session.entryAngle, 80)}" (${session.turnCount} exchanges, ${session.updatedAt.slice(0, 10)})`
      )
    }
  }

  if (digest.developments.length) {
    lines.push('', 'New developments:')
    for (const dev of digest.developments) {
      lines.push(
        `- on "${truncate(dev.idea_content, 100)}" (${dev.created_at.slice(0, 10)}): ${truncate(dev.summary, 160)}`
      )
    }
  }

  if (digest.syntheses.length) {
    lines.push('', 'New syntheses:')
    for (const synthesis of digest.syntheses) {
      lines.push(
        `- ${synthesis.title ?? 'Hidden thesis'} (${synthesis.created_at.slice(0, 10)}): ${truncate(synthesis.hidden_thesis, 160)}`
      )
    }
  }

  if (digest.agentOutputs.length) {
    lines.push('', 'New agent outputs:')
    for (const output of digest.agentOutputs) {
      lines.push(
        `- ${output.agent_type} on "${truncate(output.idea_content, 100)}" (${output.created_at.slice(0, 10)}): ${output.summary}`
      )
    }
  }

  lines.push(
    '',
    'Do not announce this digest. Surface individual items only when the current turn makes them relevant.'
  )

  return lines.join('\n')
}

export function summarizeAmbientDigest(digest: AmbientDigest): string | null {
  if (isDigestEmpty(digest)) return null

  const parts: string[] = []
  if (digest.newCaptures.length) {
    parts.push(
      `${digest.newCaptures.length} new ${digest.newCaptures.length === 1 ? 'capture' : 'captures'}`
    )
  }
  if (digest.newConnections.length) {
    parts.push(
      `${digest.newConnections.length} new ${digest.newConnections.length === 1 ? 'connection' : 'connections'}`
    )
  }
  if (digest.projectDeltas.length) {
    parts.push(
      `${digest.projectDeltas.length} ${digest.projectDeltas.length === 1 ? 'project' : 'projects'} moved`
    )
  }
  if (digest.developments.length) {
    parts.push(
      `${digest.developments.length} ${digest.developments.length === 1 ? 'development' : 'developments'}`
    )
  }
  if (digest.syntheses.length) {
    parts.push(
      `${digest.syntheses.length} ${digest.syntheses.length === 1 ? 'synthesis' : 'syntheses'}`
    )
  }
  if (digest.sessionDeltas.length && parts.length < 3) {
    parts.push(
      `${digest.sessionDeltas.length} ${digest.sessionDeltas.length === 1 ? 'session' : 'sessions'} touched`
    )
  }

  return parts.length ? parts.join(' · ') : null
}

function resolveSinceBoundary(row: UserSessionAmbientRow | null): string | null {
  if (!row) return null
  return row.previous_visited_at ?? row.last_visited_at ?? null
}

async function cacheAmbientDigest(
  supabase: SupabaseClient,
  userId: string,
  digest: AmbientDigest
): Promise<void> {
  await supabase.from('user_sessions').upsert(
    {
      user_id: userId,
      ambient_digest: digest,
      ambient_digest_since: digest.sinceIso,
      ambient_digest_built_at: digest.builtAt,
    },
    { onConflict: 'user_id' }
  )
}

/** Lazy digest for return visits — cached per absence window, injected silently in Explorer. */
export async function resolveAmbientDigest(
  supabase: SupabaseClient,
  userId: string,
  turnNumber?: number
): Promise<{ digest: AmbientDigest | null; injection: string | null; summary: string | null }> {
  const { data: row } = await supabase
    .from('user_sessions')
    .select(
      'last_visited_at, previous_visited_at, ambient_digest, ambient_digest_since, ambient_digest_built_at'
    )
    .eq('user_id', userId)
    .maybeSingle()

  const sessionRow = (row as UserSessionAmbientRow | null) ?? null
  const sinceIso = resolveSinceBoundary(sessionRow)
  if (!sinceIso) {
    return { digest: null, injection: null, summary: null }
  }

  const absenceMs = Date.now() - new Date(sinceIso).getTime()
  if (absenceMs < MIN_ABSENCE_MS) {
    return { digest: null, injection: null, summary: null }
  }

  if (
    sessionRow?.ambient_digest &&
    sessionRow.ambient_digest_since === sinceIso
  ) {
    const digest = sessionRow.ambient_digest
    if (turnNumber != null && turnNumber > AMBIENT_INJECTION_TTL_TURNS) {
      return {
        digest,
        injection: null,
        summary: summarizeAmbientDigest(digest),
      }
    }
    return {
      digest,
      injection: serializeAmbientDigest(digest),
      summary: summarizeAmbientDigest(digest),
    }
  }

  try {
    const digest = await buildAmbientDigest(supabase, userId, sinceIso)
    if (!isDigestEmpty(digest)) {
      await cacheAmbientDigest(supabase, userId, digest)
    }

    if (turnNumber != null && turnNumber > AMBIENT_INJECTION_TTL_TURNS) {
      return {
        digest: isDigestEmpty(digest) ? null : digest,
        injection: null,
        summary: summarizeAmbientDigest(digest),
      }
    }

    return {
      digest: isDigestEmpty(digest) ? null : digest,
      injection: serializeAmbientDigest(digest),
      summary: summarizeAmbientDigest(digest),
    }
  } catch (error) {
    console.error('[ambient-intelligence] resolve failed:', error)
    return { digest: null, injection: null, summary: null }
  }
}
