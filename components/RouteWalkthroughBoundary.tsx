'use client'

import { Suspense, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import RouteWalkthrough from '@/app/(main)/dashboard/_components/DashboardWalkthrough'
import {
  ROUTE_WALKTHROUGHS,
  type WalkthroughRouteId,
} from '@/lib/walkthrough/route-configs'
import {
  readCompletedWalkthroughs,
  WALKTHROUGH_COMPLETED_EVENT,
} from '@/lib/walkthrough/session-completed'

type Props = {
  routeId: WalkthroughRouteId
  profileRowId: string | null
  /** True when the user has not yet completed/skipped this route tour. */
  shouldShow: boolean
  children: ReactNode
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

function RouteWalkthroughBoundaryInner({
  routeId,
  profileRowId,
  shouldShow,
  children,
}: Props) {
  const searchParams = useSearchParams()
  const route = ROUTE_WALKTHROUGHS.find(item => item.id === routeId)
  const sessionCompleted = useSessionCompletedWalkthroughs()

  const isReplay = useMemo(() => {
    const param = searchParams.get('view_walkthrough')
    return param === '1' || param === 'true'
  }, [searchParams])

  if (!route || !profileRowId) return <>{children}</>

  const alreadyDone = !isReplay && sessionCompleted.has(route.id)
  const enabled = !alreadyDone && (isReplay || shouldShow)

  return (
    <RouteWalkthrough
      key={`${route.id}-${enabled ? 'on' : 'off'}`}
      profileRowId={profileRowId}
      enabled={enabled}
      isReplay={isReplay}
      route={route}
    >
      {children}
    </RouteWalkthrough>
  )
}

export default function RouteWalkthroughBoundary(props: Props) {
  return (
    <Suspense fallback={props.children}>
      <RouteWalkthroughBoundaryInner {...props} />
    </Suspense>
  )
}
