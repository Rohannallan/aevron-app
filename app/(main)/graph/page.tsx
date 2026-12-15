import { redirect } from 'next/navigation'
import { getUser } from '@/lib/auth/get-user'
import { createClient } from '@/lib/supabase/server'
import RouteWalkthroughBoundary from '@/components/RouteWalkthroughBoundary'
import GraphPageClient from './_components/GraphPageClient'
import MobileRedirect from './_components/MobileRedirect'

export default async function GraphPage() {
  const user = await getUser()
  if (!user) redirect('/login')

  const supabase = await createClient()
  const { data: profile } = await supabase
    .from('user_profiles')
    .select('id, onboarding_completed, has_seen_graph_walkthrough')
    .eq('user_id', user.id)
    .maybeSingle()

  return (
    <>
      <MobileRedirect />
      <RouteWalkthroughBoundary
        routeId="graph"
        profileRowId={profile?.id ?? null}
        shouldShow={
          profile?.onboarding_completed === true &&
          profile?.has_seen_graph_walkthrough !== true
        }
      >
        <GraphPageClient userId={user.id} />
      </RouteWalkthroughBoundary>
    </>
  )
}
