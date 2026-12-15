'use server'

import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { parseGuestThoughtsPayload } from '@/lib/onboarding/guest-thoughts'

/** Persist guest thoughts for a newly created user (works before email confirm). */
export async function stashPendingOnboardingThoughts(
  userId: string,
  thoughtsInput: unknown
): Promise<{ error?: string }> {
  const thoughts = parseGuestThoughtsPayload(thoughtsInput)
  if (thoughts.length === 0) return {}

  try {
    const service = createServiceClient()
    const { error } = await service.from('pending_onboarding_thoughts').upsert(
      {
        user_id: userId,
        thoughts,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    )
    if (error) return { error: error.message }
    return {}
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Failed to stash thoughts' }
  }
}

/** Load pending thoughts for the authenticated user (does not clear). */
export async function claimPendingOnboardingThoughts(): Promise<{
  thoughts: string[]
  error?: string
}> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { thoughts: [], error: 'Not authenticated' }

  const { data, error } = await supabase
    .from('pending_onboarding_thoughts')
    .select('thoughts')
    .eq('user_id', user.id)
    .maybeSingle()

  if (error) return { thoughts: [], error: error.message }

  const thoughts = Array.isArray(data?.thoughts)
    ? data.thoughts.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : []

  return { thoughts }
}

/** Clear pending thoughts after they have been successfully captured. */
export async function clearPendingOnboardingThoughts(): Promise<{ error?: string }> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const { error } = await supabase
    .from('pending_onboarding_thoughts')
    .delete()
    .eq('user_id', user.id)

  if (error) return { error: error.message }
  return {}
}

/** Whether the user still has guest thoughts waiting to be captured. */
export async function hasPendingOnboardingThoughts(userId: string): Promise<boolean> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('pending_onboarding_thoughts')
    .select('thoughts')
    .eq('user_id', userId)
    .maybeSingle()

  if (error || !data) return false
  return Array.isArray(data.thoughts) && data.thoughts.some(
    (t): t is string => typeof t === 'string' && t.trim().length > 0
  )
}
