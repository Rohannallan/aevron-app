'use client'

import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import type { AppBootstrapResult } from '@/lib/data/bootstrap-app'
import type { AppShellBootstrapResult } from '@/lib/data/bootstrap-shell'
import { edgesForStore, edgesHaveEndpoints } from '@/lib/dashboard/wire-edges'
import { canRetryEdgeBootstrap, useAppStore } from '@/lib/stores/app-store'
import ConnectionTrustToast from '@/app/dashboard/_components/ConnectionTrustToast'
import WorldClockSync from '@/components/WorldClockSync'
import PipelineProcessingWatcher from '@/components/pipeline-processing/PipelineProcessingWatcher'

type Props = {
  children: ReactNode
  userId: string
  userEmail: string
  shell: AppShellBootstrapResult
  initialApp: AppBootstrapResult
  snapshotAt: string
}

/**
 * Hydrates the global store for main app routes only (dashboard, graph, etc.).
 * Layout ships shell data (core ideas/edges); route slices load on demand.
 */
export default function MainAppHydrator({
  children,
  userId,
  userEmail,
  shell,
  initialApp,
  snapshotAt,
}: Props) {
  useLayoutEffect(() => {
    const state = useAppStore.getState()
    const serverEdges = edgesForStore(shell.edges ?? [])
    const serverEdgesOk = serverEdges.length > 0 && edgesHaveEndpoints(serverEdges)
    const prevEdgesOk = edgesHaveEndpoints(state.edges ?? [])

    if (prevEdgesOk && !serverEdgesOk) {
      useAppStore.getState().hydrateShellFromServer(userId, userEmail, {
        ...shell,
        edges: state.edges,
        edgeNeighborIdeas: state.edgeNeighborIdeas ?? [],
      })
      return
    }

    const payload: AppShellBootstrapResult = {
      ...shell,
      edges: serverEdgesOk ? serverEdges : [],
      edgeNeighborIdeas: serverEdgesOk ? (shell.edgeNeighborIdeas ?? []) : [],
    }

    useAppStore.getState().hydrateShellFromServer(userId, userEmail, payload)
  }, [userId, userEmail, shell, initialApp, snapshotAt])

  const initialClientBootstrapDone = useRef(false)

  useEffect(() => {
    const state = useAppStore.getState()
    if (state.userId !== userId && state.userId !== null) return

    void useAppStore.getState().ensureProgressions()

    const needsEdges = !edgesHaveEndpoints(state.edges ?? [])
    const hasIdeas = (state.activeIdeas?.length ?? 0) > 0

    if (!needsEdges) {
      initialClientBootstrapDone.current = true
      return
    }

    if (!canRetryEdgeBootstrap() && hasIdeas) {
      initialClientBootstrapDone.current = true
      return
    }

    void useAppStore.getState().bootstrap(userId, {
      silent: state.loadState === 'ready' || hasIdeas,
    })
    initialClientBootstrapDone.current = true
  }, [userId, snapshotAt])

  return (
    <>
      {children}
      <PipelineProcessingWatcher />
      <WorldClockSync />
      <ConnectionTrustToast />
    </>
  )
}
