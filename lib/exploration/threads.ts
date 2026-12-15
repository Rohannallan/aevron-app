import type { ExtractionOutput, SessionState } from '@/app/agents/explorer-types'

export const THREAD_IDLE_PAUSED_MS = 7 * 24 * 60 * 60 * 1000

export type ThreadSessionSource = {
  id: string
  entry_angle: string
  entry_type: string
  idea_id: string | null
  turn_count: number
  started_at: string
  updated_at: string
  ended_at: string | null
  status: string
  session_summary: string | null
  state: SessionState | null
  extraction_output: ExtractionOutput | null
  last_user_message?: string | null
  last_activity_at?: string | null
}

export type ExplorationThreadStatus = 'active' | 'paused' | 'continue'

export type ExplorationThread = {
  id: string
  title: string
  lastBeat: string | null
  openTension: string | null
  status: ExplorationThreadStatus
  primarySessionId: string
  continuationSessionId: string
  exchangeCount: number
  lastActivityAt: string
  ideaId: string | null
  entryAngle: string
  sessionIds: string[]
}

export function normalizeEntryAngle(entryAngle: string): string {
  return entryAngle.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function threadKeyForSession(session: Pick<ThreadSessionSource, 'idea_id' | 'entry_angle'>): string {
  if (session.idea_id) return `idea:${session.idea_id}`
  return `angle:${normalizeEntryAngle(session.entry_angle)}`
}

function truncate(text: string, max: number): string {
  const trimmed = text.trim()
  if (trimmed.length <= max) return trimmed
  const slice = trimmed.slice(0, max)
  const lastSpace = slice.lastIndexOf(' ')
  const base = lastSpace > max * 0.55 ? slice.slice(0, lastSpace) : slice
  return `${base}…`
}

function sessionActivityAt(session: ThreadSessionSource): string {
  return session.last_activity_at ?? session.updated_at ?? session.started_at
}

function pickPrimarySession(sessions: ThreadSessionSource[]): ThreadSessionSource {
  const active = sessions.filter((s) => s.status === 'active')
  const pool = active.length > 0 ? active : sessions

  return [...pool].sort((a, b) => {
    const turnDiff = b.turn_count - a.turn_count
    if (turnDiff !== 0) return turnDiff
    return new Date(sessionActivityAt(b)).getTime() - new Date(sessionActivityAt(a)).getTime()
  })[0]
}

function pickContinuationSession(sessions: ThreadSessionSource[]): ThreadSessionSource {
  return [...sessions].sort(
    (a, b) => new Date(sessionActivityAt(b)).getTime() - new Date(sessionActivityAt(a)).getTime()
  )[0]
}

function deriveThreadTitle(sessions: ThreadSessionSource[]): string {
  const sorted = [...sessions].sort(
    (a, b) => new Date(sessionActivityAt(b)).getTime() - new Date(sessionActivityAt(a)).getTime()
  )

  for (const session of sorted) {
    const thesis = session.extraction_output?.session_thesis?.trim()
    if (thesis) return truncate(thesis, 120)
  }

  for (const session of sorted) {
    const summary = session.session_summary?.trim()
    if (summary) return truncate(summary, 120)
  }

  for (const session of sorted) {
    const lastUser = session.last_user_message?.trim()
    if (lastUser) return truncate(lastUser, 120)
  }

  const fallback = sorted[0]?.entry_angle?.trim()
  return fallback ? truncate(fallback, 120) : 'Exploration'
}

function deriveLastBeat(sessions: ThreadSessionSource[], primary: ThreadSessionSource): string | null {
  const sorted = [...sessions].sort(
    (a, b) => new Date(sessionActivityAt(b)).getTime() - new Date(sessionActivityAt(a)).getTime()
  )

  for (const session of sorted) {
    const lastUser = session.last_user_message?.trim()
    if (lastUser) return truncate(lastUser, 160)
  }

  const explorerQ = primary.state?.last_explorer_question?.trim()
  if (explorerQ) return truncate(explorerQ, 160)

  return null
}

function deriveOpenTension(primary: ThreadSessionSource): string | null {
  const flagged = primary.state?.contradictions_flagged ?? []
  const last = flagged[flagged.length - 1]?.trim()
  return last ? truncate(last, 140) : null
}

function deriveThreadStatus(
  sessions: ThreadSessionSource[],
  primary: ThreadSessionSource,
  nowMs: number = Date.now()
): ExplorationThreadStatus | null {
  const hasThreadContent = sessions.some(
    (s) =>
      s.turn_count > 0 ||
      Boolean(s.session_summary?.trim()) ||
      Boolean(s.last_user_message?.trim())
  )
  if (!hasThreadContent) return null

  const lastActivity = sessions.reduce((latest, session) => {
    const at = sessionActivityAt(session)
    return new Date(at).getTime() > new Date(latest).getTime() ? at : latest
  }, sessionActivityAt(primary))

  const hasActiveSession = sessions.some(
    (s) => s.status === 'active' || s.status === 'ending'
  )

  if (hasActiveSession) {
    const idleMs = nowMs - new Date(lastActivity).getTime()
    return idleMs > THREAD_IDLE_PAUSED_MS ? 'paused' : 'active'
  }

  const continuable = sessions.some(
    (s) =>
      s.status === 'completed' ||
      s.status === 'abandoned' ||
      Boolean(s.session_summary?.trim()) ||
      Boolean(s.extraction_output?.session_thesis?.trim())
  )

  return continuable ? 'continue' : null
}

/** Generic "continue that thread" style input — not a real topic; resolve to an existing thread. */
export function isVagueThreadContinuationRequest(entryAngle: string): boolean {
  const text = entryAngle.trim()
  if (!text) return false

  const normalized = normalizeEntryAngle(text)
  const wordCount = text.split(/\s+/).filter(Boolean).length

  if (wordCount > 14 && !/^(continue|pick up|resume|where were)/i.test(text)) {
    return false
  }

  const vaguePatterns = [
    /^continue (that |the )?thread$/,
    /^continue (where|from) (we |i )?left off$/,
    /^pick up where (we |i )?left off$/,
    /^resume (that |the )?(thread|session|conversation)$/,
    /^where (were|was) we$/,
    /^let'?s continue$/,
    /^back to (that |the )?thread$/,
    /^that thread$/,
  ]

  return vaguePatterns.some((pattern) => pattern.test(normalized))
}

export function pickThreadForVagueContinuation(
  threads: ExplorationThread[]
): ExplorationThread | null {
  if (!threads.length) return null
  return (
    threads.find((t) => t.status === 'active') ??
    threads.find((t) => t.status === 'paused') ??
    threads[0]
  )
}

export function buildExplorationThreads(
  sessions: ThreadSessionSource[],
  nowMs: number = Date.now()
): ExplorationThread[] {
  const groups = new Map<string, ThreadSessionSource[]>()

  for (const session of sessions) {
    if (
      session.status !== 'active' &&
      session.status !== 'ending' &&
      session.status !== 'completed' &&
      session.status !== 'abandoned'
    ) {
      continue
    }
    const key = threadKeyForSession(session)
    const bucket = groups.get(key) ?? []
    bucket.push(session)
    groups.set(key, bucket)
  }

  const threads: ExplorationThread[] = []

  for (const [id, grouped] of groups) {
    const primary = pickPrimarySession(grouped)
    const status = deriveThreadStatus(grouped, primary, nowMs)
    if (!status) continue

    const continuation = pickContinuationSession(grouped)
    const exchangeCount = grouped.reduce((sum, s) => sum + s.turn_count, 0)
    const lastActivityAt = grouped.reduce((latest, session) => {
      const at = sessionActivityAt(session)
      return new Date(at).getTime() > new Date(latest).getTime() ? at : latest
    }, sessionActivityAt(primary))

    threads.push({
      id,
      title: deriveThreadTitle(grouped),
      lastBeat: deriveLastBeat(grouped, primary),
      openTension: deriveOpenTension(primary),
      status,
      primarySessionId: primary.id,
      continuationSessionId: continuation.id,
      exchangeCount,
      lastActivityAt,
      ideaId: primary.idea_id,
      entryAngle: primary.entry_angle,
      sessionIds: grouped.map((s) => s.id),
    })
  }

  threads.sort(
    (a, b) => new Date(b.lastActivityAt).getTime() - new Date(a.lastActivityAt).getTime()
  )

  return threads
}

export function partitionExplorationThreads(threads: ExplorationThread[]): {
  active: ExplorationThread[]
  paused: ExplorationThread[]
  continue: ExplorationThread[]
} {
  return {
    active: threads.filter((t) => t.status === 'active'),
    paused: threads.filter((t) => t.status === 'paused'),
    continue: threads.filter((t) => t.status === 'continue'),
  }
}

export function excludeThreadForSession(
  threads: ExplorationThread[],
  sessionId: string | null | undefined
): ExplorationThread[] {
  if (!sessionId) return threads
  return threads.filter((thread) => !thread.sessionIds.includes(sessionId))
}

export type ThreadMergeDecision =
  | { action: 'open'; sessionId: string }
  | { action: 'continue'; previousSessionId: string; entryAngle: string; ideaId: string | null }
  | { action: 'create' }

export function resolveThreadMerge(
  entryAngle: string,
  ideaId: string | null,
  sessions: ThreadSessionSource[],
  options?: { forceContinuation?: boolean; previousSessionId?: string | null }
): ThreadMergeDecision {
  if (options?.forceContinuation && options.previousSessionId) {
    return { action: 'continue', previousSessionId: options.previousSessionId, entryAngle, ideaId }
  }

  if (isVagueThreadContinuationRequest(entryAngle)) {
    const threads = buildExplorationThreads(sessions)
    const thread = pickThreadForVagueContinuation(threads)
    if (thread) {
      if (thread.status === 'active' || thread.status === 'paused') {
        return { action: 'open', sessionId: thread.primarySessionId }
      }
      return {
        action: 'continue',
        previousSessionId: thread.continuationSessionId,
        entryAngle: thread.entryAngle,
        ideaId: thread.ideaId,
      }
    }
  }

  const key = ideaId ? `idea:${ideaId}` : `angle:${normalizeEntryAngle(entryAngle)}`
  const grouped = sessions.filter((s) => threadKeyForSession(s) === key)
  if (!grouped.length) return { action: 'create' }

  const threads = buildExplorationThreads(grouped)
  const thread = threads[0]
  if (!thread) return { action: 'create' }

  if (thread.status === 'active' || thread.status === 'paused') {
    return { action: 'open', sessionId: thread.primarySessionId }
  }

  return {
    action: 'continue',
    previousSessionId: thread.continuationSessionId,
    entryAngle: thread.entryAngle,
    ideaId: thread.ideaId,
  }
}
