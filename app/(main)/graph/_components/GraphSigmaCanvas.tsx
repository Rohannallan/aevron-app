'use client'

import { useEffect, useRef } from 'react'
import Sigma from 'sigma'
import type { GraphLayoutSync } from '@/lib/graph/layout-sync'
import { applySavedPositions, configureGraphRuntime } from './graph-layout-persistence'
import type { EdgeProgramType } from 'sigma/rendering'
import EdgeCurveProgram from '@sigma/edge-curve'
import { distToQuadratic } from './graph-curve'
import { nodeFromGraph, rgba } from './graph-data-adapter'
import { buildEdgeStyleContext, getEdgeStyle } from './graph-edge-style'
import type { EdgeStyleContext } from './graph-edge-style'
import { buildDiscoveryStyleInputs, onSelectionChanged } from './graph-discovery-controller'
import { getNodeVisualStyle } from './graph-node-style'
import { stepThemeHalos } from './graph-theme-halos'
import { stepClusterAnimations } from './graph-cluster-controller'
import {
  explodeNodes,
  applyReleaseNudge,
  simulateAmbientStep,
  simulateStep,
  writeBodiesToGraph,
} from './graph-layout'
import type { EvidenceFilter } from '@/lib/claims'
import type {
  EdgeAttributes,
  GraphNode,
  GraphRuntime,
  NodeAttributes,
} from './graph-types'

export type SigmaInstance = Sigma<NodeAttributes, EdgeAttributes>

type Props = {
  layout?: GraphLayoutSync
  runtime: GraphRuntime
  graphVersion: number
  selectedNodeId: string | null
  contraFilter: boolean
  evidenceFilter: EvidenceFilter
  onSigmaReady: (sigma: SigmaInstance | null) => void
  onSelectNode: (id: string | null) => void
  onToggleParent: (id: string) => void
  onHoverNode: (node: GraphNode | null, pos: { x: number; y: number } | null) => void
  onHoverMove: (pos: { x: number; y: number }) => void
  /** Shift+drag idea→idea completed */
  onLinkIdeas?: (
    sourceId: string,
    targetId: string,
    mode: 'semantic' | 'reparent'
  ) => void
  /** Edge endpoint dropped on an idea */
  onRewireEdge?: (opts: {
    edgeId: string
    endpoint: 'source' | 'target'
    newIdeaId: string
    isFamily: boolean
  }) => void
}

/**
 * Mounts sigma imperatively (same lifecycle shape as the old canvas-init
 * effect), wires the reducers + interaction events, and runs the physics
 * requestAnimationFrame loop. The camera settings approximate the old
 * hand-rolled camera: scale range [0.15, 5] maps to camera ratio range
 * [1/5, 1/0.15], wheel zoom factor 1.08 per tick, 4px drag tolerance.
 */
