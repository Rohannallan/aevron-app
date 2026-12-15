import { createClient } from '@supabase/supabase-js'
import { IDEAS_PENDING_DELETE_AT, excludePendingDeleteIdeas, onlyPendingDeleteIdeas } from '@/lib/ideas/active-queries'

export type PurgeExpiredIdeasResult = { purged: number; error?: string }

/**
 * Hard-deletes ideas whose deletion_scheduled_at is in the past.
 * Uses service role — only call from trusted server contexts (cron routes, agent routes).
 */
export async function purgeExpiredPendingIdeas(): Promise<PurgeExpiredIdeasResult> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    return { purged: 0, error: 'Missing Supabase service env' }
  }

  const now = new Date().toISOString()
  const serviceClient = createClient(url, key)

  const { data: doomed, error: selectErr } = await onlyPendingDeleteIdeas(
    serviceClient.from('ideas').select('id')
  ).lte(IDEAS_PENDING_DELETE_AT, now)

  if (selectErr) return { purged: 0, error: selectErr.message }

  const ids = (doomed ?? []).map((r) => r.id as string)
  if (ids.length === 0) return { purged: 0 }

  const { error: delErr } = await serviceClient.from('ideas').delete().in('id', ids)
  if (delErr) return { purged: 0, error: delErr.message }

  return { purged: ids.length }
}
