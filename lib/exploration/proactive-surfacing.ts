import type { SupabaseClient } from '@supabase/supabase-js'
import type { SessionState, SurfacingNudge } from '@/app/agents/explorer-types'
import { normalizeSessionState } from '@/app/agents/explorer-engagement'
import {
  PROJECT_DORMANT_MS,
  projectTextSimilarity,
  type ExplorationProject,
} from '@/lib/exploration/projects'

export const SURFACING_NUDGE_TTL_TURNS = 4
export const MAX_SURFACING_NUDGES = 3

const SESSION_FRESH_MS = 24 * 60 * 60 * 1000
const SESSION_DORMANT_MS = 3 * 24 * 60 * 60 * 1000
const GRAPH_DORMANT_MS = 7 * 24 * 60 * 60 * 1000
const MIN_THREAD_RELEVANCE = 0.26
const MIN_PROJECT_RELEVANCE = 0.25

type ScanParams = {
  supabase: SupabaseClient
  userId: string
  sessionId: string
  projectId: string | null
  ideaId: string | null
  state: SessionState
  message: string
  retrievedIdeaIds: string[]
  turnNumber: number
}

type OtherSessionRow = {
  id: string
  entry_angle: string
  session_summary: string | null
  state: SessionState | null
  updated_at: string
  project_id: string | null
  idea_id: string | null
}

function truncate(text: string, max: number): string {
  const trimmed = text.trim().replace(/\s+/g, ' ')
  if (trimmed.length <= max) return trimmed
  const slice = trimmed.slice(0, max)
  const lastSpace = slice.lastIndexOf(' ')
  const base = lastSpace > max * 0.55 ? slice.slice(0, lastSpace) : slice
  return `${base}…`
}

function formatIdleDate(iso: string): string {
  return iso.slice(0, 10)
}

function buildTopicSignals(state: SessionState, message: string): string[] {
  const signals: string[] = []

  const focus = state.current_focus?.trim()
  if (focus) signals.push(focus)

  for (const topic of Object.keys(state.topics_circled ?? {})) {
    if (topic.trim()) signals.push(topic.trim())
  }

  for (const thread of state.abandoned_threads ?? []) {
    if (!thread.inline_used && thread.topic?.trim()) {
      signals.push(thread.topic.trim())
    }
  }

  const trimmedMessage = message.trim()
  if (trimmedMessage) signals.push(trimmedMessage)

  return signals
}

function maxRelevance(signals: string[], text: string): number {
  if (!text.trim() || !signals.length) return 0

  let best = 0
  for (const signal of signals) {
    best = Math.max(best, projectTextSimilarity(signal, text))
  }
  return best
}

function nudgeKey(nudge: SurfacingNudge): string {
  if (nudge.source_session_id) return `${nudge.kind}:session:${nudge.source_session_id}`
  if (nudge.source_project_id) return `${nudge.kind}:project:${nudge.source_project_id}`
  if (nudge.source_idea_id) return `${nudge.kind}:idea:${nudge.source_idea_id}`
  return `${nudge.kind}:${nudge.hint.slice(0, 48)}`
}

export function pruneSurfacingNudges(
  nudges: SurfacingNudge[] | undefined,
  turnNumber: number
): SurfacingNudge[] {
  if (!nudges?.length) return []
  return nudges.filter((nudge) => turnNumber <= nudge.expires_after_turn)
}

export function mergeSurfacingNudges(
  existing: SurfacingNudge[] | undefined,
  fresh: SurfacingNudge[],
  turnNumber: number
): SurfacingNudge[] {
  const byKey = new Map<string, SurfacingNudge>()

  for (const nudge of pruneSurfacingNudges(existing, turnNumber)) {
    byKey.set(nudgeKey(nudge), nudge)
  }

  for (const nudge of fresh) {
    const key = nudgeKey(nudge)
    const prev = byKey.get(key)
    if (!prev || nudge.relevance > prev.relevance) {
      byKey.set(key, nudge)
    }
  }

  return [...byKey.values()]
    .sort((a, b) => b.relevance - a.relevance)
    .slice(0, MAX_SURFACING_NUDGES)
}

