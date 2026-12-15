import type { SupabaseClient } from '@supabase/supabase-js'

export const BEHAVIORAL_EVENT_TYPES = [
  'opened_development',
  'ignored_development',
  'opened_connection',
  'ignored_connection',
  'started_session',
  'confirmed_synthesis',
  'rejected_synthesis',
] as const

export type BehavioralEventType = (typeof BEHAVIORAL_EVENT_TYPES)[number]

export type LogBehavioralEventParams = {
  eventType: BehavioralEventType
  ideaId?: string | null
  sessionId?: string | null
  metadata?: Record<string, unknown>
}

/** Fire-and-forget insert; never throws to callers. */
export async function logBehavioralEvent(
  supabase: SupabaseClient,
  params: LogBehavioralEventParams
): Promise<void> {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return

  const { error } = await supabase.from('behavioral_events').insert({
    user_id: user.id,
    event_type: params.eventType,
    idea_id: params.ideaId ?? null,
    session_id: params.sessionId ?? null,
    metadata: params.metadata ?? {},
  })

  if (error) {
    console.error('[behavioral_events] insert failed:', error.message)
  }
}
