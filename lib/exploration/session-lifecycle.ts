/**
 * Soft-delete / restore for exploration sessions.
 *
 * Soft-delete ONLY sets/clears `deleted_at`. It must never hard-delete rows
 * (session_messages would CASCADE) and must never write to thread_memberships,
 * ideas, or silence-proposal artifacts — those captures stay in the graph.
 */

import type { SupabaseClient } from '@supabase/supabase-js'

export type SessionLifecycleResult =
  | { ok: true; count: number }
  | { ok: false; error: string }

function normalizeIds(ids: string[]): string[] {
  return [...new Set(ids.map((id) => id.trim()).filter(Boolean))]
}

export async function softDeleteSessions(
  supabase: SupabaseClient,
  userId: string,
  sessionIds: string[]
): Promise<SessionLifecycleResult> {
  const ids = normalizeIds(sessionIds)
  if (ids.length === 0) return { ok: false, error: 'No session ids provided' }

  const now = new Date().toISOString()
  const { data, error } = await supabase
    .from('exploration_sessions')
    .update({ deleted_at: now, updated_at: now })
    .eq('user_id', userId)
    .in('id', ids)
    .is('deleted_at', null)
    .select('id')

  if (error) return { ok: false, error: error.message }
  return { ok: true, count: data?.length ?? 0 }
}

export async function restoreSessions(
  supabase: SupabaseClient,
  userId: string,
  sessionIds: string[]
): Promise<SessionLifecycleResult> {
  const ids = normalizeIds(sessionIds)
  if (ids.length === 0) return { ok: false, error: 'No session ids provided' }

  const now = new Date().toISOString()
  const { data, error } = await supabase
    .from('exploration_sessions')
    .update({ deleted_at: null, updated_at: now })
    .eq('user_id', userId)
    .in('id', ids)
    .not('deleted_at', 'is', null)
    .select('id')

  if (error) return { ok: false, error: error.message }
  return { ok: true, count: data?.length ?? 0 }
}