export function serializeSurfacingBrief(
  nudges: SurfacingNudge[] | undefined,
  turnNumber: number
): string | null {
  const active = pruneSurfacingNudges(nudges, turnNumber)
  if (!active.length) return null

  const lines = [
    'PROACTIVE SIGNALS (background only — mention only if directly load-bearing for this turn; never open with these):',
  ]

  for (const nudge of active) {
    lines.push(`- ${nudge.hint}`)
  }

  lines.push(
    'Weave naturally if relevant — do not announce that you are surfacing dormant work.'
  )

  return lines.join('\n')
}

function makeNudge(
  params: Omit<SurfacingNudge, 'created_at_turn' | 'expires_after_turn'> & {
    turnNumber: number
  }
): SurfacingNudge {
  const { turnNumber, ...rest } = params
  return {
    ...rest,
    created_at_turn: turnNumber,
    expires_after_turn: turnNumber + SURFACING_NUDGE_TTL_TURNS,
  }
}

function collectSessionCandidates(session: OtherSessionRow): string[] {
  const normalized = normalizeSessionState(session.state)
  const candidates: string[] = []

  if (session.entry_angle?.trim()) candidates.push(session.entry_angle.trim())
  if (session.session_summary?.trim()) candidates.push(session.session_summary.trim())

  for (const thread of normalized.abandoned_threads) {
    if (!thread.inline_used && thread.topic?.trim()) {
      candidates.push(thread.topic.trim())
    }
  }

  for (const contradiction of normalized.contradictions_flagged) {
    if (contradiction.trim()) candidates.push(contradiction.trim())
  }

  const lastQ = normalized.last_explorer_question?.trim()
  if (lastQ && normalized.explorer_question_ignored_count >= 1) {
    candidates.push(lastQ)
  }

  return candidates
}

async function scanDormantThreads(
  params: ScanParams,
  signals: string[],
  nowMs: number
): Promise<SurfacingNudge[]> {
  const { supabase, userId, sessionId, projectId, turnNumber } = params

  const { data } = await supabase
    .from('exploration_sessions')
    .select('id, entry_angle, session_summary, state, updated_at, project_id, idea_id')
    .eq('user_id', userId)
    .neq('id', sessionId)
    .order('updated_at', { ascending: false })
    .limit(30)

  const nudges: SurfacingNudge[] = []

  for (const row of (data as OtherSessionRow[] | null) ?? []) {
    if (projectId && row.project_id === projectId) continue

    const idleMs = nowMs - new Date(row.updated_at).getTime()
    if (idleMs < SESSION_DORMANT_MS) continue

    let bestScore = 0
    let bestText = ''

    for (const candidate of collectSessionCandidates(row)) {
      const score = maxRelevance(signals, candidate)
      if (score > bestScore) {
        bestScore = score
        bestText = candidate
      }
    }

    if (bestScore < MIN_THREAD_RELEVANCE || !bestText) continue

    nudges.push(
      makeNudge({
        kind: 'dormant_thread',
        relevance: bestScore,
        turnNumber,
        source_session_id: row.id,
        hint: `Dormant thread in "${truncate(row.entry_angle, 80)}" (last active ${formatIdleDate(row.updated_at)}): ${truncate(bestText, 160)}`,
      })
    )
  }

  return nudges
}

async function scanDormantProjects(
  params: ScanParams,
  signals: string[],
  nowMs: number
): Promise<SurfacingNudge[]> {
  const { supabase, userId, projectId, turnNumber } = params

  const { data } = await supabase
    .from('exploration_projects')
    .select('id, title, thesis, open_questions, last_activity_at, status')
    .eq('user_id', userId)
    .order('last_activity_at', { ascending: false })
    .limit(25)

  const nudges: SurfacingNudge[] = []

  for (const row of (data as ExplorationProject[] | null) ?? []) {
    if (projectId && row.id === projectId) continue

    const idleMs = nowMs - new Date(row.last_activity_at).getTime()
    if (idleMs < SESSION_FRESH_MS) continue
    if (idleMs < PROJECT_DORMANT_MS && row.status !== 'dormant') continue
    if (!row.open_questions?.length && !row.thesis?.trim()) continue

    let bestScore = 0
    let bestText = ''

    const candidates = [
      row.title,
      row.thesis ?? '',
      ...(row.open_questions ?? []),
    ].filter(Boolean)

    for (const candidate of candidates) {
      const score = maxRelevance(signals, candidate)
      if (score > bestScore) {
        bestScore = score
        bestText = candidate
      }
    }

    if (bestScore < MIN_PROJECT_RELEVANCE || !bestText) continue

    nudges.push(
      makeNudge({
        kind: 'dormant_project',
        relevance: bestScore,
        turnNumber,
        source_project_id: row.id,
        hint: `Dormant project "${truncate(row.title, 80)}" (last active ${formatIdleDate(row.last_activity_at)}): ${truncate(bestText, 160)}`,
      })
    )
  }

  return nudges
}

