import { create } from 'zustand'
import { createClient } from '@/lib/supabase/client'
import { waitForAuthenticatedUser } from '@/lib/supabase/wait-for-auth'
import { bootstrapApp, type AppBootstrapResult } from '@/lib/data/bootstrap-app'
import { bootstrapSlice, type AppStoreSlice } from '@/lib/data/bootstrap-slices'
import type { AppShellBootstrapResult } from '@/lib/data/bootstrap-shell'
import { fetchLatestProgressionByIdeaIds } from '@/lib/data/fetch-validator-output'
import { progressionMapToRecord } from '@/lib/data/progression-map'
import type { DashboardEdgeRow } from '@/lib/data/bootstrap-dashboard-core'
import {
  countEdgesTouchingIdeas,
  edgesForStore,
  edgesHaveEndpoints,
  mergeEdgesIntoStore,
  normIdeaId,
} from '@/lib/dashboard/wire-edges'
import { buildDashboardViewModel } from '@/lib/dashboard/build-dashboard-view-model'
import { asProgressionMap } from '@/lib/data/progression-map'
import {
  EDGE_RETRY_BASE_DELAY_MS,
  withBootstrapTimeout,
} from '@/lib/stores/bootstrap-guards'
import type { BootstrapOptions, PageLoadState } from '@/lib/stores/page-store-types'
import type { ProcessingIdea } from '@/lib/dashboard/processing-ideas'

type SliceReadyState = Record<AppStoreSlice, boolean>

const initialSliceReady: SliceReadyState = {
  synthesis: false,
  settings: false,
  archive: false,
}

const emptyApp: AppBootstrapResult = {
  activeIdeas: [],
  edgeNeighborIdeas: [],
  trashedIdeas: [],
  edges: [],
  developments: [],
  bridgeDevelopments: [],
  latestProgressions: {},
  threadMemberships: [],
  threads: [],
  syntheses: [],
  synthesisIdeas: [],
  settingsForm: {
    displayName: '',
    writingSamples: '',
    persona: [],
    primaryDomain: null,
    outputType: [],
    thinkingPhase: [],
    depthPreference: [],
    evidencePreference: [],
    preferredLanguage: 'en',
  },
  dormantIdeas: [],
  unreadCount: 0,
  feedbackActive: true,
}

type AppState = AppBootstrapResult & {
  userId: string | null
  userEmail: string
  unreadCount: number
  feedbackActive: boolean
  processingIdeas: ProcessingIdea[]
  loadState: PageLoadState
  error: string | null
  sliceReady: SliceReadyState
  progressionsReady: boolean
  addProcessingIdea: (ideaId: string, ideaContent: string | null) => void
  removeProcessingIdea: (ideaId: string) => void
  hydrateShellFromServer: (userId: string, userEmail: string, data: AppShellBootstrapResult) => void
  hydrateFromServer: (userId: string, userEmail: string, data: AppBootstrapResult) => void
  ensureSlice: (slice: AppStoreSlice) => Promise<void>
  ensureProgressions: () => Promise<void>
  bootstrap: (userId: string, options?: BootstrapOptions) => Promise<void>
  dismissEdge: (edgeId: string) => DashboardEdgeRow | null
  restoreEdge: (edge: DashboardEdgeRow) => void
  setEdgeFeedback: (edgeId: string, feedback: 'helpful' | 'not_helpful' | null) => void
  setEdgePinned: (edgeId: string, pinned: boolean) => void
  setEdgeInsight: (edgeId: string, insight: string, insightLocked?: boolean) => void
  setEdgeExcludedFromAgents: (edgeId: string, excluded: boolean) => void
  upsertEdge: (edge: DashboardEdgeRow) => void
  setUnreadCount: (count: number) => void
  reset: () => void
}

