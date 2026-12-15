import { cache } from 'react'
import { unstable_cache } from 'next/cache'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { WalkthroughProfileFlags } from '@/components/WalkthroughProvider'
import {
  USER_SHELL_REVALIDATE_SECONDS,
  userShellCacheTag,
} from '@/lib/data/cache-tags'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { formatDisplayName, isUsableDisplayName } from '@/lib/user/display-name'

export type UserShellProfile = {
  displayName: string
  walkthroughFlags: WalkthroughProfileFlags | null
}

type ProfileRow = {
  id: string
  display_name: string | null
  onboarding_completed: boolean | null
  has_seen_onboarding: boolean | null
  has_seen_dashboard_walkthrough: boolean | null
  has_seen_graph_walkthrough: boolean | null
  has_seen_synthesis_walkthrough: boolean | null
  has_seen_exploration_walkthrough: boolean | null
}

async function loadUserShell(
  supabase: SupabaseClient,
  userId: string
): Promise<UserShellProfile> {
  const { data } = await supabase
    .from('user_profiles')
    .select(
      'id, display_name, onboarding_completed, has_seen_onboarding, has_seen_dashboard_walkthrough, has_seen_graph_walkthrough, has_seen_synthesis_walkthrough, has_seen_exploration_walkthrough'
    )
    .eq('user_id', userId)
    .maybeSingle<ProfileRow>()

  if (!data?.id) {
    return { displayName: '', walkthroughFlags: null }
  }

  const name = formatDisplayName(data.display_name)
  return {
    displayName: isUsableDisplayName(name) ? name : '',
    walkthroughFlags: {
      profileRowId: data.id,
      onboardingCompleted: data.onboarding_completed === true,
      hasSeenOnboarding: data.has_seen_onboarding === true,
      hasSeenDashboardWalkthrough: data.has_seen_dashboard_walkthrough === true,
      hasSeenGraphWalkthrough: data.has_seen_graph_walkthrough === true,
      hasSeenSynthesisWalkthrough: data.has_seen_synthesis_walkthrough === true,
      hasSeenExplorationWalkthrough: data.has_seen_exploration_walkthrough === true,
    },
  }
}

/**
 * Cross-request cached shell profile (display name + walkthrough).
 * Service role + userId filter — never pass cookie-bound clients into the cache.
 */
export function getCachedUserShell(userId: string): Promise<UserShellProfile> {
  return unstable_cache(
    () => loadUserShell(createServiceClient(), userId),
    ['user-shell', userId],
    {
      revalidate: USER_SHELL_REVALIDATE_SECONDS,
      tags: [userShellCacheTag(userId)],
    }
  )()
}

/** Request-scoped dedupe for root layout + nested callers. */
export const getUserShell = cache(async (userId: string): Promise<UserShellProfile> => {
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return getCachedUserShell(userId)
  }
  const supabase = await createClient()
  return loadUserShell(supabase, userId)
})