async function scanGraphCollisions(
  params: ScanParams,
  nowMs: number
): Promise<SurfacingNudge[]> {
  const { supabase, userId, sessionId, ideaId, retrievedIdeaIds, turnNumber } = params

  const seedIds = [
    ...new Set([...(retrievedIdeaIds ?? []), ...(ideaId ? [ideaId] : [])]),
  ]
  if (!seedIds.length) return []

  const nudges: SurfacingNudge[] = []
  const seenSessionIds = new Set<string>()

  const { data: sameIdeaSessions } = await supabase
    .from('exploration_sessions')
    .select('id, entry_angle, idea_id, updated_at')
    .eq('user_id', userId)
    .neq('id', sessionId)
    .in('idea_id', seedIds)
    .order('updated_at', { ascending: false })
    .limit(8)

  for (const row of sameIdeaSessions ?? []) {
    const idleMs = nowMs - new Date(row.updated_at as string).getTime()
    if (idleMs < GRAPH_DORMANT_MS) continue

    seenSessionIds.add(row.id as string)
    nudges.push(
      makeNudge({
        kind: 'graph_link',
        relevance: 0.72,
        turnNumber,
        source_session_id: row.id as string,
        source_idea_id: row.idea_id as string,
        hint: `Prior session "${truncate(row.entry_angle as string, 80)}" (${formatIdleDate(row.updated_at as string)}) worked the same idea — may connect to this thread.`,
      })
    )
  }

  const edgeFilters = seedIds.flatMap((id) => [
    `source_idea_id.eq.${id}`,
    `target_idea_id.eq.${id}`,
  ])

  const { data: edges } = await supabase
    .from('knowledge_graph_edges')
    .select('source_idea_id, target_idea_id, strength_score')
    .eq('user_id', userId)
    .is('archived_at', null)
    .or(edgeFilters.join(','))
    .order('strength_score', { ascending: false })
    .limit(20)

  const neighborIds = new Set<string>()
  for (const edge of edges ?? []) {
    const sourceId = edge.source_idea_id as string
    const targetId = edge.target_idea_id as string
    if (!seedIds.includes(sourceId)) neighborIds.add(sourceId)
    if (!seedIds.includes(targetId)) neighborIds.add(targetId)
  }

  if (!neighborIds.size) return nudges

  const { data: neighborSessions } = await supabase
    .from('exploration_sessions')
    .select('id, entry_angle, idea_id, updated_at')
    .eq('user_id', userId)
    .neq('id', sessionId)
    .in('idea_id', [...neighborIds])
    .order('updated_at', { ascending: false })
    .limit(8)

  for (const row of neighborSessions ?? []) {
    if (seenSessionIds.has(row.id as string)) continue

    const idleMs = nowMs - new Date(row.updated_at as string).getTime()
    if (idleMs < GRAPH_DORMANT_MS) continue

    seenSessionIds.add(row.id as string)
    nudges.push(
      makeNudge({
        kind: 'graph_link',
        relevance: 0.58,
        turnNumber,
        source_session_id: row.id as string,
        source_idea_id: row.idea_id as string,
        hint: `Graph-adjacent prior session "${truncate(row.entry_angle as string, 80)}" (${formatIdleDate(row.updated_at as string)}) may overlap with ideas in this thread.`,
      })
    )
  }

  return nudges
}

/** Scan for dormant threads, projects, and graph collisions after a completed turn. */
export async function scanProactiveSurfacing(params: ScanParams): Promise<SurfacingNudge[]> {
  const signals = buildTopicSignals(params.state, params.message)
  if (!signals.length) return []

  const nowMs = Date.now()

  try {
    const [threads, projects, graph] = await Promise.all([
      scanDormantThreads(params, signals, nowMs),
      scanDormantProjects(params, signals, nowMs),
      scanGraphCollisions(params, nowMs),
    ])

    return [...threads, ...projects, ...graph]
      .sort((a, b) => b.relevance - a.relevance)
      .slice(0, MAX_SURFACING_NUDGES)
  } catch (error) {
    console.error('[proactive-surfacing] scan failed:', error)
    return []
  }
}
