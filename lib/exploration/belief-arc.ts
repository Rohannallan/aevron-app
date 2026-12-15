import type { SupabaseClient } from '@supabase/supabase-js'
import type { RetrievedIdea } from '@/app/agents/explorer-types'
import type { IdeaRetrievalStats } from '@/lib/exploration/idea-retrieval-stats'
import { fetchIdeasWithContradictionEdges, fetchIdeaRetrievalStats } from '@/lib/exploration/idea-retrieval-stats'
import {
  fetchThinkerContext,
  type PositionShift,
  type ThoughtEvolution,
} from '@/lib/agents/cognitive-map-context'
import { formatRelativeTimeAgo } from '@/lib/exploration/memory-time'

export type BeliefArcBeat = {
  at: number
  label: string
  line: string
}

export type IdeaBeliefArc = {
  ideaId: string
  ideaContent: string
  beats: BeliefArcBeat[]
  hasHistory: boolean
  tensionNote: string | null
}

const MS_PER_DAY = 86400000
const SHIFT_CONFIDENCE_MIN = 0.6

function truncate(text: string, max = 110): string {
  const trimmed = text.trim()
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max - 1)}…`
}

function daysBetween(earlier: number, later: number): number {
  return Math.floor(Math.max(0, later - earlier) / MS_PER_DAY)
}

function beatLabel(iso: string | null | undefined, now: number): string | null {
  if (!iso) return null
  const at = new Date(iso).getTime()
  if (Number.isNaN(at)) return null
  if (daysBetween(at, now) < 1) return 'Today'
  return formatRelativeTimeAgo(iso, now)
}

function pushBeat(beats: BeliefArcBeat[], beat: BeliefArcBeat | null) {
  if (!beat) return
  const duplicate = beats.some(
    (existing) => existing.label === beat.label && existing.line === beat.line
  )
  if (!duplicate) beats.push(beat)
}

export function buildIdeaBeliefArc(params: {
  idea: RetrievedIdea
  createdAt: string | null
  stats: IdeaRetrievalStats | undefined
  retrievalMoments: string[]
  shifts: Array<PositionShift & { sessionStartedAt: string | null }>
  challenged: boolean
  currentMessage: string
  now?: number
}): IdeaBeliefArc {
  const now = params.now ?? Date.now()
  const beats: BeliefArcBeat[] = []

  if (params.createdAt) {
    const at = new Date(params.createdAt).getTime()
    const label = beatLabel(params.createdAt, now)
    if (label && !Number.isNaN(at)) {
      pushBeat(beats, {
        at,
        label,
        line: `You captured: "${truncate(params.idea.content)}"`,
      })
    }
  }

  for (const shift of params.shifts) {
    const at = shift.sessionStartedAt
      ? new Date(shift.sessionStartedAt).getTime()
      : now - MS_PER_DAY
    const label = beatLabel(shift.sessionStartedAt, now) ?? 'Later'
    pushBeat(beats, {
      at: Number.isNaN(at) ? now - MS_PER_DAY : at,
      label,
      line: shift.shift_description,
    })
  }

  const priorMoments = params.retrievalMoments.filter((iso) => {
    if (!params.createdAt) return true
    return iso > params.createdAt
  })

  if (priorMoments.length >= 2) {
    const midpoint = priorMoments[Math.floor(priorMoments.length / 2) - 1] ?? priorMoments[0]
    const at = new Date(midpoint).getTime()
    const label = beatLabel(midpoint, now)
    const returns = params.stats?.count ?? 0
    if (label && returns > 1 && !Number.isNaN(at)) {
      pushBeat(beats, {
        at,
        label,
        line:
          returns === 2
            ? 'You returned to this once before today'
            : `You returned to this ${returns - 1} times before today`,
      })
    }
  }

  const todayAt = now
  pushBeat(beats, {
    at: todayAt,
    label: 'Today',
    line: `Your message: "${truncate(params.currentMessage)}"`,
  })

  beats.sort((a, b) => a.at - b.at)

  const historicalCount = beats.filter((beat) => beat.label !== 'Today').length
  const returns = params.stats?.count ?? 0
  const hasHistory =
    params.shifts.length > 0 ||
    returns >= 3 ||
    (historicalCount >= 2 && daysBetween(beats[0]?.at ?? now, now) >= 30)

  let tensionNote: string | null = null
  if (!params.challenged && returns >= 3) {
    tensionNote = 'This idea has never been challenged in the graph.'
  }

  return {
    ideaId: params.idea.id,
    ideaContent: params.idea.content,
    beats,
    hasHistory,
    tensionNote,
  }
}

export function serializeBeliefArcs(arcs: IdeaBeliefArc[]): string {
  const narratable = arcs.filter((arc) => arc.hasHistory)
  if (!narratable.length) return ''

  const lines: string[] = [
    'BELIEF ARCS — time-ordered history for ideas retrieved this turn',
    'When an arc exists below, open your response by narrating how this thinker\'s position evolved — in your own words, using the beats as facts. Do not open with "I found a related idea" or passive memory labels.',
    'Only use beats listed here. Do not invent dates, returns, or shifts.',
    '',
  ]

  for (const arc of narratable) {
    lines.push(`ARC — "${truncate(arc.ideaContent, 96)}"`)
    for (const beat of arc.beats) {
      lines.push(`${beat.label} — ${beat.line}`)
    }
    if (arc.tensionNote) {
      lines.push(arc.tensionNote)
    }
    lines.push('')
  }

  return lines.join('\n').trimEnd()
}

async function fetchIdeaRetrievalMoments(
  supabase: SupabaseClient,
  userId: string,
  ideaIds: string[]
): Promise<Map<string, string[]>> {
  const moments = new Map<string, string[]>()
  for (const id of ideaIds) moments.set(id, [])
  if (!ideaIds.length) return moments

  const wanted = new Set(ideaIds)
  const { data: rows } = await supabase
    .from('session_messages')
    .select('retrieved_idea_ids, created_at')
    .eq('user_id', userId)
    .eq('role', 'user')
    .order('created_at', { ascending: true })

  for (const row of rows ?? []) {
    const createdAt = row.created_at as string
    for (const id of (row.retrieved_idea_ids as string[] | null) ?? []) {
      if (!wanted.has(id)) continue
      moments.get(id)?.push(createdAt)
    }
  }

  return moments
}

async function fetchSessionStartedAt(
  supabase: SupabaseClient,
  sessionIds: string[]
): Promise<Map<string, string>> {
  const dates = new Map<string, string>()
  if (!sessionIds.length) return dates

  const { data: rows } = await supabase
    .from('exploration_sessions')
    .select('id, started_at')
    .in('id', sessionIds)

  for (const row of rows ?? []) {
    dates.set(row.id as string, row.started_at as string)
  }

  return dates
}

function shiftsForIdea(
  thoughtEvolution: ThoughtEvolution | null | undefined,
  ideaId: string,
  sessionDates: Map<string, string>
): Array<PositionShift & { sessionStartedAt: string | null }> {
  return (thoughtEvolution?.position_shifts ?? [])
    .filter((shift) => shift.idea_id === ideaId && shift.confidence >= SHIFT_CONFIDENCE_MIN)
    .map((shift) => ({
      ...shift,
      sessionStartedAt: sessionDates.get(shift.session_id) ?? null,
    }))
}

export async function buildBeliefArcInjection(
  supabase: SupabaseClient,
  userId: string,
  ideas: RetrievedIdea[],
  currentMessage: string,
  options?: {
    thoughtEvolution?: ThoughtEvolution | null
    priorStats?: Map<string, IdeaRetrievalStats>
    challengedIdeaIds?: Set<string>
  }
): Promise<string> {
  if (!ideas.length) return ''

  const ideaIds = ideas.map((idea) => idea.id)
  const evolution =
    options?.thoughtEvolution ??
    (await fetchThinkerContext(supabase, userId)).thoughtEvolution

  const shiftSessionIds = [
    ...new Set(
      (evolution?.position_shifts ?? [])
        .filter((shift) => ideaIds.includes(shift.idea_id))
        .map((shift) => shift.session_id)
    ),
  ]

  const [{ data: ideaDates }, priorStats, retrievalMoments, sessionDates, challengedIds] =
    await Promise.all([
      supabase.from('ideas').select('id, created_at').in('id', ideaIds),
      options?.priorStats
        ? Promise.resolve(options.priorStats)
        : fetchIdeaRetrievalStats(supabase, userId, ideaIds),
      fetchIdeaRetrievalMoments(supabase, userId, ideaIds),
      fetchSessionStartedAt(supabase, shiftSessionIds),
      options?.challengedIdeaIds
        ? Promise.resolve(options.challengedIdeaIds)
        : fetchIdeasWithContradictionEdges(supabase, userId, ideaIds),
    ])

  const createdAtById = new Map(
    (ideaDates ?? []).map((row) => [row.id as string, row.created_at as string])
  )

  const arcs = ideas.map((idea) =>
    buildIdeaBeliefArc({
      idea,
      createdAt: createdAtById.get(idea.id) ?? null,
      stats: priorStats.get(idea.id),
      retrievalMoments: retrievalMoments.get(idea.id) ?? [],
      shifts: shiftsForIdea(evolution, idea.id, sessionDates),
      challenged: challengedIds.has(idea.id),
      currentMessage,
    })
  )

  return serializeBeliefArcs(arcs)
}