let bootstrapSeq = 0
let edgeBootstrapAttempts = 0
const MAX_EDGE_BOOTSTRAP_ATTEMPTS = 4
let edgeRetryTimer: ReturnType<typeof setTimeout> | null = null
const sliceFetchSeq: Record<AppStoreSlice, number> = {
  synthesis: 0,
  settings: 0,
  archive: 0,
}

/** Whether silent edge repair may still run (shared with dashboard/graph clients). */
export function canRetryEdgeBootstrap(): boolean {
  return edgeBootstrapAttempts < MAX_EDGE_BOOTSTRAP_ATTEMPTS
}

export function getEdgeBootstrapAttempts(): number {
  return edgeBootstrapAttempts
}

function scheduleSilentEdgeRetry(userId: string, attempt: number) {
  if (edgeRetryTimer) clearTimeout(edgeRetryTimer)
  const delay = EDGE_RETRY_BASE_DELAY_MS * Math.max(1, attempt)
  edgeRetryTimer = setTimeout(() => {
    edgeRetryTimer = null
    const state = useAppStore.getState()
    if (state.userId !== userId) return
    if (edgesHaveEndpoints(state.edges ?? [])) return
    if ((state.activeIdeas?.length ?? 0) === 0) return
    if (!canRetryEdgeBootstrap()) return
    void state.bootstrap(userId, { silent: true })
  }, delay)
}

let progressionsFetchSeq = 0

function markAllSlicesReady(): SliceReadyState {
  return { synthesis: true, settings: true, archive: true }
}

function applyShellHydrate(
  userId: string,
  userEmail: string,
  data: AppShellBootstrapResult,
  prev: ReturnType<typeof useAppStore.getState>
) {
  const rawEdges = data.edges ?? []
  const edges = mergeEdgesIntoStore(prev.edges ?? [], rawEdges)
  const edgesOk = edges.length > 0 && edgesHaveEndpoints(edges)
  const hasIdeas = (data.activeIdeas?.length ?? 0) > 0

  return {
    activeIdeas: data.activeIdeas ?? [],
    edgeNeighborIdeas: edges.length > 0 ? (data.edgeNeighborIdeas ?? []) : prev.edgeNeighborIdeas ?? [],
    trashedIdeas: data.trashedIdeas ?? [],
    edges,
    developments: data.developments ?? [],
    bridgeDevelopments: data.bridgeDevelopments ?? [],
    latestProgressions: data.latestProgressions ?? {},
    threadMemberships: data.threadMemberships ?? [],
    threads: data.threads ?? [],
    userId,
    userEmail,
    unreadCount: data.unreadCount,
    feedbackActive: data.feedbackActive,
    loadState: 'ready' as const,
    error: null,
  }
}

