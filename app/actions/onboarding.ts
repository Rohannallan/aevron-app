'use server'

import { createClient } from '@/lib/supabase/server'

export async function completeOnboarding(): Promise<{ success: boolean; error?: string }> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { success: false, error: 'Not authenticated' }

  // Ensure a profile row exists without marking thinking-profile setup complete —
  // prefs are optional on the dashboard (ProfileSetupPopup).
  const { error: profileError } = await supabase.from('user_profiles').upsert(
    { user_id: user.id },
    { onConflict: 'user_id' }
  )

  if (profileError) return { success: false, error: profileError.message }
  return { success: true }
}
