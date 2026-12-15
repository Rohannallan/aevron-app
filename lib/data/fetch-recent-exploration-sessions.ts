import type { SupabaseClient } from '@supabase/supabase-js'

export type RecentExplorationSession = {
  id: string
  entry_angle: string
  last_message_preview: string | null
  turn_count: number
  status: string
  updated_at: string
  started_at: string
}

export async function fetchRecentExplorationSessions(
  supabase: SupabaseClient,
  userId: string,
  limit = 20
): Promise<RecentExplorationSession[]> {
  const { data: rows } = await supabase
    .from('exploration_sessions')
    .select(
      'id, entry_angle, last_message_preview, turn_count, status, updated_at, started_at'
    )
    .eq('user_id', userId)
    .in('status', ['active', 'ending', 'completed', 'abandoned'])
    .gt('turn_count', 0)
    .is('deleted_at', null)
    .order('updated_at', { ascending: false })
    .limit(limit)

  return (rows ?? []).map((row) => ({
    id: row.id as string,
    entry_angle: row.entry_angle as string,
    last_message_preview: (row.last_message_preview as string | null) ?? null,
    turn_count: (row.turn_count as number) ?? 0,
    status: row.status as string,
    updated_at: row.updated_at as string,
    started_at: row.started_at as string,
  }))
}