export default function GraphSigmaCanvas({
  layout,
  runtime,
  graphVersion,
  selectedNodeId,
  contraFilter,
  evidenceFilter,
  onSigmaReady,
  onSelectNode,
  onToggleParent,
  onHoverNode,
  onHoverMove,
  onLinkIdeas,
  onRewireEdge,
}: Props) {
  const graphReady = graphVersion > 0
  const containerRef = useRef<HTMLDivElement>(null)
  const styleCtxRef = useRef<EdgeStyleContext | null>(null)
  const sigmaRef = useRef<SigmaInstance | null>(null)

  // Keep callbacks in a ref so the sigma lifecycle effect only reruns when
  // the graph itself is rebuilt.
  const callbacksRef = useRef({
    onSigmaReady,
    onSelectNode,
    onToggleParent,
    onHoverNode,
    onHoverMove,
    onLinkIdeas,
    onRewireEdge,
  })
  useEffect(() => { callbacksRef.current = {
    onSigmaReady,
    onSelectNode,
    onToggleParent,
    onHoverNode,
    onHoverMove,
    onLinkIdeas,
    onRewireEdge,
  } }, [onSigmaReady, onSelectNode, onToggleParent, onHoverNode, onHoverMove, onLinkIdeas, onRewireEdge])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    if (!graphReady) return
    const graph = runtime.graph

    styleCtxRef.current = buildEdgeStyleContext(runtime, buildDiscoveryStyleInputs(runtime, performance.now()))

    const sigma: SigmaInstance = new Sigma(graph, container, {
      allowInvalidContainer: true,
      autoRescale: false,
      itemSizesReference: 'positions',
      zoomToSizeRatioFunction: (ratio: number) => ratio,
      renderLabels: false,
      renderEdgeLabels: false,
      enableEdgeEvents: false,
      defaultDrawNodeHover: () => {},
      minEdgeThickness: 0.1,
      defaultEdgeType: 'curve',
      edgeProgramClasses: {
        curve: EdgeCurveProgram as EdgeProgramType<NodeAttributes, EdgeAttributes>,
      },
      zIndex: true,
      stagePadding: 0,
      // Old camera clamped scale to [0.15, 5]; sigma's ratio is the inverse.
      minCameraRatio: 1 / 5,
      maxCameraRatio: 1 / 0.15,
      // Old wheel zoom multiplied scale by 1.08 (in) / 0.93 (out) per tick.
      zoomingRatio: 1.08,
      zoomDuration: 200,
      // Old click-vs-drag heuristic used a 4px movement threshold.
      draggedEventsTolerance: 4,
      // Pan release keeps gliding smoothly instead of stopping dead — longer
      // than sigma's 200ms default so the drift actually reads as motion.
      inertiaDuration: 450,
      inertiaRatio: 2.5,
      nodeReducer: (node, attr) => {
        if (!runtime.visibleNodeIds.has(node)) {
          return { ...attr, hidden: true, label: null }
        }
        const ctx = styleCtxRef.current!
        const { alpha, drawRadius } = getNodeVisualStyle(runtime, node, attr, ctx)
        return {
          ...attr,
          hidden: false,
          label: null,
          size: node === runtime.selectedNodeId ? drawRadius * 1.3 : drawRadius,
          color: alpha >= 1 ? attr.color : rgba(attr.color, alpha),
        }
      },
      edgeReducer: (edge, attr) => {
        const re = runtime.visibleEdgeByKey.get(edge)
        if (!re) return { ...attr, hidden: true }
        const sourceAttrs = graph.getNodeAttributes(re.source)
        const targetAttrs = graph.getNodeAttributes(re.target)
        const style = getEdgeStyle(
          re,
          sourceAttrs.color,
          sourceAttrs.cluster !== targetAttrs.cluster,
          styleCtxRef.current!
        )
        // Dashed edges are drawn by the overlay canvas; WebGL only ever
        // renders the solid subset (nothing is double-drawn).
        if (style.hidden || style.dashed) return { ...attr, hidden: true }
        const currentRatio = sigmaRef.current?.getCamera().ratio ?? 1
        const zoomCompensation = Math.max(1, currentRatio * 0.6)
        const compensatedSize = Math.max(style.width * zoomCompensation, 0.8)
        return {
          ...attr,
          hidden: false,
          color: style.color,
          size: compensatedSize,
          // Old code drew edges sorted by strength ascending, so stronger
          // edges landed on top.
          zIndex: re.strength_score ?? 0,
        }
      },
    })

    sigmaRef.current = sigma

    // Pin the world→viewport mapping so that, like the old renderer, the
    // world origin sits at the viewport center and 1 world unit = 1 CSS pixel
    // at camera ratio 1 (independent of where the nodes currently are).
    function pinBBox() {
      const { width, height } = sigma.getDimensions()
      sigma.setCustomBBox({
        x: [-width / 2, width / 2],
        y: [-height / 2, height / 2],
      })
    }
    pinBBox()
    sigma.on('resize', pinBBox)

    // Open zoomed out enough to see the whole (already-settled — see
    // presettleBodies in graph-layout.ts) layout, rather than a 1:1 crop that
    // only shows a fraction of a wide-spread graph. Runs once before the
    // first frame so there's no visible zoomed-in-then-out jump; a window
    // resize forces a full remount (via initializeGraph's resize listener in
    // KnowledgeGraph.tsx) so this naturally recomputes for the new size too.
    function fitInitialView() {
      const bodies = [...runtime.bodies.values()]
      if (bodies.length === 0) return
      let minX = Infinity
      let maxX = -Infinity
      let minY = Infinity
      let maxY = -Infinity
      for (const b of bodies) {
        minX = Math.min(minX, b.x - b.radius)
        maxX = Math.max(maxX, b.x + b.radius)
        minY = Math.min(minY, b.y - b.radius)
        maxY = Math.max(maxY, b.y + b.radius)
      }
      const { width, height } = sigma.getDimensions()
      const contentWidth = maxX - minX
      const contentHeight = maxY - minY
      const FIT_PADDING = 1.15
      const ratio = Math.max(
        1,
        (contentWidth / width) * FIT_PADDING,
        (contentHeight / height) * FIT_PADDING
      )
      sigma.getCamera().setState({ x: 0.5, y: 0.5, ratio })
    }
    fitInitialView()
    let restoredCameraVersion = ''
    const restoreCamera = () => {
      const camera = layout?.snapshot?.items.find((item) => item.key === 'camera')
      const version = `${layout?.snapshot?.epoch}:${camera?.version}`
      if (camera?.ratio != null && camera.angle != null && !layout?.hasPending('camera') && version !== restoredCameraVersion) {
        sigma.getCamera().setState({ x: camera.x, y: camera.y, ratio: camera.ratio, angle: camera.angle })
        restoredCameraVersion = version
      }
    }
    restoreCamera()
    const unsubscribeLayout = layout?.subscribe(restoreCamera)
    let cameraTimer: ReturnType<typeof setTimeout> | null = null
    const saveCamera = () => {
      if (cameraTimer) clearTimeout(cameraTimer)
      cameraTimer = setTimeout(() => {
        if (!runtime.dragNodeId) layout?.queue('camera', sigma.getCamera().getState())
      }, 400)
    }
    // Browser gestures, rather than Sigma's programmatic fit/focus/restore events.
    container.addEventListener('wheel', saveCamera, { passive: true })
    container.addEventListener('pointerup', saveCamera)

    container.style.cursor = 'grab'

    const mouseCaptor = sigma.getMouseCaptor()
    const ENDPOINT_HIT_PX = 12
    const FAMILY_TYPES = new Set(['parent-child', 'child-parent', 'sibling', 'co-capture'])

    function resolveLinkMode(sourceId: string, targetId: string): 'semantic' | 'reparent' {
      if (!graph.hasNode(sourceId) || !graph.hasNode(targetId)) return 'semantic'
      const target = graph.getNodeAttributes(targetId)
      const source = graph.getNodeAttributes(sourceId)
      if (
        target.is_parent &&
        !source.is_parent &&
        source.parent_idea_id !== targetId
      ) {
        return 'reparent'
      }
      return 'semantic'
    }

    function findNearestNodeId(graphX: number, graphY: number, excludeId?: string): string | null {
      let best: string | null = null
      let bestDist = Infinity
      for (const [id, body] of runtime.bodies) {
        if (!runtime.visibleNodeIds.has(id)) continue
        if (excludeId && id === excludeId) continue
        const dx = body.x - graphX
        const dy = body.y - graphY
        const dist = Math.sqrt(dx * dx + dy * dy)
        const threshold = body.radius * 1.8
        if (dist <= threshold && dist < bestDist) {
          bestDist = dist
          best = id
        }
      }
      return best
    }

    /** Handle sits along the edge just outside the node so center-drags still move. */
    function endpointHandleVp(
      sVp: { x: number; y: number },
      tVp: { x: number; y: number },
      endpoint: 'source' | 'target',
      nodeSize: number
    ) {
      const dx = tVp.x - sVp.x
      const dy = tVp.y - sVp.y
      const len = Math.hypot(dx, dy) || 1
      const inset = Math.max(nodeSize + 4, 14)
      if (endpoint === 'source') {
        return { x: sVp.x + (dx / len) * inset, y: sVp.y + (dy / len) * inset }
      }
      return { x: tVp.x - (dx / len) * inset, y: tVp.y - (dy / len) * inset }
    }

    function findEndpointNear(
      vx: number,
      vy: number
    ): { edgeId: string; endpoint: 'source' | 'target'; isFamily: boolean } | null {
      const focusId = runtime.selectedNodeId || runtime.hoveredNodeId
      if (!focusId) return null
      let best: { edgeId: string; endpoint: 'source' | 'target'; isFamily: boolean; dist: number } | null =
        null
      for (const re of runtime.visibleEdges) {
        if (re.rerouted || re.key.startsWith('virtual:')) continue
        if (re.source !== focusId && re.target !== focusId) continue
        if (!graph.hasEdge(re.originalId) && !graph.hasEdge(re.key)) continue
        const edgeKey = graph.hasEdge(re.originalId) ? re.originalId : re.key
        if (!graph.hasEdge(edgeKey)) continue
        const attrs = graph.getEdgeAttributes(edgeKey)
        if (attrs.virtual) continue
        const dbId = attrs.db_edge_id || edgeKey
        const sDisp = sigma.getNodeDisplayData(re.source)
        const tDisp = sigma.getNodeDisplayData(re.target)
        if (!sDisp || !tDisp) continue
        const sVp = sigma.graphToViewport({ x: sDisp.x, y: sDisp.y })
        const tVp = sigma.graphToViewport({ x: tDisp.x, y: tDisp.y })
        const isFamily = FAMILY_TYPES.has(attrs.relationship_type ?? '')
        const sourceHandle = endpointHandleVp(sVp, tVp, 'source', sDisp.size ?? 10)
        const targetHandle = endpointHandleVp(sVp, tVp, 'target', tDisp.size ?? 10)
        const ds = Math.hypot(vx - sourceHandle.x, vy - sourceHandle.y)
        const dt = Math.hypot(vx - targetHandle.x, vy - targetHandle.y)
        if (ds <= ENDPOINT_HIT_PX && (!best || ds < best.dist)) {
          best = { edgeId: dbId, endpoint: 'source', isFamily, dist: ds }
        }
        if (dt <= ENDPOINT_HIT_PX && (!best || dt < best.dist)) {
          best = { edgeId: dbId, endpoint: 'target', isFamily, dist: dt }
        }
      }
      return best
        ? { edgeId: best.edgeId, endpoint: best.endpoint, isFamily: best.isFamily }
        : null
    }

    function findNearestEdgeKey(vx: number, vy: number): string | null {
      const ctx = styleCtxRef.current
      let best: { key: string; dist: number } | null = null
      for (const re of runtime.visibleEdges) {
        if (ctx) {
          const sourceAttrs = graph.hasNode(re.source)
            ? graph.getNodeAttributes(re.source)
            : null
          const targetAttrs = graph.hasNode(re.target)
            ? graph.getNodeAttributes(re.target)
            : null
          if (!sourceAttrs || !targetAttrs) continue
          const style = getEdgeStyle(
            re,
            sourceAttrs.color,
            sourceAttrs.cluster !== targetAttrs.cluster,
            ctx
          )
          if (style.hidden) continue
        }
        const aBody = runtime.bodies.get(re.source)
        const bBody = runtime.bodies.get(re.target)
        if (!aBody || !bBody) continue
        const a = sigma.graphToViewport({ x: aBody.x, y: aBody.y })
        const b = sigma.graphToViewport({ x: bBody.x, y: bBody.y })
        const dist = distToQuadratic(vx, vy, a.x, a.y, b.x, b.y, re.curvature)
        if (dist <= 10 && (!best || dist < best.dist)) {
          best = { key: re.key, dist }
        }
      }
      return best?.key ?? null
    }

    // Prefer endpoint grab when clicking near a handle (before node move).
    const onCaptorDown = (event: {
      x: number
      y: number
      original: MouseEvent | TouchEvent
      preventSigmaDefault: () => void
    }) => {
      const orig = event.original
      if ('touches' in orig) return
      if (orig.shiftKey) return // node shift-link handled in downNode
      const hit = findEndpointNear(event.x, event.y)
      if (!hit) return
      const graphPos = sigma.viewportToGraph(event)
      runtime.edgeRewire = {
        edgeId: hit.edgeId,
        endpoint: hit.endpoint,
        x: graphPos.x,
        y: graphPos.y,
        targetId: null,
      }
      runtime.dragNodeId = null
      runtime.linkDrag = null
      container.style.cursor = 'crosshair'
      event.preventSigmaDefault()
      orig.preventDefault()
    }
    mouseCaptor.on('mousedown', onCaptorDown)

    sigma.on('downNode', ({ node, event }) => {
      const body = runtime.bodies.get(node)
      if (!body) return
      const orig = event.original
      const shift =
        orig && 'shiftKey' in orig ? Boolean((orig as MouseEvent).shiftKey) : false

      if (shift) {
        runtime.dragNodeId = null
        runtime.edgeRewire = null
        runtime.linkDrag = {
          sourceId: node,
          x: body.x,
          y: body.y,
          targetId: null,
          mode: 'semantic',
        }
        container.style.cursor = 'crosshair'
        event.preventSigmaDefault()
        if ('preventDefault' in orig) (orig as MouseEvent).preventDefault()
        return
      }

      if (runtime.edgeRewire) return

      runtime.linkDrag = null
      runtime.dragNodeId = node
      body.vx = 0
      body.vy = 0
    })

    sigma.on('moveBody', ({ event }) => {
      const pos = sigma.viewportToGraph(event)

      if (runtime.linkDrag) {
        const targetId = findNearestNodeId(pos.x, pos.y, runtime.linkDrag.sourceId)
        const mode = targetId
          ? resolveLinkMode(runtime.linkDrag.sourceId, targetId)
          : 'semantic'
        runtime.linkDrag = {
          ...runtime.linkDrag,
          x: pos.x,
          y: pos.y,
          targetId,
          mode,
        }
        container.style.cursor = targetId ? 'copy' : 'crosshair'
        event.preventSigmaDefault()
        event.original.preventDefault()
        event.original.stopPropagation()
        return
      }

      if (runtime.edgeRewire) {
        let exclude: string | undefined
        for (const re of runtime.visibleEdges) {
          const edgeKey = graph.hasEdge(re.originalId) ? re.originalId : re.key
          if (!graph.hasEdge(edgeKey)) continue
          const attrs = graph.getEdgeAttributes(edgeKey)
          if ((attrs.db_edge_id || edgeKey) !== runtime.edgeRewire.edgeId) continue
          exclude =
            runtime.edgeRewire.endpoint === 'source' ? re.source : re.target
          break
        }
        const targetId = findNearestNodeId(pos.x, pos.y, exclude)
        runtime.edgeRewire = {
          ...runtime.edgeRewire,
          x: pos.x,
          y: pos.y,
          targetId,
        }
        container.style.cursor = targetId ? 'copy' : 'crosshair'
        event.preventSigmaDefault()
        event.original.preventDefault()
        event.original.stopPropagation()
        return
      }

      if (!runtime.dragNodeId) return
      const body = runtime.bodies.get(runtime.dragNodeId)
      if (!body) return
      body.x = pos.x
      body.y = pos.y
      container.style.cursor = 'grabbing'
      runtime.hoveredNodeId = null
      runtime.hoveredEdgeKey = null
      callbacksRef.current.onHoverNode(null, null)
      event.preventSigmaDefault()
      event.original.preventDefault()
      event.original.stopPropagation()
    })

    const endDrag = () => {
      if (runtime.linkDrag) {
        const { sourceId, targetId, mode } = runtime.linkDrag
        runtime.linkDrag = null
        container.style.cursor = 'grab'
        if (targetId && targetId !== sourceId) {
          callbacksRef.current.onLinkIdeas?.(sourceId, targetId, mode)
        }
        return
      }

      if (runtime.edgeRewire) {
        const { edgeId, endpoint, targetId } = runtime.edgeRewire
        let isFamily = false
        for (const re of runtime.visibleEdges) {
          const edgeKey = graph.hasEdge(re.originalId) ? re.originalId : re.key
          if (!graph.hasEdge(edgeKey)) continue
          const attrs = graph.getEdgeAttributes(edgeKey)
          if ((attrs.db_edge_id || edgeKey) === edgeId) {
            isFamily = FAMILY_TYPES.has(attrs.relationship_type ?? '')
            break
          }
        }
        runtime.edgeRewire = null
        container.style.cursor = 'grab'
        if (targetId) {
          callbacksRef.current.onRewireEdge?.({
            edgeId,
            endpoint,
            newIdeaId: targetId,
            isFamily,
          })
        }
        return
      }

      if (runtime.dragNodeId) {
        const id = runtime.dragNodeId
        const body = runtime.bodies.get(id)
        if (layout && body) layout.queue(id, { x: body.x, y: body.y })
        else applyReleaseNudge(runtime, id)
        runtime.dragNodeId = null
      }
      container.style.cursor = 'grab'
    }
    sigma.on('upNode', endDrag)
    sigma.on('upStage', endDrag)
    // Release outside the canvas / node still completes or cancels the gesture.
    window.addEventListener('mouseup', endDrag)

    sigma.on('clickNode', ({ node }) => {
      if (runtime.linkDrag || runtime.edgeRewire) return
      callbacksRef.current.onSelectNode(node)
    })

    sigma.on('clickStage', () => {
      if (runtime.linkDrag || runtime.edgeRewire) return
      callbacksRef.current.onSelectNode(null)
    })

    sigma.on('doubleClickNode', payload => {
      payload.preventSigmaDefault()
      const attrs = graph.getNodeAttributes(payload.node)
      if (attrs.is_parent) {
        callbacksRef.current.onToggleParent(payload.node)
        return
      }
      callbacksRef.current.onSelectNode(payload.node)
      const display = sigma.getNodeDisplayData(payload.node)
      if (display) {
        sigma
          .getCamera()
          .animate({ x: display.x, y: display.y, ratio: 1 / 1.6 }, { duration: 600 })
      }
    })

    sigma.on('doubleClickStage', payload => {
      payload.preventSigmaDefault()
      const pos = sigma.viewportToGraph(payload.event)
      explodeNodes(runtime, pos.x, pos.y)
    })

    sigma.on('enterNode', ({ node, event }) => {
      if (runtime.dragNodeId || runtime.linkDrag || runtime.edgeRewire) return
      runtime.hoveredNodeId = node
      runtime.hoveredEdgeKey = null
      container.style.cursor = 'pointer'
      callbacksRef.current.onHoverNode(nodeFromGraph(graph, node), {
        x: event.x,
        y: event.y,
      })
    })

    sigma.on('leaveNode', () => {
      runtime.hoveredNodeId = null
      container.style.cursor =
        runtime.dragNodeId || runtime.linkDrag || runtime.edgeRewire
          ? 'crosshair'
          : 'grab'
      callbacksRef.current.onHoverNode(null, null)
    })

    const onCaptorMove = (coords: {
      x: number
      y: number
      // sigma mouseCaptor mousemove may include graph-ready coords via viewportToGraph
    }) => {
      if (runtime.linkDrag || runtime.edgeRewire) {
        const pos = sigma.viewportToGraph(coords)
        if (runtime.linkDrag) {
          const targetId = findNearestNodeId(pos.x, pos.y, runtime.linkDrag.sourceId)
          const mode = targetId
            ? resolveLinkMode(runtime.linkDrag.sourceId, targetId)
            : 'semantic'
          runtime.linkDrag = {
            ...runtime.linkDrag,
            x: pos.x,
            y: pos.y,
            targetId,
            mode,
          }
          container.style.cursor = targetId ? 'copy' : 'crosshair'
        } else if (runtime.edgeRewire) {
          let exclude: string | undefined
          for (const re of runtime.visibleEdges) {
            const edgeKey = graph.hasEdge(re.originalId) ? re.originalId : re.key
            if (!graph.hasEdge(edgeKey)) continue
            const attrs = graph.getEdgeAttributes(edgeKey)
            if ((attrs.db_edge_id || edgeKey) !== runtime.edgeRewire.edgeId) continue
            exclude =
              runtime.edgeRewire.endpoint === 'source' ? re.source : re.target
            break
          }
          const targetId = findNearestNodeId(pos.x, pos.y, exclude)
          runtime.edgeRewire = {
            ...runtime.edgeRewire,
            x: pos.x,
            y: pos.y,
            targetId,
          }
          container.style.cursor = targetId ? 'copy' : 'crosshair'
        }
        return
      }
      if (runtime.hoveredNodeId) {
        runtime.hoveredEdgeKey = null
        if (!runtime.dragNodeId) {
          callbacksRef.current.onHoverMove({ x: coords.x, y: coords.y })
        }
        return
      }
      const edgeKey = findNearestEdgeKey(coords.x, coords.y)
      runtime.hoveredEdgeKey = edgeKey
      container.style.cursor = edgeKey ? 'pointer' : 'grab'
    }
    mouseCaptor.on('mousemove', onCaptorMove)

    // ---- Physics loop (old tick(): full sim for 500 frames, then ambient) ----

    let raf = 0
    let killed = false
    let lastTime = performance.now()
    function tick() {
      if (killed) return
      const now = performance.now()
      const dtScale = Math.min(3, Math.max(0.2, (now - lastTime) / (1000 / 60)))
      lastTime = now
      runtime.frameCount += dtScale
      stepClusterAnimations(runtime, now)
      stepThemeHalos(runtime, now, dtScale)
      const reading = runtime.hoveredNodeId || runtime.hoveredEdgeKey || runtime.selectedNodeId || runtime.dragNodeId
      if (!reading) {
        if (runtime.frameCount <= 500) simulateStep(runtime, dtScale)
        else simulateAmbientStep(runtime, dtScale)
      }
      writeBodiesToGraph(runtime)
      styleCtxRef.current = buildEdgeStyleContext(runtime, buildDiscoveryStyleInputs(runtime, now))
      if (layout) { applySavedPositions(runtime, layout); writeBodiesToGraph(runtime) }
      sigma.refresh()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    callbacksRef.current.onSigmaReady(sigma)

    return () => {
      killed = true
      cancelAnimationFrame(raf)
      window.removeEventListener('mouseup', endDrag)
      mouseCaptor.off('mousemove', onCaptorMove)
      mouseCaptor.off('mousedown', onCaptorDown)
      callbacksRef.current.onSigmaReady(null)
      sigma.kill()
      unsubscribeLayout?.()
      if (cameraTimer) clearTimeout(cameraTimer)
      container.removeEventListener('wheel', saveCamera)
      container.removeEventListener('pointerup', saveCamera)
    }
  }, [runtime, graphReady, layout])

  // Immediate, explicit repaint the instant selection changes, instead of
  // relying solely on the passive per-frame tick loop above to eventually
  // catch up (that loop can be throttled by Chrome when the tab isn't
  // considered actively frontmost). Writes runtime.selectedNodeId itself
  // rather than assuming KnowledgeGraph.tsx's own selection-sync effect has
  // already run — React fires child-component effects (this one) before
  // parent-component effects in the same commit, so this can't depend on
  // the parent having gone first. onSelectionChanged is idempotent/pure, so
  // KnowledgeGraph.tsx's effect calling it again moments later is harmless.
  useEffect(() => {
    configureGraphRuntime(runtime, { selectedNodeId })
    onSelectionChanged(runtime, selectedNodeId)
    if (!sigmaRef.current) return
    styleCtxRef.current = buildEdgeStyleContext(runtime, buildDiscoveryStyleInputs(runtime, performance.now()))
    sigmaRef.current.refresh()
  }, [selectedNodeId, runtime])

  // Same immediate-repaint reasoning for the contradiction filter, kept as
  // its own effect (not merged with the one above) so toggling the filter
  // never re-triggers onSelectionChanged's selectionStartTime reset — that
  // would spuriously restart the discovery fade-in/bridge-pulse animation
  // even though the selection itself didn't change.
  useEffect(() => {
    configureGraphRuntime(runtime, { contraFilter })
    if (!sigmaRef.current) return
    styleCtxRef.current = buildEdgeStyleContext(runtime, buildDiscoveryStyleInputs(runtime, performance.now()))
    sigmaRef.current.refresh()
  }, [contraFilter, runtime])

  useEffect(() => {
    configureGraphRuntime(runtime, { evidenceFilter })
    if (!sigmaRef.current) return
    styleCtxRef.current = buildEdgeStyleContext(runtime, buildDiscoveryStyleInputs(runtime, performance.now()))
    sigmaRef.current.refresh()
  }, [evidenceFilter, runtime])

  return (
    <div
      ref={containerRef}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
    />
  )
}
