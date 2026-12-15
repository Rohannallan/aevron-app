'use client'

import { createClient } from '@/lib/supabase/client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/shallow'
import { getIdeaDeletionImpact, type DeletionImpact } from '@/app/actions/idea-lifecycle'
import { buildDashboardViewModel } from '@/lib/dashboard/build-dashboard-view-model'
import { buildDashboardBriefing } from '@/lib/dashboard/build-dashboard-briefing'
import { pickDashboardQuestion } from '@/lib/dashboard/pick-dashboard-question'
import { connectionPairKey } from '@/lib/connections/agency'
import { useDashboardDeferredData } from '@/lib/dashboard/use-dashboard-deferred-data'
import {
  scheduleAppBootstrap,
  syncDevelopedIntoStore,
} from '@/lib/dashboard/sync-developed-into-store'
import { subscribeAppGraphSync } from '@/lib/dashboard/sync-app-graph-data'
import { agentStatusBecameCompleted } from '@/lib/ideas/agent-output-status'
import { edgesHaveEndpoints } from '@/lib/dashboard/wire-edges'
import { canRetryEdgeBootstrap, useAppStore } from '@/lib/stores/app-store'
import { isStoreUsableForUser } from '@/lib/stores/load-usability'
import DashboardCaptureSection from './CaptureBar'
import DisplayNameChip from './DisplayNameChip'
import AllIdeas from './AllIdeas'
import DashboardCatchUpZone from './DashboardCatchUpZone'
import ConnectionRecalibrationBanner from './ConnectionRecalibrationBanner'
import DashboardWebGLAmbient from './DashboardWebGLAmbient'
import ProcessingIndicator from './ProcessingIndicator'
import DeleteIdeaDialog from './DeleteIdeaDialog'
import IdeaPanel from './IdeaPanel'
import DashboardLoading from '../loading'
import type { IdeaData, PendingDeleteIdea } from './types'

type Props = {
  userId: string
  displayName?: string | null
  showNameChip?: boolean
}

