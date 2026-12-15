import { createClient } from '@supabase/supabase-js'

export type ReapStaleImportSessionsResult = { reaped: number; error?: string }

// Longer than app/api/import/route.ts maxDuration (300s) so legitimately slow
// imports are never marked failed while their function is still running.
const STALE_IMPORT_TIMEOUT_MS = 15 * 60 * 1000

const NON_TERMINAL_STATUSES = ['parsing', 'extracting', 'scoring', 'updating_map']

/**
 * Marks import_sessions stuck in a non-terminal status as failed so the
 * client's status poll stops spinning. Sessions get stuck when runImporter
 * dies before writing 'failed' (crash, serverless timeout past maxDuration).
 * Uses service role — only call from trusted server contexts (cron routes, agent routes).
 */
export async function reapStaleImportSessions(): Promise<ReapStaleImportSessionsResult> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    return { reaped: 0, error: 'Missing Supabase service env' }
  }

  const cutoff = new Date(Date.now() - STALE_IMPORT_TIMEOUT_MS).toISOString()
  const serviceClient = createClient(url, key)

  const { data: reaped, error } = await serviceClient
    .from('import_sessions')
    .update({
      status: 'failed',
      error_message: 'Import timed out — please try again.',
    })
    .in('status', NON_TERMINAL_STATUSES)
    .lt('created_at', cutoff)
    .select('id')

  if (error) return { reaped: 0, error: error.message }

  return { reaped: (reaped ?? []).length }
}
