import type { PostgrestError } from '@supabase/supabase-js'
import { IDEAS_PENDING_DELETE_AT } from '@/lib/ideas/active-queries'

/** True when the DB has not had migration 019 applied (or schema cache is stale). */
export function isDeletionScheduledColumnMissing(error: PostgrestError | null): boolean {
  const m = error?.message ?? ''
  return m.includes(IDEAS_PENDING_DELETE_AT)
}