export const useAppStore = create<AppState>(set => ({
  ...emptyApp,
  userId: null,
  userEmail: '',
  unreadCount: 0,
  feedbackActive: true,
  processingIdeas: [],
  loadState: 'idle',
  error: null,
  sliceReady: { ...initialSliceReady },
  progressionsReady: false,

  addProcessingIdea: (ideaId, ideaContent) => {
    set(state => {
      if (state.processingIdeas.some(item => item.ideaId === ideaId)) return state
      return {
        processingIdeas: [...state.processingIdeas, { ideaId, ideaContent }],
      }
    })
  },

  removeProcessingIdea: ideaId => {
    set(state => ({
      processingIdeas: state.processingIdeas.filter(item => item.ideaId !== ideaId),
    }))
  },

  reset: () => {
    if (edgeRetryTimer) {
      clearTimeout(edgeRetryTimer)
      edgeRetryTimer = null
    }
    edgeBootstrapAttempts = 0
    set({
      ...emptyApp,
      userId: null,
      userEmail: '',
      unreadCount: 0,
      feedbackActive: true,
      processingIdeas: [],
      loadState: 'idle',
      error: null,
      sliceReady: { ...initialSliceReady },
      progressionsReady: false,
    })
  },

  hydrateShellFromServer: (userId, userEmail, data) => {
    const prev = useAppStore.getState()
    const shellUpdate = applyShellHydrate(userId, userEmail, data, prev)
    const hasIdeas = (data.activeIdeas?.length ?? 0) > 0
    const edgesOk = shellUpdate.edges.length > 0 && edgesHaveEndpoints(shellUpdate.edges)

    set({
      ...prev,
      ...shellUpdate,
      // Preserve route slices already loaded in this client session.
      syntheses: prev.syntheses,
      synthesisIdeas: prev.synthesisIdeas,
      settingsForm: prev.settingsForm,
      dormantIdeas: prev.dormantIdeas,
      sliceReady: prev.sliceReady,
    })

    if (hasIdeas && !edgesOk) {
      edgeBootstrapAttempts = 0
    }
  },

  hydrateFromServer: (userId, userEmail, data) => {
    const prev = useAppStore.getState()
    const rawEdges = data.edges ?? []
    const edges = mergeEdgesIntoStore(prev.edges ?? [], rawEdges)
    const edgesOk = edges.length > 0 && edgesHaveEndpoints(edges)
    const hasIdeas = (data.activeIdeas?.length ?? 0) > 0
    if (rawEdges.length > 0 && edges.length < rawEdges.length) {
      console.warn(
        '[app-store] hydrate: dropped %d poisoned edge rows (%d kept) — will client-bootstrap if needed',
        rawEdges.length - edges.length,
        edges.length
      )
    } else if (rawEdges.length > 0 && edges.length === 0) {
      console.warn(
        '[app-store] hydrate: ignoring %d edges without endpoints — will client-bootstrap',
        rawEdges.length
      )
    }
    // SSR payload is authoritative for ideas. Mark ready even without edges so
    // Thought Library never hangs on a skeleton; edges refresh in background.
    set({
      ...data,
      activeIdeas: data.activeIdeas ?? [],
      edgeNeighborIdeas: edges.length > 0 ? (data.edgeNeighborIdeas ?? []) : [],
      edges,
      latestProgressions: data.latestProgressions ?? {},
      userId,
      userEmail,
      unreadCount: data.unreadCount,
      feedbackActive: data.feedbackActive,
      loadState: 'ready',
      error: null,
      sliceReady: markAllSlicesReady(),
      progressionsReady: true,
    })
    if (hasIdeas && !edgesOk) {
      edgeBootstrapAttempts = 0
    }
  },

  ensureProgressions: async () => {
    const state = useAppStore.getState()
    if (state.progressionsReady || !state.userId) return

    const ideaIds = Array.from(
      new Set([...(state.activeIdeas ?? []), ...(state.edgeNeighborIdeas ?? [])].map(i => i.id))
    )
    if (ideaIds.length === 0) {
      set({ progressionsReady: true })
      return
    }

    const seq = ++progressionsFetchSeq
    try {
      const supabase = createClient()
      const user = await waitForAuthenticatedUser(supabase, state.userId)
      if (seq !== progressionsFetchSeq || !user) return

      const latestProgressions = progressionMapToRecord(
        await fetchLatestProgressionByIdeaIds(supabase, ideaIds)
      )
      if (seq !== progressionsFetchSeq) return

      set(prev => ({
        latestProgressions: { ...prev.latestProgressions, ...latestProgressions },
        progressionsReady: true,
      }))
    } catch (err) {
      console.error('[app-store] ensureProgressions:', err)
      if (seq === progressionsFetchSeq) {
        set({ progressionsReady: true })
      }
    }
  },

  ensureSlice: async slice => {
    const state = useAppStore.getState()
    if (state.sliceReady[slice]) return
    const userId = state.userId
    if (!userId) return

    const seq = ++sliceFetchSeq[slice]
    try {
      const supabase = createClient()
      const user = await waitForAuthenticatedUser(supabase, userId)
      if (seq !== sliceFetchSeq[slice] || !user) return

      const result = await bootstrapSlice(supabase, userId, slice)
      if (seq !== sliceFetchSeq[slice]) return

      set(prev => {
        if (prev.sliceReady[slice]) return prev
        if (result.synthesis) {
          return {
            ...prev,
            syntheses: result.synthesis.syntheses,
            synthesisIdeas: result.synthesis.synthesisIdeas,
            sliceReady: { ...prev.sliceReady, synthesis: true },
          }
        }
        if (result.settings) {
          return {
            ...prev,
            settingsForm: result.settings.settingsForm,
            sliceReady: { ...prev.sliceReady, settings: true },
          }
        }
        if (result.archive) {
          return {
            ...prev,
            dormantIdeas: result.archive.dormantIdeas,
            sliceReady: { ...prev.sliceReady, archive: true },
          }
        }
        return { ...prev, sliceReady: { ...prev.sliceReady, [slice]: true } }
      })
    } catch (err) {
      console.error(`[app-store] ensureSlice(${slice}):`, err)
    }
  },

  dismissEdge: (edgeId: string): DashboardEdgeRow | null => {
    let removed: DashboardEdgeRow | null = null
    set((prev) => {
      const edge = (prev.edges ?? []).find((e: DashboardEdgeRow) => e.id === edgeId) ?? null
      if (!edge) return prev
      removed = edge
      const sourceNorm = normIdeaId(edge.source_idea_id)
      const targetNorm = normIdeaId(edge.target_idea_id)
      return {
        edges: (prev.edges ?? []).filter((e: DashboardEdgeRow) => e.id !== edgeId),
        activeIdeas: (prev.activeIdeas ?? []).map((idea) => {
          const idNorm = normIdeaId(idea.id)
          if (idNorm !== sourceNorm && idNorm !== targetNorm) return idea
          const count =
            typeof idea.connection_count === 'number' && Number.isFinite(idea.connection_count)
              ? idea.connection_count
              : 0
          return { ...idea, connection_count: Math.max(0, count - 1) }
        }),
      }
    })
    return removed
  },

  restoreEdge: (edge: DashboardEdgeRow) => {
    set((prev) => {
      if ((prev.edges ?? []).some((e: DashboardEdgeRow) => e.id === edge.id)) return prev
      const sourceNorm = normIdeaId(edge.source_idea_id)
      const targetNorm = normIdeaId(edge.target_idea_id)
      const restored: DashboardEdgeRow = {
        ...edge,
        archived_at: null,
        feedback: null,
      }
      return {
        edges: [...(prev.edges ?? []), restored],
        activeIdeas: (prev.activeIdeas ?? []).map((idea) => {
          const idNorm = normIdeaId(idea.id)
          if (idNorm !== sourceNorm && idNorm !== targetNorm) return idea
          const count =
            typeof idea.connection_count === 'number' && Number.isFinite(idea.connection_count)
              ? idea.connection_count
              : 0
          return { ...idea, connection_count: count + 1 }
        }),
      }
    })
  },

  setEdgeFeedback: (edgeId: string, feedback: 'helpful' | 'not_helpful' | null) => {
    set((prev) => ({
      edges: (prev.edges ?? []).map((e: DashboardEdgeRow) =>
        e.id === edgeId ? { ...e, feedback } : e
      ),
    }))
  },

  setEdgePinned: (edgeId: string, pinned: boolean) => {
    set((prev) => ({
      edges: (prev.edges ?? []).map((e: DashboardEdgeRow) =>
        e.id === edgeId ? { ...e, user_pinned: pinned } : e
      ),
    }))
  },

  setEdgeInsight: (edgeId: string, insight: string, insightLocked = true) => {
    set((prev) => ({
      edges: (prev.edges ?? []).map((e: DashboardEdgeRow) =>
        e.id === edgeId
          ? { ...e, insight, insight_locked: insightLocked }
          : e
      ),
    }))
  },

  setEdgeExcludedFromAgents: (edgeId: string, excluded: boolean) => {
    set((prev) => ({
      edges: (prev.edges ?? []).map((e: DashboardEdgeRow) =>
        e.id === edgeId ? { ...e, exclude_from_agents: excluded } : e
      ),
    }))
  },

  upsertEdge: (edge: DashboardEdgeRow) => {
    set((prev) => {
      const existing = (prev.edges ?? []).find((e: DashboardEdgeRow) => e.id === edge.id)
      const sourceNorm = normIdeaId(edge.source_idea_id)
      const targetNorm = normIdeaId(edge.target_idea_id)
      if (existing) {
        return {
          edges: (prev.edges ?? []).map((e: DashboardEdgeRow) =>
            e.id === edge.id ? { ...e, ...edge } : e
          ),
        }
      }
      return {
        edges: [...(prev.edges ?? []), edge],
        activeIdeas: (prev.activeIdeas ?? []).map((idea) => {
          const idNorm = normIdeaId(idea.id)
          if (idNorm !== sourceNorm && idNorm !== targetNorm) return idea
          const count =
            typeof idea.connection_count === 'number' && Number.isFinite(idea.connection_count)
              ? idea.connection_count
              : 0
          return { ...idea, connection_count: count + 1 }
        }),
      }
    })
  },

  setUnreadCount: (count) => {
    set({ unreadCount: Math.max(0, Math.floor(count)) })
  },

  bootstrap: async (userId, options) => {
    const seq = ++bootstrapSeq
    const silent = options?.silent === true
    if (!silent) {
      set({ loadState: 'loading', error: null, userId })
    } else {
      set({ userId, error: null })
    }
    try {
      const supabase = createClient()
      const user = await waitForAuthenticatedUser(supabase, userId)
      if (seq !== bootstrapSeq) return
      if (!user) {
        console.error('[app-store] user session null — skipping update')
        if (silent) {
          const prev = useAppStore.getState()
          // Never leave the UI stuck on loading when silent refresh fails.
          if (edgesHaveEndpoints(prev.edges ?? []) || (prev.activeIdeas?.length ?? 0) > 0) {
            set({ loadState: 'ready', error: null })
          } else if (prev.loadState === 'loading' || prev.loadState === 'idle') {
            set({
              loadState: 'error',
              error: 'Session expired. Please refresh.',
            })
          }
          return
        }
        set({
          ...emptyApp,
          userId,
          userEmail: '',
          loadState: 'error',
          error: 'Session expired. Please refresh.',
        })
        return
      }

      const data = await withBootstrapTimeout(bootstrapApp(supabase, userId))
      if (seq !== bootstrapSeq) return
      const wired = countEdgesTouchingIdeas(data.activeIdeas, data.edges)
      console.log(
        '[app-store] bootstrap ok ideas=%d edges=%d neighbors=%d wired=%d',
        data.activeIdeas.length,
        data.edges.length,
        data.edgeNeighborIdeas?.length ?? 0,
        wired
      )
      if (data.edges.length > 0 && wired === 0) {
        console.error(
          '[app-store] edges present but none match active idea ids — sample edge:',
          data.edges[0]
        )
      }
      if (seq !== bootstrapSeq) return
      const prev = useAppStore.getState()
      const rawEdges = data.edges ?? []
      const edgesStored = mergeEdgesIntoStore(prev.edges ?? [], rawEdges)
      if ((rawEdges.length === 0 || !edgesHaveEndpoints(edgesForStore(rawEdges))) && edgesStored.length > 0) {
        console.warn(
          '[app-store] bootstrap incoming edges empty/poisoned — kept %d edges already in store',
          edgesStored.length
        )
      }
      if (rawEdges.length > 0 && edgesStored.length < rawEdges.length) {
        console.warn(
          '[app-store] bootstrap: dropped %d edge rows without endpoints (%d kept)',
          rawEdges.length - edgesStored.length,
          edgesStored.length
        )
      }
      if (rawEdges.length > 0 && edgesStored.length === 0) {
        console.error(
          '[app-store] bootstrap returned edges without endpoints — sample:',
          rawEdges[0]
        )
      }
      const view = buildDashboardViewModel(
        data.activeIdeas ?? [],
        edgesStored,
        data.developments ?? [],
        data.trashedIdeas ?? [],
        null,
        data.edgeNeighborIdeas ?? [],
        Date.now(),
        data.bridgeDevelopments ?? [],
        asProgressionMap(data.latestProgressions),
        data.threadMemberships ?? [],
        data.threads ?? []
      )
      const ideasWithConnections = view.allIdeas.filter(i => i.connectionCount > 0).length
      console.log(
        '[app-store] store edges=%d ideasWithConnections=%d (wired=%d)',
        edgesStored.length,
        ideasWithConnections,
        wired
      )
      if (edgesStored.length > 0 && wired > 0 && ideasWithConnections === 0) {
        console.error(
          '[app-store] edges wired but view model connectionCount is 0 — sample idea:',
          view.allIdeas[0]?.id,
          'sample edge:',
          edgesStored[0]
        )
      }

      const activeIdeas =
        (data.activeIdeas?.length ?? 0) > 0
          ? (data.activeIdeas ?? [])
          : (prev.activeIdeas?.length ?? 0) > 0
            ? prev.activeIdeas
            : []
      const edgesOk = edgesStored.length > 0 && edgesHaveEndpoints(edgesStored)
      const hasIdeas = activeIdeas.length > 0
      if (edgesOk) {
        edgeBootstrapAttempts = 0
        if (edgeRetryTimer) {
          clearTimeout(edgeRetryTimer)
          edgeRetryTimer = null
        }
      } else if (hasIdeas) {
        edgeBootstrapAttempts += 1
        console.warn(
          '[app-store] bootstrap: %d ideas but 0 edges (attempt %d/%d) — keeping UI ready, silent retry',
          activeIdeas.length,
          edgeBootstrapAttempts,
          MAX_EDGE_BOOTSTRAP_ATTEMPTS
        )
      }
      const retryEdges =
        hasIdeas && !edgesOk && edgeBootstrapAttempts < MAX_EDGE_BOOTSTRAP_ATTEMPTS

      const {
        activeIdeas: _activeIdeas,
        edgeNeighborIdeas: _neighbors,
        edges: _edges,
        ...bootstrapRest
      } = data

      // Never flip back to `idle` for missing edges — that re-shows the MotionRoot
      // skeleton forever if the next fetch hangs. Keep ready; repair in background.
      set({
        ...bootstrapRest,
        activeIdeas,
        edgeNeighborIdeas: edgesOk
          ? (data.edgeNeighborIdeas ?? prev.edgeNeighborIdeas ?? [])
          : (prev.edgeNeighborIdeas ?? []),
        edges: edgesStored,
        loadState: 'ready',
        error: null,
        userId,
        userEmail: user.email ?? '',
        unreadCount: data.unreadCount,
        feedbackActive: data.feedbackActive,
        sliceReady: markAllSlicesReady(),
        progressionsReady: true,
      })

      if (retryEdges) {
        scheduleSilentEdgeRetry(userId, edgeBootstrapAttempts)
      }
    } catch (e) {
      if (seq !== bootstrapSeq) return
      const message = e instanceof Error ? e.message : 'Failed to load app data'
      console.error('[app-store] bootstrap:', e)
      const prev = useAppStore.getState()
      const canShow =
        edgesHaveEndpoints(prev.edges ?? []) || (prev.activeIdeas?.length ?? 0) > 0
      if (silent || canShow) {
        set({
          error: canShow ? null : message,
          // Prefer showing what we have over an infinite skeleton.
          loadState: canShow ? 'ready' : 'error',
          userId,
        })
        return
      }
      set({
        ...emptyApp,
        userId,
        userEmail: '',
        loadState: 'error',
        error: message,
      })
    }
  },
}))
