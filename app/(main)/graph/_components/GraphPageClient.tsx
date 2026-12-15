'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useShallow } from 'zustand/shallow'
import { subscribeAppGraphSync } from '@/lib/dashboard/sync-app-graph-data'
import { edgesHaveEndpoints } from '@/lib/dashboard/wire-edges'
import { selectGraphSnapshot } from '@/lib/stores/app-selectors'
import { canRetryEdgeBootstrap, useAppStore } from '@/lib/stores/app-store'
import { isStoreUsableForUser } from '@/lib/stores/load-usability'
import GraphSearchWrapper from './GraphSearchWrapper'

type Props = {
  userId: string
}

export default function GraphPageClient({ userId }: Props) {
  const supabase = useMemo(() => createClient(), [])
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const syncGraph = useCallback(() => {
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current)
    syncTimerRef.current = setTimeout(() => {
      syncTimerRef.current = null
      void useAppStore.getState().bootstrap(userId, { silent: true })
    }, 600)
  }, [userId])

  const { activeIdeas, edgeNeighborIdeas, edges, developments, threadMemberships, loadState, storeUserId, error } =
    useAppStore(
      useShallow(s => ({
        activeIdeas: s.activeIdeas,
        edgeNeighborIdeas: s.edgeNeighborIdeas,
        edges: s.edges,
        developments: s.developments,
        threadMemberships: s.threadMemberships,
        loadState: s.loadState,
        storeUserId: s.userId,
        error: s.error,
      }))
    )

  const graph = useMemo(
    () =>
      selectGraphSnapshot(
        { activeIdeas, edgeNeighborIdeas, edges, developments, threadMemberships },
        userId
      ),
    [activeIdeas, edgeNeighborIdeas, edges, developments, threadMemberships, userId]
  )

  useEffect(() => {
    if (loadState !== 'ready') return
    console.log(
      '[graph] nodes=%d drawableEdges=%d storeEdges=%d',
      graph.ideas.length,
      graph.edges.length,
      edges.length
    )
  }, [loadState, graph.ideas.length, graph.edges.length, edges.length])

  // Refetch only when graph mounts without usable edges in the store.
  useEffect(() => {
    const state = useAppStore.getState()
    if (state.userId !== userId) return
    if (edgesHaveEndpoints(state.edges ?? []) && state.loadState === 'ready') return
    if ((state.activeIdeas?.length ?? 0) === 0 && state.loadState === 'ready') return
    if (
      (state.activeIdeas?.length ?? 0) > 0 &&
      !edgesHaveEndpoints(state.edges ?? []) &&
      !canRetryEdgeBootstrap()
    ) {
      return
    }
    void state.bootstrap(userId, { silent: (state.activeIdeas?.length ?? 0) > 0 })
  }, [userId])

  useEffect(() => {
    if (!userId) return
    return subscribeAppGraphSync(supabase, userId, () => syncGraph())
  }, [userId, supabase, syncGraph])

  const dataReady = isStoreUsableForUser(
    { userId: storeUserId, loadState, activeIdeas, edges },
    userId
  )

  const handleRetry = useCallback(() => {
    void useAppStore.getState().bootstrap(userId)
  }, [userId])

  if (loadState === 'error' && !dataReady) {
    return (
      <main
        style={{
          marginLeft: 220,
          paddingTop: 57,
          padding: 40,
          color: 'rgba(232,232,242,0.55)',
          fontFamily: 'Inter, sans-serif',
          fontSize: 14,
        }}
      >
        <p style={{ marginBottom: 12 }}>{error ?? 'Something went wrong loading your graph.'}</p>
        <button
          type="button"
          onClick={handleRetry}
          style={{
            background: 'none',
            border: 'none',
            color: 'rgba(167, 139, 250, 0.95)',
            cursor: 'pointer',
            fontSize: 14,
            padding: 0,
          }}
        >
          Try again
        </button>
      </main>
    )
  }

  if (!dataReady) {
    return (
      <main
        style={{
          marginLeft: 220,
          paddingTop: 57,
          padding: 40,
          color: 'rgba(232,232,242,0.55)',
          fontFamily: 'Inter, sans-serif',
          fontSize: 14,
        }}
      >
        Loading graph…
      </main>
    )
  }

  return (
    <Suspense fallback={null}>
      <GraphSearchWrapper
        ideas={graph.ideas}
        edges={graph.edges}
        developments={graph.developments}
      />
    </Suspense>
  )
}