export default function DashboardClient({
  userId,
  displayName,
  showNameChip = false,
}: Props) {
  const supabase = useMemo(() => createClient(), [])

  const refreshApp = useCallback(() => {
    scheduleAppBootstrap(userId)
  }, [userId])

  const {
    activeIdeas,
    edgeNeighborIdeas,
    edges,
    developments,
    bridgeDevelopments,
    latestProgressions,
    trashedIdeas,
    threadMemberships,
    threads,
    syntheses,
    loadState,
    error,
    storeUserId,
    feedbackActive,
  } = useAppStore(
      useShallow(s => ({
        activeIdeas: s.activeIdeas,
        edgeNeighborIdeas: s.edgeNeighborIdeas,
        edges: s.edges,
        developments: s.developments,
        bridgeDevelopments: s.bridgeDevelopments,
        latestProgressions: s.latestProgressions,
        trashedIdeas: s.trashedIdeas,
        threadMemberships: s.threadMemberships,
        threads: s.threads,
        syntheses: s.syntheses,
        loadState: s.loadState,
        error: s.error,
        storeUserId: s.userId,
        feedbackActive: s.feedbackActive ?? true,
      }))
    )

  const dataReady = isStoreUsableForUser(
    { userId: storeUserId, loadState, activeIdeas, edges },
    userId
  )
  const deferred = useDashboardDeferredData(userId, dataReady)
  const lastVisited = deferred.lastVisited
  const pendingNotification = deferred.pendingNotification
  const thinkerSnapshot = deferred.thinkerSnapshot
  const [resolvedClaimKeys, setResolvedClaimKeys] = useState<string[]>([])
  const [resolvedQuestionId, setResolvedQuestionId] = useState<string | null>(null)

  const liveThinkerSnapshot = useMemo(() => {
    if (resolvedClaimKeys.length === 0) return thinkerSnapshot
    return {
      ...thinkerSnapshot,
      implications: thinkerSnapshot.implications.filter((item) => {
        if (!item.premiseAId || !item.premiseBId) return true
        return !resolvedClaimKeys.includes(
          connectionPairKey(item.premiseAId, item.premiseBId)
        )
      }),
    }
  }, [thinkerSnapshot, resolvedClaimKeys])

  // Retry when ideas are visible but edges never reached the store (first load or failed fetch).
  useEffect(() => {
    if (!userId) return
    const state = useAppStore.getState()
    if (state.loadState === 'loading') return
    if (edgesHaveEndpoints(state.edges ?? [])) return
    if (state.activeIdeas.length === 0) return
    if (!canRetryEdgeBootstrap()) return
    void state.bootstrap(userId, { silent: true })
  }, [userId, loadState, edges.length, activeIdeas.length])

  const handleRetryLoad = useCallback(() => {
    void useAppStore.getState().bootstrap(userId)
  }, [userId])

  const handleGraphSync = useCallback(
    (ideaId?: string) => {
      if (ideaId) {
        void syncDevelopedIntoStore(userId, ideaId).then(result => {
          if (process.env.NODE_ENV !== 'production' && result === 'pending') {
            console.log('[dashboard-sync] graph sync pending idea=%s', ideaId)
          }
        })
        return
      }
      refreshApp()
    },
    [userId, refreshApp]
  )

  // Automatic sync: edges, developments, idea pipeline status (capture + cron).
  useEffect(() => {
    if (!userId) return
    return subscribeAppGraphSync(supabase, userId, handleGraphSync)
  }, [userId, supabase, handleGraphSync])

  const view = useMemo(
    () =>
      buildDashboardViewModel(
        activeIdeas,
        edges,
        developments,
        trashedIdeas as PendingDeleteIdea[],
        lastVisited,
        edgeNeighborIdeas,
        Date.now(),
        bridgeDevelopments ?? [],
        latestProgressions ?? {},
        threadMemberships ?? [],
        threads ?? []
      ),
    [
      activeIdeas,
      edgeNeighborIdeas,
      edges,
      developments,
      bridgeDevelopments,
      latestProgressions,
      trashedIdeas,
      threadMemberships,
      threads,
      lastVisited,
    ]
  )

  const { allIdeas, developedIdeas, developedCount, connectionsFound } = view

  const briefing = useMemo(
    () =>
      buildDashboardBriefing({
        ideas: allIdeas,
        edges,
        developments: developments.map(d => ({
          idea_id: d.idea_id,
          generated_at: d.generated_at,
          version_number: d.version_number,
        })),
        lastVisited,
        notification: pendingNotification,
        displayName: displayName ?? null,
        syntheses,
        implications: liveThinkerSnapshot.implications,
      }),
    [
      allIdeas,
      edges,
      developments,
      lastVisited,
      pendingNotification,
      displayName,
      syntheses,
      liveThinkerSnapshot.implications,
    ]
  )

  const dashboardQuestion = useMemo(
    () => {
      const picked = pickDashboardQuestion({
        ideas: allIdeas,
        edges,
        thinkerSnapshot: liveThinkerSnapshot,
        lastVisited,
      })
      if (picked && resolvedQuestionId === picked.tension.id) return null
      return picked
    },
    [allIdeas, edges, liveThinkerSnapshot, lastVisited, resolvedQuestionId]
  )

  const handleQuestionResolved = useCallback((keys: string[]) => {
    setResolvedClaimKeys((prev) => [...new Set([...prev, ...keys])])
    setResolvedQuestionId((prev) => prev ?? dashboardQuestion?.tension.id ?? null)
  }, [dashboardQuestion?.tension.id])

  useEffect(() => {
    if (!dataReady) return
    const withConn = allIdeas.filter(i => i.connectionCount > 0).length
    const withList = allIdeas.filter(i => i.connections.length > 0).length
    console.log(
      '[dashboard] storeEdges=%d ideasWithConnections=%d connectionsList=%d',
      edges.length,
      withConn,
      withList
    )
    if (edges.length > 0 && withConn === 0) {
      console.error(
        '[dashboard] edges loaded but no connectionCount on cards — sample idea:',
        allIdeas[0]?.id,
        'sample edge:',
        edges[0]
      )
    }
  }, [dataReady, allIdeas, edges])

  const [deleteTarget, setDeleteTarget] = useState<IdeaData | null>(null)
  const [deleteImpact, setDeleteImpact] = useState<DeletionImpact | null>(null)
  const [bannerPanelIdea, setBannerPanelIdea] = useState<IdeaData | null>(null)
  const [bannerPanelOpen, setBannerPanelOpen] = useState(false)

  useEffect(() => {
    if (!deleteTarget) return
    let cancelled = false
    getIdeaDeletionImpact(deleteTarget.id).then(r => {
      if (cancelled || !r.ok) return
      setDeleteImpact(r.impact)
    })
    return () => {
      cancelled = true
    }
  }, [deleteTarget])

  const handleRequestDelete = useCallback((idea: IdeaData) => {
    setDeleteTarget(idea)
  }, [])

  const handleDeleteScheduled = useCallback(() => {
    refreshApp()
  }, [refreshApp])

  useEffect(() => {
    const channel = supabase
      .channel('developments-changes')
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'developments',
          filter: `user_id=eq.${userId}`,
        },
        async payload => {
          const ideaId = (payload.new as { idea_id?: string }).idea_id
          if (ideaId) {
            await syncDevelopedIntoStore(userId, ideaId)
          } else {
            refreshApp()
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'idea_progressions',
          filter: `user_id=eq.${userId}`,
        },
        async payload => {
          const row = payload.new as { idea_id?: string }
          if (row.idea_id) {
            await syncDevelopedIntoStore(userId, row.idea_id)
          } else {
            refreshApp()
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'ideas',
          filter: `user_id=eq.${userId}`,
        },
        async payload => {
          console.log('[realtime] ideas UPDATE', JSON.stringify(payload.new))
          const row = payload.new as Record<string, unknown>
          const old = payload.old as Record<string, unknown> | undefined
          if (agentStatusBecameCompleted(old, row)) {
            const ideaId = typeof row.id === 'string' ? row.id : undefined
            if (ideaId) {
              await syncDevelopedIntoStore(userId, ideaId)
            } else {
              refreshApp()
            }
            return
          }
          const status = row.status as string | undefined
          if (status === 'connected' || status === 'held') {
            const ideaId = typeof row.id === 'string' ? row.id : undefined
            if (ideaId) {
              await syncDevelopedIntoStore(userId, ideaId)
            } else {
              refreshApp()
            }
          }
        }
      )
      .subscribe(status => {
        if (status === 'SUBSCRIBED' && process.env.NODE_ENV !== 'production') {
          console.log('[dashboard-sync] realtime subscribed: developments-changes')
        }
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn('[dashboard-sync] realtime %s: developments-changes', status)
        }
      })

    return () => {
      supabase.removeChannel(channel)
    }
  }, [refreshApp, supabase, userId])

  if (loadState === 'error' && !dataReady) {
    return (
      <>
        <main
          className="purple-scroll dashboard-main"
          style={{
            minHeight: '100vh',
            overflowY: 'auto',
            scrollBehavior: 'smooth',
          }}
        >
          <div
            className="flex h-full flex-col items-center justify-center gap-4 px-8 text-center"
            style={{ minHeight: 'calc(100vh - 57px)' }}
          >
            <p className="text-sm text-white/50">
              {error ?? 'Something went wrong loading your thoughts.'}
            </p>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={handleRetryLoad}
                className="text-sm text-violet-400 transition-colors hover:text-violet-300"
              >
                Try again
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="text-sm text-white/40 transition-colors hover:text-white/60"
              >
                Reload page
              </button>
            </div>
          </div>
        </main>
      </>
    )
  }

  if (!dataReady) {
    return <DashboardLoading />
  }

  return (
    <>
      <main
        className="purple-scroll dashboard-main"
        style={{
          position: 'relative',
          minHeight: '100vh',
          overflowY: 'auto',
          scrollBehavior: 'smooth',
        }}
      >
        <div
          className="dashboard-main-inner"
          style={{
            position: 'relative',
            zIndex: 1,
            padding: '32px 40px',
            display: 'flex',
            flexDirection: 'column',
            gap: 40,
          }}
        >
          <DashboardWebGLAmbient ideaCount={allIdeas.length} />
          <div data-walkthrough="capture-bar">
            <DashboardCaptureSection
              onProcessingStart={(ideaId, ideaContent) => {
                useAppStore.getState().addProcessingIdea(ideaId, ideaContent)
                refreshApp()
              }}
            />
          </div>

          <DisplayNameChip show={showNameChip} />

          <ProcessingIndicator />

          <ConnectionRecalibrationBanner />

          <DashboardCatchUpZone
            briefing={briefing}
            developedCount={developedCount}
            connectionsFound={connectionsFound}
            displayName={displayName}
            question={dashboardQuestion}
            onQuestionResolved={handleQuestionResolved}
            onOpenIdea={ideaId => {
              const idea =
                allIdeas.find(i => i.id === ideaId) ??
                developedIdeas.find(i => i.id === ideaId)
              if (idea) {
                setBannerPanelIdea(idea)
                setBannerPanelOpen(true)
              }
            }}
          />

          <AllIdeas
            ideas={allIdeas}
            threads={view.threads}
            threadMemberships={threadMemberships}
            onRequestDelete={handleRequestDelete}
            feedbackActive={feedbackActive}
          />
        </div>
      </main>

      <DeleteIdeaDialog
        idea={deleteTarget}
        impact={deleteImpact}
        onClose={() => {
          setDeleteTarget(null)
          setDeleteImpact(null)
        }}
        onScheduled={handleDeleteScheduled}
      />

      <IdeaPanel
        idea={bannerPanelIdea}
        isOpen={bannerPanelOpen}
        onClose={() => setBannerPanelOpen(false)}
        feedbackActive={feedbackActive}
      />
    </>
  )
}
