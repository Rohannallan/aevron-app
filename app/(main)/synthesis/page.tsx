import { redirect } from 'next/navigation'
import { getUser } from '@/lib/auth/get-user'
import { createClient } from '@/lib/supabase/server'
import { bootstrapSynthesisPageData } from '@/lib/data/bootstrap-synthesis-page'
import RouteWalkthroughBoundary from '@/components/RouteWalkthroughBoundary'
import SynthesisSliceHydrator from '@/components/SynthesisSliceHydrator'
import SynthesisPageClient from './_components/SynthesisPageClient'

export default async function SynthesisPage() {
  const user = await getUser()
  if (!user) redirect('/login')

  const supabase = await createClient()

  const [{ data: profile }, synthesisData] = await Promise.all([
    supabase
      .from('user_profiles')
      .select('id, onboarding_completed, has_seen_synthesis_walkthrough')
      .eq('user_id', user.id)
      .maybeSingle(),
    bootstrapSynthesisPageData(supabase, user.id),
  ])

  return (
    <RouteWalkthroughBoundary
      routeId="synthesis"
      profileRowId={profile?.id ?? null}
      shouldShow={
        profile?.onboarding_completed === true &&
        profile?.has_seen_synthesis_walkthrough !== true
      }
    >
      <SynthesisSliceHydrator
        syntheses={synthesisData.syntheses}
        synthesisIdeas={synthesisData.ideas}
      />
      <SynthesisPageClient />
    </RouteWalkthroughBoundary>
  )
}
