'use client'

import React, { Component, type ReactNode, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { GraphLayoutSync } from '@/lib/graph/layout-sync'
import { applySavedPositions } from './graph-layout-persistence'
import dynamic from 'next/dynamic'
import { AnimatePresence, motion } from 'framer-motion'
import ConnectionInsightFeedback from '@/app/dashboard/_components/ConnectionInsightFeedback'
import ConnectionInsightEditor from '@/app/dashboard/_components/ConnectionInsightEditor'
import ConnectionOriginBadge from '@/app/dashboard/_components/ConnectionOriginBadge'
import FormConnectionDialog from '@/app/dashboard/_components/FormConnectionDialog'
import DevelopmentModal from '@/app/dashboard/_components/DevelopmentModal'
import type { Development } from '@/app/dashboard/_components/types'
import { animations } from '@/lib/animations'
import { colors, glass } from '@/lib/design-tokens'
import { useAppStore } from '@/lib/stores/app-store'
import type { DashboardEdgeRow } from '@/lib/data/bootstrap-dashboard-core'
import { emitConnectionTrustNote } from '@/lib/connections/trust-note'
import { connectionCaption, isRenderableClaim, claimInsightForAgents, relationshipGloss } from '@/lib/claims'
import { useGraphTopBarStore } from '@/lib/stores/graph-topbar-store'
import {
  buildGraph,
  getThemeColor,
  nodeFromGraph,
  rgba,
  truncateWords,
} from './graph-data-adapter'
import { recomputeVisible, toggleParentCluster } from './graph-cluster-controller'
import {
  cancelRuntimeDrags,
  setRuntimeClusters,
  setRuntimeFilters,
  setRuntimeHighlights,
  setRuntimeSelection,
} from './graph-runtime-controller'
import { presettleBodies, writeBodiesToGraph } from './graph-layout'
import { reconcileGraphData, deterministicNodePosition } from './graph-reconciliation'
import type {
  EdgeProp,
  GraphEdge,
  GraphNode,
  GraphRuntime,
  IdeaProp,
} from './graph-types'
import GraphOverlayCanvas from './GraphOverlayCanvas'
import type { SigmaInstance } from './GraphSigmaCanvas'

/**
 * The sigma renderer is dynamically imported (ssr: false) so sigma/graphology
 * WebGL code never runs on the server, and an error boundary guarantees a
 * graceful fallback if WebGL fails at runtime — the same pattern as
 * components/home/HomeNeuralBackground.tsx.
 */
const GraphSigmaCanvas = dynamic(() => import('./GraphSigmaCanvas'), {
  ssr: false,
})

class WebGLErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error('[graph] WebGL knowledge graph failed, showing fallback:', error)
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

function detectWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext('webgl2') || canvas.getContext('webgl'))
    )
  } catch {
    return false
  }
}

/**
 * WebGL support is a browser capability, not component state: it needs `window`,
 * never changes, and must stay 'pending' on the server. Reading it through a
 * store keeps it out of render and out of a set-state-in-effect.
 */
let webglSupport: 'pending' | 'webgl' | 'unavailable' = 'pending'
const webglStore = {
  subscribe: () => () => {},
  getSnapshot: (): 'webgl' | 'unavailable' => {
    if (webglSupport === 'pending') webglSupport = detectWebGL() ? 'webgl' : 'unavailable'
    return webglSupport
  },
  getServerSnapshot: (): 'pending' => 'pending',
}

/**
 * Staleness is a wall-clock read, not a render input. Cached module-side and
 * refreshed on an interval so the "untouched 30+ days" count never calls
 * Date.now() during render.
 */
let staleClockNow = Date.now()
const staleClock = {
  subscribe: (onChange: () => void) => {
    const id = window.setInterval(() => {
      staleClockNow = Date.now()
      onChange()
    }, 60_000)
    return () => window.clearInterval(id)
  },
  getSnapshot: () => staleClockNow,
}

function createRuntime(): GraphRuntime {
  return {
    graph: buildGraph([], [], new Set()),
    bodies: new Map(),
    frameCount: 0,
    visibleNodeIds: new Set(),
    visibleEdges: [],
    visibleEdgeByKey: new Map(),
    dragNodeId: null,
    linkDrag: null,
    edgeRewire: null,
    expanding: new Map(),
    collapsing: new Map(),
    collapsedClusters: new Set(),
    collapsingClusters: new Set(),
    ripple: { active: false, x: 0, y: 0, startTime: 0 },
    search: '',
    contraFilter: false,
    evidenceFilter: 'all',
    selectedNodeId: null,
    hoveredNodeId: null,
    hoveredEdgeKey: null,
    highlightedIds: new Set(),
    highlightStartTime: 0,
    selectionStartTime: 0,
    discoveryEdgeDelays: new Map(),
    bridgeEdgeKey: null,
    themeHalos: [],
    themeHaloNextRecomputeAt: 0,
  }
}

export type KnowledgeGraphActions = {
  focusNodeById: (id: string) => void
  resetView: () => void
  clearSelection: () => void
}

export type KnowledgeGraphSelectionDetail = {
  nodeId: string
  label: string
  insight: string | null
  relationshipType: string | null
  hasContradiction: boolean
  connectionCount: number
}

