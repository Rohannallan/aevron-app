import type { SupabaseClient } from '@supabase/supabase-js'
import { agentStatusBecameCompleted } from '@/lib/ideas/agent-output-status'

const IDEA_PIPELINE_STATUSES = new Set([
  'tagging',
  'connecting',
  'tagged',
  'connected',
  'held',
  'published',
])

type Unsubscribe = () => void

/**
 * Keep dashboard/graph store in sync with graph writes (capture + cron).
 * Debounced bootstrap — safe to call from realtime and polls.
 * Pass `ideaId` when a specific idea may have developed (developments / status).
 */
export function subscribeAppGraphSync(
  supabase: SupabaseClient,
  userId: string,
  onSync: (ideaId?: string) => void
): Unsubscribe {
  let debounce: ReturnType<typeof setTimeout> | null = null
  const schedule = (ideaId?: string) => {
    if (debounce) clearTimeout(debounce)
    debounce = setTimeout(() => {
      debounce = null
      onSync(ideaId)
    }, 400)
  }

  const channel = supabase
    .channel(`app-graph-sync-${userId}`)
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'knowledge_graph_edges',
        filter: `user_id=eq.${userId}`,
      },
      () => schedule()
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'knowledge_graph_edges',
        filter: `user_id=eq.${userId}`,
      },
      () => schedule()
    )
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'developments',
        filter: `user_id=eq.${userId}`,
      },
      payload => {
        const ideaId = (payload.new as { idea_id?: string }).idea_id
        schedule(ideaId)
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'ideas',
        filter: `user_id=eq.${userId}`,
      },
      payload => {
        const ideaId = (payload.new as { id?: string }).id
        schedule(ideaId)
      }
    )
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'ideas',
        filter: `user_id=eq.${userId}`,
      },
      payload => {
        const row = payload.new as Record<string, unknown>
        const old = payload.old as Record<string, unknown> | undefined
        if (agentStatusBecameCompleted(old, row)) {
          schedule(typeof row.id === 'string' ? row.id : undefined)
          return
        }
        const status = row.status as string | undefined
        if (!status || !IDEA_PIPELINE_STATUSES.has(status)) return
        schedule(typeof row.id === 'string' ? row.id : undefined)
      }
    )
    .subscribe(status => {
      if (status === 'CHANNEL_ERROR') {
        console.warn('[sync-app-graph] realtime channel error — relying on poll/bootstrap')
      }
    })

  return () => {
    if (debounce) clearTimeout(debounce)
    supabase.removeChannel(channel)
  }
}
