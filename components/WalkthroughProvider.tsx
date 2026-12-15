'use client'

import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import RouteWalkthrough from '@/app/(main)/dashboard/_components/DashboardWalkthrough'
import {
  resolveWalkthroughRoute,
  type WalkthroughPersistField,
} from '@/lib/walkthrough/route-configs'
import {
  readCompletedWalkthroughs,
  WALKTHROUGH_COMPLETED_EVENT,
} from '@/lib/walkthrough/session-completed'

export type WalkthroughProfileFlags = {
  profileRowId: string
  onboardingCompleted: boolean
  hasSeenOnboarding: boolean
  hasSeenDashboardWalkthrough: boolean
  hasSeenGraphWalkthrough: boolean
  hasSeenSynthesisWalkthrough: boolean
  hasSeenExplorationWalkthrough: boolean
}

type Props = {
  flags: WalkthroughProfileFlags | null
  children: ReactNode
}

function hasSeenRoute(
  flags: WalkthroughProfileFlags,
  field: WalkthroughPersistField
): boolean {
  switch (field) {
    case 'has_seen_dashboard_walkthrough':
      return flags.hasSeenDashboardWalkthrough
    case 'has_seen_graph_walkthrough':
      return flags.hasSeenGraphWalkthrough
    case 'has_seen_synthesis_walkthrough':
      return flags.hasSeenSynthesisWalkthrough
    case 'has_seen_exploration_walkthrough':
      return flags.hasSeenExplorationWalkthrough
    default:
      return true
  }
}

function useSessionCompletedWalkthroughs() {
  const [completed, setCompleted] = useState(readCompletedWalkthroughs)

  useEffect(() => {
    const sync = () => setCompleted(readCompletedWalkthroughs())
    window.addEventListener(WALKTHROUGH_COMPLETED_EVENT, sync)
    window.addEventListener('storage', sync)
    return () => {
      window.removeEventListener(WALKTHROUGH_COMPLETED_EVENT, sync)
      window.removeEventListener('storage', sync)
    }
  }, [])

  return completed
}

export default function WalkthroughProvider({ flags, children }: Props) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const sessionCompleted = useSessionCompletedWalkthroughs()

  const route = useMemo(() => resolveWalkthroughRoute(pathname), [pathname])

  const isReplay = useMemo(() => {
    const param = searchParams.get('view_walkthrough')
    return param === '1' || param === 'true'
  }, [searchParams])

  const enabled = useMemo(() => {
    if (!route || !flags?.profileRowId || !flags.onboardingCompleted) return false
    if (!isReplay && sessionCompleted.has(route.id)) return false
    return isReplay || !hasSeenRoute(flags, route.persistField)
  }, [flags, isReplay, route, sessionCompleted])

  // Non-dashboard routes mount their walkthrough inside their own route tree.
  if (!route || route.id !== 'dashboard' || !flags?.profileRowId) {
    return <>{children}</>
  }

  return (
    <RouteWalkthrough
      key={`${route.id}-${enabled ? 'on' : 'off'}`}
      profileRowId={flags.profileRowId}
      enabled={enabled}
      isReplay={isReplay}
      route={route}
    >
      {children}
    </RouteWalkthrough>
  )
}
