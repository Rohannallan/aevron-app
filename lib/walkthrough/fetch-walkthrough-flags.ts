import type { SupabaseClient } from '@supabase/supabase-js'
import type { WalkthroughProfileFlags } from '@/components/WalkthroughProvider'

type ProfileRow = {
  id: string
  onboarding_completed: boolean | null
  has_seen_onboarding: boolean | null
  has_seen_dashboard_walkthrough: boolean | null
  has_seen_graph_walkthrough: boolean | null
  has_seen_synthesis_walkthrough: boolean | null
  has_seen_exploration_walkthrough: boolean | null
}

export async function fetchWalkthroughFlags(
  supabase: SupabaseClient,
  userId: string
): Promise<WalkthroughProfileFlags | null> {
  const { data } = await supabase
    .from('user_profiles')
    .select(
      'id, onboarding_completed, has_seen_onboarding, has_seen_dashboard_walkthrough, has_seen_graph_walkthrough, has_seen_synthesis_walkthrough, has_seen_exploration_walkthrough'
    )
    .eq('user_id', userId)
    .maybeSingle<ProfileRow>()

  if (!data?.id) return null

  return {
    profileRowId: data.id,
    onboardingCompleted: data.onboarding_completed === true,
    hasSeenOnboarding: data.has_seen_onboarding === true,
    hasSeenDashboardWalkthrough: data.has_seen_dashboard_walkthrough === true,
    hasSeenGraphWalkthrough: data.has_seen_graph_walkthrough === true,
    hasSeenSynthesisWalkthrough: data.has_seen_synthesis_walkthrough === true,
    hasSeenExplorationWalkthrough: data.has_seen_exploration_walkthrough === true,
  }
}
