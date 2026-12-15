import type { SupabaseClient } from '@supabase/supabase-js'
import type { SessionMessage } from '@/app/agents/explorer-types'
import { normalizeSessionState } from '@/app/agents/explorer-engagement'
import { rebuildStateFromMessages } from '@/app/agents/explorer-state'
import { isExplorerConflictCode } from '@/lib/exploration/explorer-sql-errors'

export class SessionMutationConflict extends Error {}

/** Remove the last user+assistant turn pair (for regenerate). Returns the user content removed. */
export async function deleteLastTurnPair(
  supabase: SupabaseClient,
  sessionId: string
): Promise<{ turnNumber: number; userContent: string | null } | null> {
  const { data: lastAssistant, error } = await supabase
    .from('session_messages')
    .select('id, turn_number')
    .eq('session_id', sessionId)
    .eq('role', 'assistant')
    .order('turn_number', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) throw new Error(error.message)
  if (!lastAssistant) return null

  const turnNumber = lastAssistant.turn_number as number

  const { data: userRow, error: userError } = await supabase
    .from('session_messages')
    .select('id, content')
    .eq('session_id', sessionId)
    .eq('turn_number', turnNumber)
    .eq('role', 'user')
    .maybeSingle()

  if (userError) throw new Error(userError.message)
  if (!userRow?.content?.trim()) throw new SessionMutationConflict('The last response has no user message to regenerate.')
  await truncateSessionFromTurn(supabase, sessionId, turnNumber, turnNumber)

  return {
    turnNumber,
    userContent: (userRow?.content as string | undefined) ?? null,
  }
}

/** Remove all messages from a turn number onward (for edit-resend). */
export async function truncateSessionFromTurn(
  supabase: SupabaseClient,
  sessionId: string,
  fromTurn: number,
  expectedLastTurn?: number
): Promise<void> {
  if (!Number.isSafeInteger(fromTurn) || fromTurn < 1) throw new Error('Invalid turn number')
  const snapshot = await supabase.from('exploration_sessions')
    .select('state, updated_at, turn_count').eq('id', sessionId).single()
  if (snapshot.error) throw new Error(snapshot.error.message)
  if (expectedLastTurn != null && snapshot.data.turn_count !== expectedLastTurn) {
    throw new SessionMutationConflict('A newer response arrived. Reload before regenerating.')
  }

  const messages: SessionMessage[] = []
  for (let offset = 0; ; offset += 500) {
    const page = await supabase.from('session_messages').select('*')
      .eq('session_id', sessionId).lt('turn_number', fromTurn)
      .order('turn_number', { ascending: true }).order('id', { ascending: true })
      .range(offset, offset + 499)
    if (page.error) throw new Error(page.error.message)
    messages.push(...(page.data ?? []) as SessionMessage[])
    if ((page.data?.length ?? 0) < 500) break
  }
  const state = rebuildStateFromMessages(normalizeSessionState(snapshot.data.state), messages)

  const { error } = await supabase.rpc('truncate_explorer_session', {
    p_session_id: sessionId,
    p_from_turn: fromTurn,
    p_expected_updated_at: snapshot.data.updated_at,
    p_rebuilt_state: state,
  })
  if (error && isExplorerConflictCode(error.code)) throw new SessionMutationConflict(error.message)
  if (error) throw new Error(error.message)
}
