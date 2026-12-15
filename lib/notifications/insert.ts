import type { SupabaseClient } from '@supabase/supabase-js'
import type { InsertNotificationInput } from '@/lib/notifications/types'

/** Fire-and-forget inbox insert. Never throws; logs on failure. */
export async function insertNotification(
  supabase: SupabaseClient,
  input: InsertNotificationInput
): Promise<void> {
  const { error } = await supabase.from('notifications').insert({
    user_id: input.userId,
    type: input.type,
    message: input.message,
    idea_id: input.ideaId ?? null,
    development_id: input.developmentId ?? null,
    thread_id: input.threadId ?? null,
    session_id: input.sessionId ?? null,
    payload: input.payload ?? {},
  })
  if (error) {
    console.error('[notifications] insert failed:', error.message, input.type)
  }
}
