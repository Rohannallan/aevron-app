import type { SupabaseClient } from '@supabase/supabase-js'
import type { SessionMessage } from '@/app/agents/explorer-types'

export const RECENT_TURNS_TO_KEEP = 8

/** Page explicitly: PostgREST's row cap must never become a history boundary. */
export async function loadSessionMessageRange(
  sessionId: string,
  supabase: SupabaseClient,
  fromTurn = 1,
  throughTurn?: number
): Promise<SessionMessage[]> {
  const messages: SessionMessage[] = []
  const pageSize = 500
  for (let offset = 0; ; offset += pageSize) {
    let query = supabase.from('session_messages').select('*')
      .eq('session_id', sessionId).gte('turn_number', fromTurn)
      .order('turn_number', { ascending: true })
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1)
    if (throughTurn !== undefined) query = query.lte('turn_number', throughTurn)
    const { data, error } = await query
    if (error) throw new Error(error.message)
    messages.push(...((data ?? []) as SessionMessage[]))
    if (!data || data.length < pageSize) break
  }
  return messages.sort((a, b) => a.turn_number - b.turn_number ||
    (a.role === b.role ? a.created_at.localeCompare(b.created_at) : a.role === 'user' ? -1 : 1))
}

/** Fetch by turn range, never by row count: a row limit can split a turn. */
export async function loadRecentSessionMessages(
  sessionId: string,
  supabase: SupabaseClient,
  coveredThroughTurn?: number
): Promise<SessionMessage[]> {
  const latest = await supabase
    .from('session_messages')
    .select('turn_number')
    .eq('session_id', sessionId)
    .order('turn_number', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (latest.error) throw new Error(latest.error.message)
  if (!latest.data) return []

  const lastTurn = latest.data.turn_number as number
  return loadSessionMessageRange(sessionId, supabase, Math.max(1, Math.min(
      lastTurn - RECENT_TURNS_TO_KEEP + 1,
      coveredThroughTurn === undefined ? lastTurn : coveredThroughTurn + 1
    )), lastTurn)
}