export default function KnowledgeGraph({
  ideas,
  edges: edgeProps,
  developments,
  searchValue,
  onSearchChange,
  showInsights,
  setShowInsights,
  autoContradiction,
  highlightedIds,
  embedMode = false,
  canvasBackground,
  onReady,
  onSelectedNodeChange,
  onSelectionDetail,
}: {
  ideas: IdeaProp[]
  edges: EdgeProp[]
  developments: Development[]
  searchValue: string
  onSearchChange: (value: string) => void
  showInsights: boolean
  setShowInsights: React.Dispatch<React.SetStateAction<boolean>>
  autoContradiction?: boolean
  highlightedIds?: Set<string>
  /** Hides production chrome (status bar, reset) for embedded demo layouts. */
  embedMode?: boolean
  /** Override the canvas fill (e.g. transparent for onboarding overlays). */
  canvasBackground?: string
  onReady?: (actions: KnowledgeGraphActions) => void
  onSelectedNodeChange?: (nodeId: string | null) => void
  /** Embed demo: insight payload for the documentary panel (no side panel). */
  onSelectionDetail?: (detail: KnowledgeGraphSelectionDetail | null) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)

  const [runtimeController] = useState(() => {
    const mutableRuntime = createRuntime()
    return { getRuntime: () => mutableRuntime }
  })
  const runtime = runtimeController.getRuntime()
  const [layout] = useState(() => new GraphLayoutSync())
  const layoutStatus = useSyncExternalStore(layout.subscribe, layout.getStatus, () => 'loading')
  const layoutReady = embedMode || layoutStatus !== 'loading'
  useEffect(() => {
    if (embedMode) return
    const refresh = () => { void layout.load() }
    refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    return () => { window.removeEventListener('focus', refresh); window.removeEventListener('online', refresh); layout.dispose() }
  }, [layout, embedMode])

  const selectedNodeIdRef = useRef<string | null>(null)
  const showInsightsRef = useRef(false)
  const devPanelOpenRef = useRef(false)
  const onSearchChangeRef = useRef(onSearchChange)
  const setShowInsightsRef = useRef(setShowInsights)
  useEffect(() => {
    onSearchChangeRef.current = onSearchChange
    setShowInsightsRef.current = setShowInsights
  }, [onSearchChange, setShowInsights])

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const [hoveredNode, setHoveredNode] = useState<GraphNode | null>(null)
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0, flipLeft: false })
  const [contraFilter, setContraFilter] = useState(false)
  const evidenceFilter = useGraphTopBarStore(s => s.evidenceFilter)
  const [graphVersion, setGraphVersion] = useState(0)
  const [devPanelOpen, setDevPanelOpen] = useState(false)
  const [devPanelNode, setDevPanelNode] = useState<GraphNode | null>(null)
  const [devPanelDevelopment, setDevPanelDevelopment] = useState<Development | null>(null)
  const [collapsedClusters, setCollapsedClusters] = useState<Set<string>>(new Set())
  const [collapsingClusters, setCollapsingClusters] = useState<Set<string>>(new Set())
  const [sigmaInstance, setSigmaInstance] = useState<SigmaInstance | null>(null)
  const webglMode = useSyncExternalStore(
    webglStore.subscribe,
    webglStore.getSnapshot,
    webglStore.getServerSnapshot
  )
  const nowMs = useSyncExternalStore(staleClock.subscribe, staleClock.getSnapshot, staleClock.getSnapshot)
  const [formOpen, setFormOpen] = useState(false)
  const [pickLinkMode, setPickLinkMode] = useState(false)
  const [linkBusy, setLinkBusy] = useState(false)
  const [linkError, setLinkError] = useState<string | null>(null)

  const developmentByIdeaId = useMemo(
    () => new Map(developments.map(d => [d.idea_id, d])),
    [developments]
  )

  const latestDevelopmentIdeaIds = useMemo(
    () => new Set(developments.map((d) => d.idea_id)),
    [developments]
  )

  // Reconcile data without discarding spatial memory or rebuilding on resize.
  useEffect(() => {
    function initializeGraph() {
      if (!layoutReady) return
      const graph = buildGraph(ideas, edgeProps, latestDevelopmentIdeaIds)
      const initialLoad = runtime.graph.order === 0
      const previousIds = new Set(runtime.graph.nodes())
      reconcileGraphData(runtime, graph)
      runtime.themeHaloNextRecomputeAt = 0
      for (const idea of ideas) {
        if (idea.is_parent && !previousIds.has(idea.id)) runtime.collapsedClusters.add(idea.id)
      }
      recomputeVisible(runtime)
      // Settle the layout synchronously, off-screen, before the graph is ever
      // painted — otherwise the random initial scatter plays out on-screen as
      // every node visibly scrambling for its place. The live loop then starts
      // in the calm maintenance phase, which only resolves overlaps.
      if (!embedMode) applySavedPositions(runtime, layout)
      if (initialLoad) presettleBodies(runtime)
      if (!embedMode) applySavedPositions(runtime, layout)
      writeBodiesToGraph(runtime)
      runtime.frameCount = 501
      setCollapsedClusters(new Set(runtime.collapsedClusters))
      setCollapsingClusters(new Set(runtime.collapsingClusters))
      setGraphVersion(v => v + 1)
    }
    initializeGraph()
  }, [ideas, edgeProps, latestDevelopmentIdeaIds, runtime, layoutReady, layout, embedMode])

  // ---- Runtime syncs (the old *Ref mirror effects) ----
  useEffect(() => {
    setRuntimeFilters(runtime, { search: searchValue, contraFilter, evidenceFilter })
  }, [searchValue, contraFilter, evidenceFilter, runtime])

  useEffect(() => {
    showInsightsRef.current = showInsights
  }, [showInsights])

  useEffect(() => {
    setRuntimeClusters(runtime, collapsedClusters, collapsingClusters)
  }, [collapsedClusters, collapsingClusters, graphVersion, runtime])

  useEffect(() => {
    setRuntimeHighlights(runtime, highlightedIds ?? new Set<string>(), performance.now())
  }, [highlightedIds, runtime])

  // Auto-select + focus the first highlighted id, exactly once per highlight
  // set (guarded so it doesn't refire every render).
  const appliedHighlightRef = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!highlightedIds || highlightedIds.size === 0) return
    if (graphVersion === 0) return
    if (appliedHighlightRef.current === highlightedIds) return
    const firstId = [...highlightedIds][0]
    if (!runtime.graph.hasNode(firstId)) return
    setSelectedNodeId(firstId)
    if (sigmaInstance) {
      appliedHighlightRef.current = highlightedIds
      const display = sigmaInstance.getNodeDisplayData(firstId)
      if (display) {
        sigmaInstance
          .getCamera()
          .animate({ x: display.x, y: display.y, ratio: 1 / 1.6 }, { duration: 600 })
      }
    }
  }, [highlightedIds, graphVersion, sigmaInstance, runtime])

  useEffect(() => {
    if (!autoContradiction) return
    // Step 1 -- let the graph render and settle first
    const t1 = setTimeout(() => {
      setShowInsights(true)
    }, 400)
    // Step 2 -- turn on contradiction filter after insights panel has animated in
    const t2 = setTimeout(() => {
      setContraFilter(true)
    }, 750)
    return () => {
      clearTimeout(t1)
      clearTimeout(t2)
    }
  }, [autoContradiction, setShowInsights])

  useEffect(() => {
    selectedNodeIdRef.current = selectedNodeId
    setRuntimeSelection(runtime, selectedNodeId)
  }, [selectedNodeId, runtime])

  useEffect(() => {
    devPanelOpenRef.current = devPanelOpen
  }, [devPanelOpen])

  useEffect(() => {
    setDevPanelOpen(false)
  }, [selectedNodeId])

  useEffect(() => {
    if (!devPanelOpen) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        setDevPanelOpen(false)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [devPanelOpen])

  // Escape priority: pick-link -> form dialog handled by dialog -> dev modal -> deselect -> insights -> search
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        if (cancelRuntimeDrags(runtime)) return
        if (pickLinkMode) {
          setPickLinkMode(false)
          setLinkError(null)
          return
        }
        if (formOpen) {
          setFormOpen(false)
          return
        }
        if (devPanelOpenRef.current) { setDevPanelOpen(false); return }
        if (selectedNodeIdRef.current) { setSelectedNodeId(null); return }
        if (showInsightsRef.current) { setShowInsightsRef.current(false); return }
        onSearchChangeRef.current('')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pickLinkMode, formOpen, runtime])

  const selectedNode = useMemo(
    () => {
      if (!selectedNodeId) return null
      if (!runtime.graph.hasNode(selectedNodeId)) return null
      return nodeFromGraph(runtime.graph, selectedNodeId)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedNodeId, graphVersion]
  )

  const activeDevelopment = selectedNode ? developmentByIdeaId.get(selectedNode.id) : undefined
  const devPanelAngles =
    devPanelDevelopment?.development_mode === 'analytical' || devPanelDevelopment?.development_mode === 'conceptual'
      ? devPanelDevelopment?.mode_output?.pressure_question ? [devPanelDevelopment.mode_output.pressure_question] : []
      : devPanelDevelopment?.suggested_angles?.split('\n\n').filter(Boolean) ?? []

  useEffect(() => {
    if (devPanelOpen && selectedNode && activeDevelopment) {
      setDevPanelNode(selectedNode)
      setDevPanelDevelopment(activeDevelopment)
    }
  }, [devPanelOpen, selectedNode, activeDevelopment])

  const contradictionIdeas = ideas.filter(i => i.contradiction_flag).length
  const contradictionEdges = edgeProps.filter(e => e.contradiction).length
  const weakEdges = edgeProps.filter(e => (e.strength_score ?? 0) < 0.35 && !e.contradiction).length
  const staleIdeas = ideas.filter(i => {
    if (!i.last_agent_run) return true
    const days = (nowMs - new Date(i.last_agent_run).getTime()) / 86400000
    return days > 30
  }).length

  const allNodes: GraphNode[] = []
  runtime.graph.forEachNode(id => {
    allNodes.push(nodeFromGraph(runtime.graph, id))
  })

  const connectedPairs: Array<{ edge: GraphEdge; otherNode: GraphNode }> = []
  if (selectedNode) {
    const nodeMap = new Map(allNodes.map(n => [n.id, n]))
    runtime.graph.forEachEdge((key, attrs, source, target) => {
      if (attrs.virtual) return
      if (source === selectedNode.id || target === selectedNode.id) {
        const otherId = source === selectedNode.id ? target : source
        const other = nodeMap.get(otherId)
        if (other) {
          connectedPairs.push({
            edge: {
              id: attrs.db_edge_id || key,
              source,
              target,
              strength_score: attrs.strength_score,
              contradiction: attrs.contradiction,
              contradiction_reason: attrs.contradiction_reason,
              insight: attrs.insight,
              insight_score: attrs.insight_score,
              feedback: attrs.feedback,
              relationship_type: attrs.relationship_type,
              user_pinned: attrs.user_pinned,
              origin: attrs.origin,
            },
            otherNode: other,
          })
        }
      }
    })
    connectedPairs.sort((a, b) => b.edge.strength_score - a.edge.strength_score)
  }

  const panelHighlightIds = highlightedIds ?? new Set<string>()
  const hasPinnedConnections = panelHighlightIds.size > 0 && connectedPairs.some(p => panelHighlightIds.has(p.otherNode.id))
  const pinnedPairs = hasPinnedConnections ? connectedPairs.filter(p => panelHighlightIds.has(p.otherNode.id)) : []
  const remainingPairs = hasPinnedConnections ? connectedPairs.filter(p => !panelHighlightIds.has(p.otherNode.id)) : connectedPairs

  const hasContradictionWarning =
    !!selectedNode &&
    (selectedNode.contradiction_flag || connectedPairs.some(pair => pair.edge.contradiction))

  const topConnected = [...allNodes]
    .sort((a, b) => b.connectionCount - a.connectionCount)
    .slice(0, 3)

  const clusterBreakdown = Array.from(
    allNodes.reduce<Map<string, { count: number; color: string }>>((acc, node) => {
      const existing = acc.get(node.cluster)
      if (existing) {
        existing.count += 1
      } else {
        acc.set(node.cluster, { count: 1, color: getThemeColor(node.cluster) })
      }
      return acc
    }, new Map()).entries()
  )
  const sortedClusterBreakdown = [...clusterBreakdown].sort((a, b) => b[1].count - a[1].count)
  const visibleClusterBreakdown = sortedClusterBreakdown.slice(0, 8)
  const hiddenClusterCount = Math.max(0, sortedClusterBreakdown.length - visibleClusterBreakdown.length)

  const upsertEdge = useAppStore((s) => s.upsertEdge)
  const storeUserId = useAppStore((s) => s.userId)

  const [dragHintVisible, setDragHintVisible] = useState(false)
  useEffect(() => {
    if (embedMode || ideas.length === 0) return
    try {
      if (localStorage.getItem('aevron.graph.dragConnectHint') === '1') return
      setDragHintVisible(true)
      const t = window.setTimeout(() => {
        setDragHintVisible(false)
        localStorage.setItem('aevron.graph.dragConnectHint', '1')
      }, 6000)
      return () => clearTimeout(t)
    } catch {
      // private mode — skip persistence
    }
  }, [embedMode, ideas.length])

  useEffect(() => {
    if (!linkError) return
    const t = window.setTimeout(() => setLinkError(null), 4000)
    return () => clearTimeout(t)
  }, [linkError])

  const silentRefresh = useCallback(() => {
    const uid = storeUserId ?? useAppStore.getState().userId
    if (uid) void useAppStore.getState().bootstrap(uid, { silent: true })
  }, [storeUserId])

  const mapApiEdgeToRow = useCallback(
    (edge: {
      id: string
      source_idea_id: string
      target_idea_id: string
      strength_score: number | null
      contradiction: boolean | null
      contradiction_reason?: string | null
      insight: string | null
      insight_score: number | null
      feedback: 'helpful' | 'not_helpful' | null
      relationship_type: string | null
      origin?: string | null
      user_pinned?: boolean | null
      archived_at?: string | null
    }): DashboardEdgeRow => ({
      id: edge.id,
      source_idea_id: edge.source_idea_id,
      target_idea_id: edge.target_idea_id,
      strength_score: edge.strength_score,
      contradiction: edge.contradiction,
      contradiction_reason: edge.contradiction_reason ?? null,
      insight: edge.insight,
      insight_score: edge.insight_score,
      feedback: edge.feedback,
      relationship_type: edge.relationship_type,
      archived_at: edge.archived_at ?? null,
      user_pinned: edge.user_pinned ?? true,
      origin: edge.origin ?? 'user',
    }),
    []
  )

  const formConnectionToTarget = useCallback(
    async (sourceIdeaId: string, targetIdeaId: string) => {
      if (linkBusy || sourceIdeaId === targetIdeaId) return
      setLinkBusy(true)
      setLinkError(null)
      try {
        const res = await fetch('/api/connections/form', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            source_idea_id: sourceIdeaId,
            target_idea_id: targetIdeaId,
          }),
        })
        const body = await res.json().catch(() => null)
        if (!res.ok) {
          throw new Error(body?.error ?? 'Could not create connection')
        }
        const edge = body?.edge as {
          id: string
          source_idea_id: string
          target_idea_id: string
          strength_score: number | null
          contradiction: boolean | null
          insight: string | null
          insight_score: number | null
          feedback: 'helpful' | 'not_helpful' | null
          relationship_type: string | null
          origin: string
        }
        upsertEdge(mapApiEdgeToRow({ ...edge, user_pinned: true }))
        setPickLinkMode(false)
        setFormOpen(false)
        emitConnectionTrustNote('form')
      } catch (e) {
        setLinkError(e instanceof Error ? e.message : 'Could not create connection')
      } finally {
        setLinkBusy(false)
      }
    },
    [linkBusy, upsertEdge, mapApiEdgeToRow]
  )

  const reparentIdea = useCallback(
    async (childIdeaId: string, parentIdeaId: string) => {
      if (linkBusy || childIdeaId === parentIdeaId) return
      setLinkBusy(true)
      setLinkError(null)
      try {
        const res = await fetch('/api/ideas/reparent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            child_idea_id: childIdeaId,
            parent_idea_id: parentIdeaId,
          }),
        })
        const body = await res.json().catch(() => null)
        if (!res.ok) {
          throw new Error(body?.error ?? 'Could not update parent/child')
        }
        if (body?.edge) {
          upsertEdge(mapApiEdgeToRow(body.edge))
        }
        silentRefresh()
        emitConnectionTrustNote('reparent')
      } catch (e) {
        setLinkError(e instanceof Error ? e.message : 'Could not update parent/child')
      } finally {
        setLinkBusy(false)
      }
    },
    [linkBusy, upsertEdge, mapApiEdgeToRow, silentRefresh]
  )

  const handleLinkIdeas = useCallback(
    (sourceId: string, targetId: string, mode: 'semantic' | 'reparent') => {
      if (mode === 'reparent') {
        void reparentIdea(sourceId, targetId)
        return
      }
      void formConnectionToTarget(sourceId, targetId)
    },
    [reparentIdea, formConnectionToTarget]
  )

  const handleRewireEdge = useCallback(
    async (opts: {
      edgeId: string
      endpoint: 'source' | 'target'
      newIdeaId: string
      isFamily: boolean
    }) => {
      if (linkBusy) return
      const edge = edgeProps.find((e) => e.id === opts.edgeId)
      if (!edge) {
        setLinkError('Connection not found')
        return
      }

      if (opts.isFamily) {
        const rel = edge.relationship_type ?? ''
        if (rel !== 'parent-child' && rel !== 'child-parent') {
          setLinkError('That structural link can’t be rewired this way')
          return
        }
        let childId: string
        let parentId: string
        if (rel === 'parent-child') {
          // source=parent, target=child
          if (opts.endpoint === 'source') {
            childId = edge.target_idea_id
            parentId = opts.newIdeaId
          } else {
            childId = opts.newIdeaId
            parentId = edge.source_idea_id
          }
        } else {
          // child-parent: source=child, target=parent
          if (opts.endpoint === 'source') {
            childId = opts.newIdeaId
            parentId = edge.target_idea_id
          } else {
            childId = edge.source_idea_id
            parentId = opts.newIdeaId
          }
        }
        void reparentIdea(childId, parentId)
        return
      }

      setLinkBusy(true)
      setLinkError(null)
      try {
        const res = await fetch('/api/connections/rewire', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            edge_id: opts.edgeId,
            endpoint: opts.endpoint,
            new_idea_id: opts.newIdeaId,
          }),
        })
        const body = await res.json().catch(() => null)
        if (!res.ok) {
          throw new Error(body?.error ?? 'Could not rewire connection')
        }
        if (body?.edge) {
          upsertEdge(mapApiEdgeToRow({ ...body.edge, user_pinned: true }))
        }
        emitConnectionTrustNote('rewire')
      } catch (e) {
        setLinkError(e instanceof Error ? e.message : 'Could not rewire connection')
      } finally {
        setLinkBusy(false)
      }
    },
    [linkBusy, edgeProps, reparentIdea, upsertEdge, mapApiEdgeToRow]
  )

  const handleSelectNode = useCallback(
    (id: string | null) => {
      if (id == null) {
        setSelectedNodeId(null)
        setPickLinkMode(false)
        setLinkError(null)
        return
      }
      if (pickLinkMode && selectedNodeId && id !== selectedNodeId) {
        void formConnectionToTarget(selectedNodeId, id)
        return
      }
      setSelectedNodeId(id)
    },
    [pickLinkMode, selectedNodeId, formConnectionToTarget]
  )

  const resetView = useCallback(() => {
    sigmaInstance?.getCamera().animatedReset({ duration: 600 })
  }, [sigmaInstance])
  const resetLayout = async () => {
    if (!await layout.reset()) return
    for (const body of runtime.bodies.values()) Object.assign(body, deterministicNodePosition(body.id), { vx: 0, vy: 0 })
    presettleBodies(runtime)
    writeBodiesToGraph(runtime)
    resetView()
  }

  const focusNodeById = useCallback(
    (id: string) => {
      setSelectedNodeId(id)
      setPickLinkMode(false)
      if (!sigmaInstance) return
      const display = sigmaInstance.getNodeDisplayData(id)
      if (!display) return
      sigmaInstance
        .getCamera()
        .animate({ x: display.x, y: display.y, ratio: 1 / 1.6 }, { duration: 600 })
    },
    [sigmaInstance]
  )

  const clearSelection = useCallback(() => {
    setSelectedNodeId(null)
    setPickLinkMode(false)
    setFormOpen(false)
    setLinkError(null)
  }, [])

  useEffect(() => {
    if (!onReady || !sigmaInstance || graphVersion === 0) return
    onReady({ focusNodeById, resetView, clearSelection })
  }, [onReady, sigmaInstance, graphVersion, focusNodeById, clearSelection, resetView])

  useEffect(() => {
    onSelectedNodeChange?.(selectedNodeId)
  }, [selectedNodeId, onSelectedNodeChange])

  useEffect(() => {
    if (!onSelectionDetail) return
    if (!selectedNodeId || !runtime.graph.hasNode(selectedNodeId)) {
      onSelectionDetail(null)
      return
    }

    const node = nodeFromGraph(runtime.graph, selectedNodeId)
    const nodeMap = new Map<string, GraphNode>()
    runtime.graph.forEachNode(id => {
      nodeMap.set(id, nodeFromGraph(runtime.graph, id))
    })

    const pairs: Array<{ edge: GraphEdge; otherNode: GraphNode }> = []
    runtime.graph.forEachEdge((key, attrs, source, target) => {
      if (attrs.virtual) return
      if (source !== selectedNodeId && target !== selectedNodeId) return
      const otherId = source === selectedNodeId ? target : source
      const other = nodeMap.get(otherId)
      if (!other) return
      pairs.push({
        edge: {
          id: attrs.db_edge_id || key,
          source,
          target,
          strength_score: attrs.strength_score,
          contradiction: attrs.contradiction,
          contradiction_reason: attrs.contradiction_reason,
          insight: attrs.insight,
          insight_score: attrs.insight_score,
          feedback: attrs.feedback,
          relationship_type: attrs.relationship_type,
          user_pinned: attrs.user_pinned,
          origin: attrs.origin,
        },
        otherNode: other,
      })
    })
    pairs.sort((a, b) => b.edge.strength_score - a.edge.strength_score)

    const pairsWithClaim = pairs.filter(pair => isRenderableClaim(pair.edge))
    const topClaim = pairsWithClaim.find(pair => claimInsightForAgents(pair.edge))
      ?? pairsWithClaim[0]
      ?? null

    const contradiction =
      node.contradiction_flag || pairs.some(pair => pair.edge.contradiction)

    onSelectionDetail({
      nodeId: node.id,
      label: node.label,
      insight: topClaim ? claimInsightForAgents(topClaim.edge) : null,
      relationshipType: topClaim?.edge.relationship_type
        ?? pairs[0]?.edge.relationship_type
        ?? null,
      hasContradiction: contradiction,
      connectionCount: node.connectionCount,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedNodeId, graphVersion, onSelectionDetail])

  function focusNode(node: GraphNode) {
    focusNodeById(node.id)
  }

  function handleHoverNode(node: GraphNode | null, pos: { x: number; y: number } | null) {
    setHoveredNode(node)
    if (node && pos) {
      const w = containerRef.current?.clientWidth ?? 0
      setTooltipPos({ x: pos.x, y: pos.y, flipLeft: pos.x > w * 0.7 })
    }
  }

  function handleHoverMove(pos: { x: number; y: number }) {
    const w = containerRef.current?.clientWidth ?? 0
    setTooltipPos({ x: pos.x, y: pos.y, flipLeft: pos.x > w * 0.7 })
  }

  function handleToggleParent(id: string) {
    toggleParentCluster(runtime, id, setCollapsedClusters, setCollapsingClusters)
  }

  const centeredMessageStyle: React.CSSProperties = {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontFamily: 'Inter, sans-serif',
    fontSize: 13,
    color: 'rgba(255,255,255,0.2)',
  }

  const webglFallback = (
    <div style={centeredMessageStyle}>
      Graph view requires WebGL, which is unavailable in this browser.
    </div>
  )

  return (
    <div
      ref={containerRef}
      style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: canvasBackground ?? colors.background }}
    >
      {/* Renderer — fills full container. Zero ideas: no Sigma instance at all. */}
      {ideas.length === 0 ? (
        <div style={centeredMessageStyle}>No connections yet. Capture more ideas.</div>
      ) : webglMode === 'unavailable' ? (
        webglFallback
      ) : webglMode === 'webgl' && layoutReady ? (
        <WebGLErrorBoundary fallback={webglFallback}>
          <GraphSigmaCanvas
            layout={embedMode ? undefined : layout}
            runtime={runtime}
            graphVersion={graphVersion}
            selectedNodeId={selectedNodeId}
            contraFilter={contraFilter}
            evidenceFilter={evidenceFilter}
            onSigmaReady={setSigmaInstance}
            onSelectNode={handleSelectNode}
            onToggleParent={handleToggleParent}
            onHoverNode={handleHoverNode}
            onHoverMove={handleHoverMove}
            onLinkIdeas={handleLinkIdeas}
            onRewireEdge={handleRewireEdge}
          />
          <GraphOverlayCanvas sigma={sigmaInstance} runtime={runtime} />
        </WebGLErrorBoundary>
      ) : null}

      {(dragHintVisible || linkError) && !embedMode ? (
        <div
          style={{
            position: 'absolute',
            top: 16,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 20,
            padding: '8px 14px',
            borderRadius: 8,
            background: 'rgba(18, 18, 28, 0.88)',
            border: linkError
              ? '1px solid rgba(239, 68, 68, 0.45)'
              : '1px solid rgba(167, 139, 250, 0.35)',
            color: linkError ? 'rgba(252, 165, 165, 0.95)' : 'rgba(232,232,242,0.85)',
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            pointerEvents: 'none',
            maxWidth: '90%',
            textAlign: 'center',
          }}
        >
          {linkError ?? 'Shift+drag to connect · drag an endpoint to rewire'}
        </div>
      ) : null}

      {/* Reset view button — sits above the status bar */}
      {!embedMode ? (
      <button
        onClick={() => void resetLayout()}
        disabled={layoutStatus === 'loading' || layoutStatus === 'saving'}
        style={{
          position: 'absolute',
          bottom: 44,
          right: 20,
          zIndex: 10,
          background: 'rgba(255,255,255,0.04)',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: 6,
          padding: '6px 12px',
          color: 'rgba(255,255,255,0.3)',
          cursor: 'pointer',
          fontFamily: 'Inter, sans-serif',
          fontSize: 11,
        }}
        onMouseEnter={e => (e.currentTarget.style.color = 'rgba(255,255,255,0.7)')}
        onMouseLeave={e => (e.currentTarget.style.color = 'rgba(255,255,255,0.3)')}
      >
        Reset layout
      </button>
      ) : null}

      {/* Bottom status bar */}
      {!embedMode && layoutStatus !== 'saved' && <p role="status" style={{ position: 'absolute', right: 20, bottom: 72, fontSize: 11, color: '#d1c4ef' }}>
        {layoutStatus === 'offline' ? 'Layout sync offline — retrying' : layoutStatus === 'conflict' ? 'Layout changed on another device; server changes loaded' : layoutStatus === 'loading' ? 'Loading saved layout…' : 'Saving layout…'}
      </p>}
      {!embedMode ? (
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: 36,
          ...glass.topBar,
          borderTop: '1px solid rgba(255,255,255,0.04)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 20px',
          zIndex: 10,
        }}
      >
        <span
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 11,
            color: 'rgba(255,255,255,0.25)',
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
          }}
        >
          {ideas.length} ideas · {edgeProps.length} connections
        </span>

        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 6, height: 6, borderRadius: '50%', background: '#8b5cf6' }} />
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)' }}>Bridge idea</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 6, height: 6, borderRadius: '50%', background: '#0d9488' }} />
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)' }}>Cluster idea</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 6, height: 6, borderRadius: '50%', background: '#f59e0b' }} />
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)' }}>Peripheral</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 6, height: 6, borderRadius: '50%', background: '#38bdf8' }} />
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)' }}>Unthreaded</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 16, height: 2, borderRadius: 1, background: 'rgba(255,255,255,0.45)' }} />
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)' }}>Strong</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 16, height: 1, borderRadius: 1, background: 'rgba(255,255,255,0.35)' }} />
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)' }}>Weak</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 16, borderBottom: '1.5px dashed rgba(255,255,255,0.45)' }} />
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)' }}>Implied</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 16, borderBottom: '1px solid rgba(251,191,36,0.6)' }} />
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)' }}>Cross-domain</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 16, height: 2, borderRadius: 1, background: 'rgba(239,68,68,0.75)' }} />
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)' }}>In-thread contradiction</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ width: 16, borderBottom: '1.5px dashed rgba(251,113,133,0.85)' }} />
            <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)' }}>Cross-thread contradiction</span>
          </div>
        </div>
      </div>
      ) : null}

      {/* Hover tooltip */}
      {hoveredNode && (
        <div
          style={{
            position: 'absolute',
            left: tooltipPos.flipLeft ? tooltipPos.x - 256 : tooltipPos.x + 16,
            top: tooltipPos.y - 10,
            ...glass.tooltip,
            borderRadius: 10,
            padding: '10px 14px',
            maxWidth: 240,
            pointerEvents: 'none',
            zIndex: 20,
            fontFamily: 'Inter, sans-serif',
            transition: 'opacity 150ms',
          }}
        >
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.88)', lineHeight: 1.5 }}>
            {hoveredNode.label.slice(0, 120)}
          </div>
          <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', marginTop: 5 }}>
            {hoveredNode.connectionCount} connections · {hoveredNode.themes[0] || 'untagged'}
          </div>
          {hoveredNode.contradiction_flag && (
            <div style={{ fontSize: 10, color: '#ef4444', marginTop: 4 }}>⚠ Contradiction flagged</div>
          )}
        </div>
      )}

      {/* Node detail side panel */}
      <AnimatePresence>
        {selectedNode && !embedMode && (
      <motion.div
        key="graph-node-detail-panel"
        {...animations.slideRight}
        className="purple-scroll"
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          width: 300,
          height: '100%',
          ...glass.elevated,
          borderLeft: `1px solid rgba(${colors.accentRgb}, 0.1)`,
          padding: 20,
          overflowY: 'auto',
          zIndex: 15,
          fontFamily: 'Inter, sans-serif',
          boxSizing: 'border-box',
        }}
      >
          <>
            <button
              onClick={() => setSelectedNodeId(null)}
              style={{
                position: 'absolute',
                top: 16,
                right: 16,
                fontSize: 18,
                color: 'rgba(255,255,255,0.25)',
                border: 'none',
                background: 'none',
                cursor: 'pointer',
                lineHeight: 1,
                padding: 0,
              }}
              onMouseEnter={e => (e.currentTarget.style.color = 'rgba(255,255,255,0.7)')}
              onMouseLeave={e => (e.currentTarget.style.color = 'rgba(255,255,255,0.25)')}
            >
              ×
            </button>

            <div style={{ fontSize: 14, color: 'rgba(255,255,255,0.88)', lineHeight: 1.65, marginBottom: 16, paddingRight: 24 }}>
              {selectedNode.label}
            </div>

            {hasContradictionWarning && (
              <div
                style={{
                  background: 'rgba(239,68,68,0.08)',
                  border: '1px solid rgba(239,68,68,0.2)',
                  borderRadius: 8,
                  padding: '12px 14px',
                  marginBottom: 14,
                }}
              >
                <div style={{ fontSize: 11, color: '#ef4444', fontWeight: 500, marginBottom: 8, letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                  Contradiction
                </div>
                {connectedPairs
                  .filter(pair => pair.edge.contradiction)
                  .map(pair => (
                    <div key={pair.otherNode.id} style={{ marginBottom: 12 }}>
                      <div style={{ fontSize: 12, color: 'rgba(239,68,68,0.85)', lineHeight: 1.5, marginBottom: 6 }}>
                        ↔ {pair.otherNode.label.slice(0, 100)}
                      </div>
                      {pair.edge.contradiction_reason?.trim() ? (
                        <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.78)', lineHeight: 1.65 }}>
                          {pair.edge.contradiction_reason.trim()}
                        </div>
                      ) : (
                        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.4)', lineHeight: 1.5 }}>
                          These two cannot both be true.
                        </div>
                      )}
                    </div>
                  ))}
              </div>
            )}

            <div style={{ borderTop: '1px solid rgba(139,92,246,0.08)', marginBottom: 14 }} />

            <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.28)', letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 10 }}>
              {selectedNode.connectionCount} connections
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
              <button
                type="button"
                disabled={linkBusy}
                onClick={() => {
                  setPickLinkMode(false)
                  setLinkError(null)
                  setFormOpen(true)
                }}
                style={{
                  width: '100%',
                  border: `1px dashed rgba(${colors.accentRgb}, 0.4)`,
                  borderRadius: 8,
                  background: `rgba(${colors.accentRgb}, 0.08)`,
                  color: `rgba(${colors.accentRgb}, 0.95)`,
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  padding: '8px 10px',
                  cursor: linkBusy ? 'default' : 'pointer',
                }}
              >
                Link to another idea
              </button>
              <button
                type="button"
                disabled={linkBusy}
                onClick={() => {
                  setFormOpen(false)
                  setLinkError(null)
                  setPickLinkMode((v) => !v)
                }}
                style={{
                  width: '100%',
                  border: pickLinkMode
                    ? `1px solid rgba(${colors.accentRgb}, 0.55)`
                    : '1px solid rgba(255,255,255,0.12)',
                  borderRadius: 8,
                  background: pickLinkMode
                    ? `rgba(${colors.accentRgb}, 0.16)`
                    : 'rgba(255,255,255,0.04)',
                  color: pickLinkMode
                    ? 'rgba(232,232,242,0.95)'
                    : 'rgba(232,232,242,0.65)',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  padding: '8px 10px',
                  cursor: linkBusy ? 'default' : 'pointer',
                }}
              >
                {pickLinkMode
                  ? linkBusy
                    ? 'Linking…'
                    : 'Click another idea on the map…'
                  : 'Pick on map'}
              </button>
              {pickLinkMode && !linkBusy && (
                <p
                  style={{
                    margin: 0,
                    fontSize: 11,
                    lineHeight: 1.45,
                    color: 'rgba(232,232,242,0.45)',
                    fontFamily: 'Inter, sans-serif',
                  }}
                >
                  Click a different idea on the graph to form the connection. Esc cancels.
                </p>
              )}
              {linkError && (
                <p
                  style={{
                    margin: 0,
                    fontSize: 11,
                    color: colors.danger,
                    fontFamily: 'Inter, sans-serif',
                  }}
                >
                  {linkError}
                </p>
              )}
            </div>

            {connectedPairs.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.25)', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 10 }}>
                  CONNECTED TO
                </div>
                {(hasPinnedConnections ? pinnedPairs : connectedPairs).map(pair => {
                  const pinned = hasPinnedConnections
                  return (
                    <div key={`${pair.edge.source}-${pair.edge.target}-${pair.otherNode.id}`} style={{ marginBottom: 12 }}>
                      <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.65)', lineHeight: 1.5, marginBottom: 4 }}>
                        {pair.edge.contradiction && <span style={{ color: '#ef4444' }}>⚠ </span>}
                        {pair.otherNode.label}
                        <span
                          style={{
                            marginLeft: 6,
                            fontSize: 10,
                            letterSpacing: '0.06em',
                            textTransform: 'uppercase',
                            color: 'rgba(255,255,255,0.32)',
                          }}
                        >
                          {connectionCaption(pair.edge)}
                        </span>
                        <ConnectionOriginBadge
                          origin={pair.edge.origin}
                          userPinned={pair.edge.user_pinned}
                          relationshipType={pair.edge.relationship_type}
                        />
                      </div>
                      {!claimInsightForAgents(pair.edge) ? (
                        <div
                          style={{
                            fontSize: 11,
                            color: 'rgba(255,255,255,0.4)',
                            lineHeight: 1.5,
                            marginBottom: 4,
                          }}
                        >
                          {relationshipGloss(pair.edge.relationship_type, pair.edge.contradiction)}
                        </div>
                      ) : null}
                      <div style={{ height: 2, borderRadius: 1, background: 'rgba(255,255,255,0.08)', position: 'relative' }}>
                        <div
                          style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            height: '100%',
                            width: `${Math.max(2, pair.edge.strength_score * 100)}%`,
                            background: rgba(pair.otherNode.color, 0.6),
                            borderRadius: 1,
                          }}
                        />
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          alignItems: 'flex-start',
                          gap: 4,
                          marginTop: 6,
                        }}
                      >
                        {claimInsightForAgents(pair.edge) ? (
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <ConnectionInsightEditor
                              edgeId={pair.edge.id}
                              insight={claimInsightForAgents(pair.edge)!}
                              compact
                            />
                          </div>
                        ) : null}
                        <ConnectionInsightFeedback
                          edgeId={pair.edge.id}
                          feedback={pair.edge.feedback ?? null}
                          relationshipType={pair.edge.relationship_type ?? null}
                          userPinned={pair.edge.user_pinned}
                        />
                      </div>
                      {pair.edge.contradiction && pair.edge.contradiction_reason?.trim() ? (
                        <div
                          style={{
                            marginTop: 8,
                            borderLeft: '2px solid rgba(239,68,68,0.35)',
                            paddingLeft: 8,
                          }}
                        >
                          <div
                            style={{
                              fontSize: 10,
                              color: '#ef4444',
                              letterSpacing: '0.06em',
                              textTransform: 'uppercase',
                              marginBottom: 4,
                            }}
                          >
                            Contradiction
                          </div>
                          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.72)', lineHeight: 1.6 }}>
                            {pair.edge.contradiction_reason.trim()}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )
                })}
                {hasPinnedConnections && remainingPairs.length > 0 && (
                  <>
                    <div style={{ borderTop: '1px solid rgba(255,255,255,0.06)', margin: '4px 0 12px' }} />
                    {remainingPairs.map(pair => (
                      <div key={`${pair.edge.source}-${pair.edge.target}-${pair.otherNode.id}`} style={{ marginBottom: 12, opacity: 0.4 }}>
                        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.65)', lineHeight: 1.5, marginBottom: 4 }}>
                          {pair.edge.contradiction && <span style={{ color: '#ef4444' }}>⚠ </span>}
                          {pair.otherNode.label}
                          <span
                            style={{
                              marginLeft: 6,
                              fontSize: 10,
                              letterSpacing: '0.06em',
                              textTransform: 'uppercase',
                              color: 'rgba(255,255,255,0.32)',
                            }}
                          >
                            {connectionCaption(pair.edge)}
                          </span>
                          <ConnectionOriginBadge
                            origin={pair.edge.origin}
                            userPinned={pair.edge.user_pinned}
                            relationshipType={pair.edge.relationship_type}
                          />
                        </div>
                        {!claimInsightForAgents(pair.edge) ? (
                          <div
                            style={{
                              fontSize: 11,
                              color: 'rgba(255,255,255,0.4)',
                              lineHeight: 1.5,
                              marginBottom: 4,
                            }}
                          >
                            {relationshipGloss(pair.edge.relationship_type, pair.edge.contradiction)}
                          </div>
                        ) : null}
                        <div style={{ height: 2, borderRadius: 1, background: 'rgba(255,255,255,0.08)', position: 'relative' }}>
                          <div
                            style={{
                              position: 'absolute',
                              top: 0,
                              left: 0,
                              height: '100%',
                              width: `${Math.max(2, pair.edge.strength_score * 100)}%`,
                              background: rgba(pair.otherNode.color, 0.6),
                              borderRadius: 1,
                            }}
                          />
                        </div>
                        <div
                          style={{
                            display: 'flex',
                            flexWrap: 'wrap',
                            alignItems: 'flex-start',
                            gap: 4,
                            marginTop: 6,
                          }}
                        >
                          {claimInsightForAgents(pair.edge) ? (
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <ConnectionInsightEditor
                                edgeId={pair.edge.id}
                                insight={claimInsightForAgents(pair.edge)!}
                                compact
                              />
                            </div>
                          ) : null}
                          <ConnectionInsightFeedback
                            edgeId={pair.edge.id}
                            feedback={pair.edge.feedback ?? null}
                            relationshipType={pair.edge.relationship_type ?? null}
                            userPinned={pair.edge.user_pinned}
                          />
                        </div>
                        {pair.edge.contradiction && pair.edge.contradiction_reason?.trim() ? (
                          <div
                            style={{
                              marginTop: 8,
                              borderLeft: '2px solid rgba(239,68,68,0.35)',
                              paddingLeft: 8,
                            }}
                          >
                            <div
                              style={{
                                fontSize: 10,
                                color: '#ef4444',
                                letterSpacing: '0.06em',
                                textTransform: 'uppercase',
                                marginBottom: 4,
                              }}
                            >
                              Contradiction
                            </div>
                            <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.72)', lineHeight: 1.6 }}>
                              {pair.edge.contradiction_reason.trim()}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}

            {connectedPairs.length === 0 && (
              <p
                style={{
                  margin: '0 0 16px',
                  fontSize: 12,
                  lineHeight: 1.5,
                  color: 'rgba(232,232,242,0.4)',
                  fontFamily: 'Inter, sans-serif',
                }}
              >
                No connections on the map yet — link one yourself.
              </p>
            )}

            {formOpen && selectedNode && (
              <FormConnectionDialog
                sourceIdeaId={selectedNode.id}
                excludeIdeaIds={connectedPairs.map((p) => p.otherNode.id)}
                onClose={() => setFormOpen(false)}
              />
            )}

            {selectedNode.themes.length > 0 && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.25)', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 10 }}>
                  THEMES
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                  {selectedNode.themes.map(theme => (
                    <span
                      key={theme}
                      style={{
                        background: 'rgba(139,92,246,0.12)',
                        border: '1px solid rgba(139,92,246,0.2)',
                        borderRadius: 20,
                        padding: '2px 8px',
                        fontSize: 11,
                        color: 'rgba(167,139,250,0.8)',
                      }}
                    >
                      {theme}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {activeDevelopment && (
              <button
                type="button"
                onClick={() => setDevPanelOpen(true)}
                style={{
                  display: 'block',
                  marginTop: 16,
                  fontSize: 12,
                  color: '#8b5cf6',
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  cursor: 'pointer',
                  fontFamily: 'Inter, sans-serif',
                  textAlign: 'left',
                }}
                onMouseEnter={e => (e.currentTarget.style.color = '#a78bfa')}
                onMouseLeave={e => (e.currentTarget.style.color = '#8b5cf6')}
              >
                Read development
              </button>
            )}
          </>
      </motion.div>
        )}
      </AnimatePresence>

      {/* Development read panel — overlays graph, Escape / backdrop to close */}
      <DevelopmentModal
        isOpen={devPanelOpen && devPanelNode !== null && devPanelDevelopment !== null}
        onClose={() => setDevPanelOpen(false)}
        position="absolute"
        zIndexBackdrop={38}
        zIndexPanel={40}
        width="min(480px, 92vw)"
      >
        {devPanelNode && devPanelDevelopment && (
            <motion.div
              className="graph-dev-scroll"
              style={{
                padding: '24px 28px 32px',
                overflowY: 'auto',
                flex: 1,
                scrollbarWidth: 'none',
                position: 'relative',
                fontFamily: 'Inter, sans-serif',
              }}
            >
              <button
                type="button"
                onClick={() => setDevPanelOpen(false)}
                aria-label="Close development panel"
                style={{
                  position: 'sticky',
                  top: 0,
                  float: 'right',
                  marginBottom: 8,
                  border: 'none',
                  background: 'none',
                  cursor: 'pointer',
                  fontSize: 20,
                  color: 'rgba(255,255,255,0.25)',
                  lineHeight: 1,
                  padding: 0,
                  zIndex: 1,
                }}
                onMouseEnter={e => (e.currentTarget.style.color = 'rgba(255,255,255,0.7)')}
                onMouseLeave={e => (e.currentTarget.style.color = 'rgba(255,255,255,0.25)')}
              >
                ×
              </button>

              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  height: 24,
                  padding: '0 10px',
                  borderRadius: 12,
                  background: 'rgba(139, 92, 246, 0.15)',
                  color: '#a78bfa',
                  fontSize: 11,
                  fontWeight: 500,
                  marginBottom: 12,
                }}
              >
                Developed
              </div>

              <h2
                style={{
                  fontSize: 18,
                  fontWeight: 700,
                  color: '#f1f5f9',
                  margin: 0,
                  lineHeight: 1.35,
                  clear: 'both',
                }}
              >
                {devPanelNode?.label}
              </h2>

              {(devPanelDevelopment?.opening_paragraph || devPanelDevelopment?.mode_output) && (
                <div style={{ marginTop: 22 }}>
                  {devPanelDevelopment.development_mode === 'analytical' && devPanelDevelopment.mode_output ? (
                    <div>
                      {devPanelDevelopment.mode_output.unexplored_implication && (
                        <p style={{ fontSize: 13, color: '#e2e8f0', lineHeight: 1.65, marginBottom: 8 }}>
                          <strong style={{ color: '#7c6faa', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Implication: </strong>
                          {devPanelDevelopment.mode_output.unexplored_implication}
                        </p>
                      )}
                      {devPanelDevelopment.mode_output.pressure_question && (
                        <p style={{ fontSize: 13, color: '#94a3b8', lineHeight: 1.65 }}>
                          <strong style={{ color: '#7c6faa', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Key question: </strong>
                          {devPanelDevelopment.mode_output.pressure_question}
                        </p>
                      )}
                    </div>
                  ) : devPanelDevelopment.development_mode === 'conceptual' && devPanelDevelopment.mode_output ? (
                    <div>
                      {devPanelDevelopment.mode_output.counterposition && (
                        <p style={{ fontSize: 13, color: '#e2e8f0', lineHeight: 1.65, marginBottom: 8 }}>
                          <strong style={{ color: '#7c6faa', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Counterposition: </strong>
                          {devPanelDevelopment.mode_output.counterposition}
                        </p>
                      )}
                      {devPanelDevelopment.mode_output.pressure_question && (
                        <p style={{ fontSize: 13, color: '#94a3b8', lineHeight: 1.65 }}>
                          <strong style={{ color: '#7c6faa', fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.08em' }}>Key question: </strong>
                          {devPanelDevelopment.mode_output.pressure_question}
                        </p>
                      )}
                    </div>
                  ) : devPanelDevelopment.opening_paragraph ? (
                    <>
                      <p
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          letterSpacing: '0.08em',
                          textTransform: 'uppercase',
                          color: '#475569',
                          margin: '0 0 12px',
                        }}
                      >
                        What the brain built
                      </p>
                      <div
                        style={{
                          background: 'rgba(139, 92, 246, 0.05)',
                          borderLeft: '3px solid #8b5cf6',
                          padding: 16,
                          borderRadius: '0 8px 8px 0',
                        }}
                      >
                        <p style={{ fontSize: 14, color: '#e2e8f0', lineHeight: 1.75, margin: 0 }}>
                          {devPanelDevelopment.opening_paragraph}
                        </p>
                      </div>
                    </>
                  ) : null}
                </div>
              )}

              {devPanelAngles.length > 0 && (
                <div style={{ marginTop: 24 }}>
                  <p
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      letterSpacing: '0.08em',
                      textTransform: 'uppercase',
                      color: '#475569',
                      margin: '0 0 12px',
                    }}
                  >
                    Three angles to write from
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                    {devPanelAngles.map((angle, i) => (
                      <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                        <span
                          style={{
                            fontFamily: 'JetBrains Mono, monospace',
                            fontSize: 12,
                            color: '#8b5cf6',
                            flexShrink: 0,
                            paddingTop: 1,
                          }}
                        >
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <p style={{ fontSize: 14, fontWeight: 500, color: '#f1f5f9', margin: 0, lineHeight: 1.5 }}>
                          {angle}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {devPanelDevelopment?.questions_to_explore && devPanelDevelopment.questions_to_explore.length > 0 && (
                <div style={{ marginTop: 24 }}>
                  <p
                    style={{
                      fontSize: 11,
                      fontWeight: 600,
                      letterSpacing: '0.08em',
                      textTransform: 'uppercase',
                      color: '#475569',
                      margin: '0 0 10px',
                    }}
                  >
                    Questions to explore
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    {devPanelDevelopment.questions_to_explore.map((q, i) => (
                      <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                        <span
                          style={{
                            fontFamily: 'JetBrains Mono, monospace',
                            fontSize: 12,
                            color: '#8b5cf6',
                            flexShrink: 0,
                            paddingTop: 2,
                          }}
                        >
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <p style={{ fontSize: 13, color: '#94a3b8', lineHeight: 1.75, margin: 0 }}>
                          {q}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
        )}
      </DevelopmentModal>

      {/* Insights floating island */}
      <AnimatePresence>
      {showInsights && (
      <motion.div
        key="graph-insights-panel"
        {...animations.slideLeft}
        className="graph-insights-scroll"
        style={{
          position: 'absolute',
          top: 16,
          left: 20,
          width: 260,
          maxHeight: 'calc(100% - 80px)',
          ...glass.elevated,
          border: `1px solid rgba(${colors.accentRgb}, 0.15)`,
          borderRadius: 12,
          boxShadow: '0 8px 32px rgba(0,0,0,0.4)',
          padding: 16,
          overflowY: 'auto',
          scrollbarWidth: 'thin',
          scrollbarColor: 'rgba(139,92,246,0.3) transparent',
          zIndex: 15,
          transformOrigin: 'top left',
          fontFamily: 'Inter, sans-serif',
          boxSizing: 'border-box',
        }}
      >
        <button
          onClick={() => setShowInsights(false)}
          style={{
            position: 'absolute',
            top: 12,
            right: 12,
            border: 'none',
            background: 'none',
            cursor: 'pointer',
            fontSize: 16,
            color: 'rgba(255,255,255,0.25)',
            lineHeight: 1,
            padding: 0,
          }}
          onMouseEnter={e => (e.currentTarget.style.color = 'rgba(255,255,255,0.7)')}
          onMouseLeave={e => (e.currentTarget.style.color = 'rgba(255,255,255,0.25)')}
        >
          ×
        </button>

        <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.3)', letterSpacing: '0.12em', textTransform: 'uppercase', marginBottom: 16 }}>
          MAP
        </div>

        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 12, color: '#ef4444', marginBottom: 4 }}>● {contradictionEdges} contradictions</div>
          <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)', marginBottom: 12 }}>across {contradictionIdeas} ideas</div>
          <button
            onClick={() => setContraFilter(v => !v)}
            style={{
              background: 'rgba(239,68,68,0.08)',
              border: '1px solid rgba(239,68,68,0.2)',
              borderRadius: 6,
              padding: '4px 10px',
              color: 'rgba(239,68,68,0.8)',
              fontFamily: 'Inter, sans-serif',
              fontSize: 11,
              cursor: 'pointer',
            }}
          >
            {contraFilter ? 'Clear filter' : 'Show contradictions'}
          </button>
        </div>

        {topConnected.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.25)', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 8 }}>
              MOST CONNECTED
            </div>
            {topConnected.map(node => (
              <div
                key={node.id}
                onClick={() => focusNode(node)}
                style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', marginBottom: 6, padding: '4px 0' }}
              >
                <div style={{ width: 6, height: 6, borderRadius: '50%', background: node.color }} />
                <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', flex: 1 }}>
                  {truncateWords(node.label, 5)}
                </span>
                <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)', whiteSpace: 'nowrap' }}>
                  {node.connectionCount} connections
                </span>
              </div>
            ))}
          </div>
        )}

        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.45)', marginBottom: 4 }}>● {weakEdges} weak connections</div>
          <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.25)', marginBottom: 12 }}>
            may need more ideas to strengthen
          </div>
        </div>

        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.45)', marginBottom: 4 }}>● {staleIdeas} ideas untouched 30+ days</div>
          <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.25)', marginBottom: 12 }}>
            not yet developed by agents
          </div>
        </div>

        <div style={{ borderTop: '1px solid rgba(139,92,246,0.08)', margin: '12px 0' }} />

        <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.25)', letterSpacing: '0.1em', textTransform: 'uppercase', marginBottom: 10 }}>
          CLUSTER BREAKDOWN
        </div>
        {visibleClusterBreakdown.map(([cluster, data]) => {
          const count = data.count
          const widthPct = ideas.length > 0 ? (count / ideas.length) * 100 : 0
          return (
            <div key={cluster} style={{ marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
                <div style={{ width: 6, height: 6, borderRadius: '50%', background: data.color }} />
                <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.55)', flex: 1, textTransform: 'capitalize' }}>
                  {cluster}
                </span>
                <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)' }}>{count}</span>
              </div>
              <div style={{ height: 2, background: 'rgba(255,255,255,0.06)', borderRadius: 1 }}>
                <div style={{ height: '100%', width: `${widthPct}%`, borderRadius: 1, background: rgba(data.color, 0.6) }} />
              </div>
              <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.25)', marginTop: 4 }}>
                {count} ideas in this theme
              </div>
            </div>
          )
        })}
        {hiddenClusterCount > 0 && (
          <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.25)', marginTop: 4 }}>
            +{hiddenClusterCount} more themes
          </div>
        )}
      </motion.div>
      )}
      </AnimatePresence>

      <style>{`
        input::placeholder { color: rgba(255,255,255,0.3) !important; }
        .graph-dev-scroll::-webkit-scrollbar { display: none; }
        .graph-insights-scroll::-webkit-scrollbar {
          width: 4px;
        }
        .graph-insights-scroll::-webkit-scrollbar-track {
          background: transparent;
        }
        .graph-insights-scroll::-webkit-scrollbar-thumb {
          background: rgba(139,92,246,0.3);
          border-radius: 2px;
        }
      `}</style>
    </div>
  )
}
