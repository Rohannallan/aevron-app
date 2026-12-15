'use server'

import { createClient } from '@/lib/supabase/server'

export async function trackVisit() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return

  const now = new Date().toISOString()
  const { data: existing } = await supabase
    .from('user_sessions')
    .select('last_visited_at')
    .eq('user_id', user.id)
    .maybeSingle()

  await supabase.from('user_sessions').upsert(
    {
      user_id: user.id,
      last_visited_at: now,
      previous_visited_at: existing?.last_visited_at ?? now,
    },
    { onConflict: 'user_id' }
  )

  // Increment session count for cron eligibility tracking
  await supabase.rpc('increment_session_count', { uid: user.id })
}
