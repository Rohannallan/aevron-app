import type { SupabaseClient } from '@supabase/supabase-js'
import type { SessionSearchMatch } from '@/lib/exploration/universal-context/types'

function truncate(text: string, max: number): string {
  const trimmed = text.trim()
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max)}…`
}

export async function searchExplorationSessions(
  supabase: SupabaseClient,
  userId: string,
  query: string,
  limit = 5
): Promise<SessionSearchMatch[]> {
  const q = query.trim()
  if (q.length < 2) return []

  const safeQ = q.replace(/[%_]/g, '\\$&')

  const { data: sessionMatches } = await supabase
    .from('exploration_sessions')
    .select('id, entry_angle, session_summary, turn_count, started_at, status')
    .eq('user_id', userId)
    .or(`entry_angle.ilike.%${safeQ}%,session_summary.ilike.%${safeQ}%`)
    .order('updated_at', { ascending: false })
    .limit(limit)

  const results = new Map<string, SessionSearchMatch>()

  for (const row of sessionMatches ?? []) {
    const entryMatch = row.entry_angle?.toLowerCase().includes(q.toLowerCase())
    results.set(row.id, {
      session_id: row.id,
      entry_angle: row.entry_angle,
      session_summary: row.session_summary,
      turn_count: row.turn_count ?? 0,
      started_at: row.started_at,
      status: row.status,
      excerpt: entryMatch
        ? truncate(row.entry_angle, 200)
        : row.session_summary
          ? truncate(row.session_summary, 200)
          : null,
      match_source: entryMatch ? 'entry' : 'summary',
    })
  }

  const { data: messageMatches } = await supabase
    .from('session_messages')
    .select('session_id, content')
    .eq('user_id', userId)
    .ilike('content', `%${safeQ}%`)
    .order('created_at', { ascending: false })
    .limit(12)

  const extraIds = [
    ...new Set(
      (messageMatches ?? [])
        .map((m) => m.session_id as string)
        .filter((id) => !results.has(id))
    ),
  ].slice(0, limit)

  if (extraIds.length > 0) {
    const { data: extraSessions } = await supabase
      .from('exploration_sessions')
      .select('id, entry_angle, session_summary, turn_count, started_at, status')
      .in('id', extraIds)
      .eq('user_id', userId)

    for (const row of extraSessions ?? []) {
      const msg = (messageMatches ?? []).find((m) => m.session_id === row.id)
      results.set(row.id, {
        session_id: row.id,
        entry_angle: row.entry_angle,
        session_summary: row.session_summary,
        turn_count: row.turn_count ?? 0,
        started_at: row.started_at,
        status: row.status,
        excerpt: msg?.content ? truncate(msg.content as string, 240) : null,
        match_source: 'message',
      })
    }
  }

  return [...results.values()].slice(0, limit)
}

export async function fetchSessionTranscriptExcerpt(
  supabase: SupabaseClient,
  sessionId: string,
  maxMessages = 10
): Promise<string | null> {
  return fetchSessionTranscript(supabase, sessionId, {
    maxMessages,
    maxChars: 4_000,
  })
}

/**
 * Load a session transcript for recall.
 * When `full` is true, pulls the entire thread (capped by maxChars for prompt budget).
 */
export async function fetchSessionTranscript(
  supabase: SupabaseClient,
  sessionId: string,
  options?: { maxMessages?: number; maxChars?: number; full?: boolean }
): Promise<string | null> {
  const maxMessages = options?.full ? 200 : (options?.maxMessages ?? 10)
  const maxChars = options?.maxChars ?? (options?.full ? 24_000 : 4_000)

  const { data: messages } = await supabase
    .from('session_messages')
    .select('role, content, turn_number')
    .eq('session_id', sessionId)
    .order('turn_number', { ascending: true })
    .limit(maxMessages)

  if (!messages?.length) return null

  const parts: string[] = []
  let used = 0

  for (let i = 0; i < messages.length; i++) {
    const row = messages[i]
    const label = row.role === 'user' ? 'Thinker' : 'AEVRON'
    const body = (row.content as string).trim()
    const chunk = `[${label}]: ${body}`
    if (used + chunk.length + 2 > maxChars) {
      const remaining = maxChars - used - 2
      if (remaining > 80) {
        parts.push(`${chunk.slice(0, remaining)}…`)
      }
      const leftover = messages.length - i - (remaining > 80 ? 1 : 0)
      if (leftover > 0) {
        parts.push(`[…transcript truncated — ${leftover} later turns not shown…]`)
      }
      break
    }
    parts.push(chunk)
    used += chunk.length + 2
  }

  return parts.join('\n\n')
}

/** Fetch session metadata by ids — used to elevate artifact-linked sessions into recall context. */
export async function fetchSessionsByIds(
  supabase: SupabaseClient,
  userId: string,
  sessionIds: string[]
): Promise<SessionSearchMatch[]> {
  const ids = [...new Set(sessionIds.filter(Boolean))]
  if (!ids.length) return []

  const { data: rows } = await supabase
    .from('exploration_sessions')
    .select('id, entry_angle, session_summary, turn_count, started_at, status')
    .eq('user_id', userId)
    .in('id', ids)

  return (rows ?? []).map((row) => ({
    session_id: row.id as string,
    entry_angle: row.entry_angle as string,
    session_summary: (row.session_summary as string | null) ?? null,
    turn_count: (row.turn_count as number) ?? 0,
    started_at: row.started_at as string,
    status: row.status as string,
    excerpt: null,
    match_source: 'entry' as const,
  }))
}
