'use client'

import { useEffect } from 'react'
import type Sigma from 'sigma'
import { connectionCaption } from '@/lib/claims'
import { rgba, truncateWords } from './graph-data-adapter'
import { quadraticMidpoint } from './graph-curve'
import { buildEdgeStyleContext, getEdgeStyle } from './graph-edge-style'
import { buildDiscoveryStyleInputs } from './graph-discovery-controller'
import { getNodeVisualStyle } from './graph-node-style'
import type { EdgeAttributes, GraphRuntime, NodeAttributes } from './graph-types'

type SigmaInstance = Sigma<NodeAttributes, EdgeAttributes>

type Props = {
  sigma: SigmaInstance | null
  runtime: GraphRuntime
}

/**
 * 2D canvas overlays synced to sigma's camera, redrawn on sigma's
 * `afterRender` event so they never lag a frame. Three canvas layers are
 * created inside sigma's own container (pointer-events: none):
 *
 * - one at the very bottom of the stack (before sigma's `edges` layer) for
 *   cluster (theme) halos — soft radial-gradient clouds behind everything
 *   else, including edges;
 * - one *below* the WebGL nodes layer (but above edges) for everything the
 *   old renderer drew under node bodies: the node glow pass, dashed strength
 *   edges, family edges, dashed contradiction/cross-domain/same-domain edges
 *   (WebGL has no dashed-line support, and old z-order put all edges beneath
 *   all nodes);
 * - one *above* the node layer for decorations the old renderer drew on top:
 *   contradiction `!` glyphs, parent dashed rings (+ collapsed inner rings),
 *   child dot badges, unthreaded dots, node labels and the double-click ripple.
 *
 * All geometry is converted with sigma.graphToViewport() and scaled by
 * sigma.getGraphToViewportRatio(), so line widths, dash patterns, fonts and
 * offsets zoom exactly like the old world-space canvas did.
 */
export default function GraphOverlayCanvas({ sigma, runtime }: Props) {
  useEffect(() => {
    if (!sigma) return

    // Guard against a transient sigma instance (e.g. one mid-teardown from a
    // dev-mode Strict Mode double-invoke of the sibling GraphSigmaCanvas
    // effect that owns the Sigma lifecycle): if layer creation fails, bail
    // out quietly instead of throwing past the WebGL error boundary. The
    // effect re-fires once `sigma` settles to the stable instance.
    let haloCanvas: HTMLCanvasElement
    let underCanvas: HTMLCanvasElement
    let overCanvas: HTMLCanvasElement
    try {
      haloCanvas = sigma.createCanvas('graph-theme-halos', {
        beforeLayer: 'edges',
        style: { pointerEvents: 'none' },
      })
      underCanvas = sigma.createCanvas('graph-dashed-edges', {
        beforeLayer: 'nodes',
        style: { pointerEvents: 'none' },
      })
      overCanvas = sigma.createCanvas('graph-decorations', {
        beforeLayer: 'mouse',
        style: { pointerEvents: 'none' },
      })
    } catch (error) {
      console.warn('[graph] overlay canvas setup skipped for a stale sigma instance:', error)
      return
    }
    const haloCtx = haloCanvas.getContext('2d')
    const underCtx = underCanvas.getContext('2d')
    const overCtx = overCanvas.getContext('2d')
    if (!haloCtx || !underCtx || !overCtx) return

    function sizeCanvases() {
      if (!sigma) return
      const { width, height } = sigma.getDimensions()
      const dpr = window.devicePixelRatio || 1
      for (const canvas of [haloCanvas, underCanvas, overCanvas]) {
        const w = Math.round(width * dpr)
        const h = Math.round(height * dpr)
        if (canvas.width !== w) canvas.width = w
        if (canvas.height !== h) canvas.height = h
        canvas.style.width = `${width}px`
        canvas.style.height = `${height}px`
      }
    }
    sizeCanvases()
    sigma.on('resize', sizeCanvases)

    function matchesSearch(attrs: NodeAttributes): boolean {
      const q = runtime.search.trim().toLowerCase()
      if (!q) return true
      return attrs.label.toLowerCase().includes(q)
    }

    function edgePath(
      ctx: CanvasRenderingContext2D,
      ax: number,
      ay: number,
      bx: number,
      by: number,
      curvature: number
    ) {
      // Same perpendicular-offset quadratic bezier as the old edgePath(),
      // evaluated in viewport space (the camera transform is a uniform
      // scale + translation, so the curve is identical).
      const midX = (ax + bx) / 2
      const midY = (ay + by) / 2
      const perpX = -(by - ay)
      const perpY = bx - ax
      const perpLen = Math.sqrt(perpX * perpX + perpY * perpY) || 1
      const dist = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2)
      const cpX = midX + (perpX / perpLen) * dist * curvature
      const cpY = midY + (perpY / perpLen) * dist * curvature
      ctx.beginPath()
      ctx.moveTo(ax, ay)
      ctx.quadraticCurveTo(cpX, cpY, bx, by)
    }

    function drawEdgeTypeLabel(
      ax: number,
      ay: number,
      bx: number,
      by: number,
      curvature: number,
      text: string,
      scale: number
    ) {
      const mid = quadraticMidpoint(ax, ay, bx, by, curvature)
      overCtx!.save()
      overCtx!.font = `500 ${10 * scale}px ui-monospace, SFMono-Regular, Menlo, monospace`
      overCtx!.textAlign = 'center'
      overCtx!.textBaseline = 'middle'
      const metrics = overCtx!.measureText(text)
      const padX = 5 * scale
      const padY = 3.5 * scale
      const h = 12 * scale
      const w = metrics.width
      overCtx!.fillStyle = 'rgba(8,8,16,0.86)'
      overCtx!.beginPath()
      overCtx!.roundRect(
        mid.x - w / 2 - padX,
        mid.y - h / 2 - padY,
        w + padX * 2,
        h + padY * 2,
        3 * scale
      )
      overCtx!.fill()
      overCtx!.fillStyle = 'rgba(226,232,240,0.88)'
      overCtx!.fillText(text, mid.x, mid.y)
      overCtx!.restore()
    }

    function draw() {
      if (!sigma) return
      const s = sigma
      const { width, height } = s.getDimensions()
      const dpr = window.devicePixelRatio || 1
      const graph = s.getGraph()

      haloCtx!.setTransform(dpr, 0, 0, dpr, 0, 0)
      underCtx!.setTransform(dpr, 0, 0, dpr, 0, 0)
      overCtx!.setTransform(dpr, 0, 0, dpr, 0, 0)
      haloCtx!.clearRect(0, 0, width, height)
      underCtx!.clearRect(0, 0, width, height)
      overCtx!.clearRect(0, 0, width, height)

      const scale = sigma.getGraphToViewportRatio()
      const now = performance.now()
      // eslint-disable-next-line react-hooks/immutability -- GraphRuntime is an imperative canvas/sigma runtime, not render state.
      const ctxStyle = buildEdgeStyleContext(runtime, buildDiscoveryStyleInputs(runtime, now))
      const hasFilter = !!runtime.search.trim() || runtime.contraFilter

      // ---- Cluster (theme) halos (very bottom of the stack, beneath edges) ----
      // Radial gradients only — no ctx.filter blur, which would be a real
      // cost re-evaluated across every theme every afterRender. A gradient
      // already fades smoothly to 0 alpha at the edge, reading as a soft
      // blurred cloud at low opacity without any blur filter.
      for (const halo of runtime.themeHalos) {
        if (halo.radius <= 0) continue
        const center = sigma.graphToViewport({ x: halo.x, y: halo.y })
        const r = halo.radius * scale
        if (r <= 0) continue
        const gradient = haloCtx!.createRadialGradient(center.x, center.y, 0, center.x, center.y, r)
        gradient.addColorStop(0, rgba(halo.color, 0.03))
        gradient.addColorStop(0.4, rgba(halo.color, 0.02))
        gradient.addColorStop(1, rgba(halo.color, 0))
        haloCtx!.fillStyle = gradient
        haloCtx!.beginPath()
        haloCtx!.arc(center.x, center.y, r, 0, Math.PI * 2)
        haloCtx!.fill()
      }

      // ---- Ambient glow on large nodes (under-canvas, drawn before the
      // dashed edges below so lines stay crisp over the soft glow) ----
      const GLOW_RADIUS_RAMP_START = 40
      const GLOW_RADIUS_RAMP_END = 44
      graph.forEachNode((id, attrs) => {
        if (!runtime.visibleNodeIds.has(id)) return
        const ramp = Math.max(
          0,
          Math.min(
            1,
            (attrs.radius - GLOW_RADIUS_RAMP_START) /
              (GLOW_RADIUS_RAMP_END - GLOW_RADIUS_RAMP_START)
          )
        )
        if (ramp <= 0) return
        const body = runtime.bodies.get(id)
        if (!body) return
        // Multiply by the same composed node alpha as the node body itself
        // (graph-node-style.ts) so glow dims/brightens in lockstep with
        // highlight/selection/depth state.
        const { alpha: nodeAlpha } = getNodeVisualStyle(runtime, id, attrs, ctxStyle)
        const glowAlpha = ramp * nodeAlpha
        if (glowAlpha <= 0) return
        const v = sigma.graphToViewport({ x: body.x, y: body.y })
        const r = attrs.radius * 1.15 * scale
        if (r <= 0) return
        const gradient = underCtx!.createRadialGradient(v.x, v.y, 0, v.x, v.y, r)
        gradient.addColorStop(0, rgba(attrs.color, 0.007 * glowAlpha))
        gradient.addColorStop(0.4, rgba(attrs.color, 0.003 * glowAlpha))
        gradient.addColorStop(1, rgba(attrs.color, 0))
        underCtx!.fillStyle = gradient
        underCtx!.beginPath()
        underCtx!.arc(v.x, v.y, r, 0, Math.PI * 2)
        underCtx!.fill()
      })

      // ---- Dashed edges (below node bodies) ----
      // Old code sorted by strength ascending before drawing.
      const sortedEdges = [...runtime.visibleEdges].sort(
        (a, b) => (a.strength_score ?? 0) - (b.strength_score ?? 0)
      )
      for (const re of sortedEdges) {
        if (!graph.hasNode(re.source) || !graph.hasNode(re.target)) continue
        const sourceAttrs = graph.getNodeAttributes(re.source)
        const targetAttrs = graph.getNodeAttributes(re.target)
        const style = getEdgeStyle(
          re,
          sourceAttrs.color,
          sourceAttrs.cluster !== targetAttrs.cluster,
          ctxStyle
        )
        if (style.hidden || !style.dashed) continue
        const aBody = runtime.bodies.get(re.source)
        const bBody = runtime.bodies.get(re.target)
        if (!aBody || !bBody) continue
        const a = sigma.graphToViewport({ x: aBody.x, y: aBody.y })
        const b = sigma.graphToViewport({ x: bBody.x, y: bBody.y })
        underCtx!.strokeStyle = style.color
        underCtx!.lineWidth = style.width * scale
        underCtx!.setLineDash(style.dash.map(d => d * scale))
        edgePath(underCtx!, a.x, a.y, b.x, b.y, re.curvature)
        underCtx!.stroke()
        underCtx!.setLineDash([])
      }

      // ---- Node decorations (above node bodies) ----
      graph.forEachNode((id, attrs) => {
        if (!runtime.visibleNodeIds.has(id)) return
        const body = runtime.bodies.get(id)
        if (!body) return
        const v = sigma.graphToViewport({ x: body.x, y: body.y })

        const isHovered = runtime.hoveredNodeId === id
        const isSelected = runtime.selectedNodeId === id
        const isContradictionFocused = ctxStyle.contradictionNodeIds.has(id)
        const isMatch = runtime.contraFilter ? isContradictionFocused : matchesSearch(attrs)
        const { alpha: nodeAlpha, drawRadius } = getNodeVisualStyle(runtime, id, attrs, ctxStyle)

        // Decorations use the same composed depth × highlight × selection
        // alpha as the node body itself (graph-node-style.ts), so rings/
        // badges/glyphs dim and brighten in lockstep with the node.
        overCtx!.globalAlpha = nodeAlpha

        if (attrs.is_parent) {
          overCtx!.beginPath()
          overCtx!.arc(v.x, v.y, (attrs.radius + 6) * scale, 0, Math.PI * 2)
          overCtx!.strokeStyle = rgba(attrs.color, 0.4)
          overCtx!.lineWidth = 1.5 * scale
          overCtx!.setLineDash([3 * scale, 3 * scale])
          overCtx!.stroke()
          overCtx!.setLineDash([])
        }

        if (attrs.is_parent && runtime.collapsedClusters.has(id)) {
          for (let ring = 1; ring <= 2; ring++) {
            const ringRadius = attrs.radius - ring * 3
            if (ringRadius <= 0) continue
            overCtx!.beginPath()
            overCtx!.arc(v.x, v.y, ringRadius * scale, 0, Math.PI * 2)
            overCtx!.strokeStyle = rgba('#0d0d1a', 0.6)
            overCtx!.lineWidth = 1.5 * scale
            overCtx!.stroke()
          }
        }

        if (isSelected) {
          // Outer glow: soft radial gradient behind the ring, marking the
          // selected node as the unambiguous focal point.
          const glowRadius = (attrs.radius + 10) * scale
          const glowGradient = overCtx!.createRadialGradient(
            v.x,
            v.y,
            0,
            v.x,
            v.y,
            glowRadius
          )
          glowGradient.addColorStop(0, rgba(attrs.color, 0.18))
          glowGradient.addColorStop(0.4, rgba(attrs.color, 0.08))
          glowGradient.addColorStop(1, rgba(attrs.color, 0))
          overCtx!.beginPath()
          overCtx!.arc(v.x, v.y, glowRadius, 0, Math.PI * 2)
          overCtx!.fillStyle = glowGradient
          overCtx!.fill()

          // Solid ring.
          overCtx!.beginPath()
          overCtx!.arc(v.x, v.y, (attrs.radius + 8) * scale, 0, Math.PI * 2)
          overCtx!.setLineDash([])
          overCtx!.strokeStyle = rgba(attrs.color, 0.9)
          overCtx!.lineWidth = 2 * scale
          overCtx!.stroke()

          // Breathing pulse ring (~1.8s period).
          const pulse = (Math.sin(now / 900) + 1) / 2
          overCtx!.beginPath()
          overCtx!.arc(
            v.x,
            v.y,
            (attrs.radius + 10 + pulse * 8) * scale,
            0,
            Math.PI * 2
          )
          overCtx!.strokeStyle = rgba(attrs.color, 0.3 + pulse * 0.25)
          overCtx!.lineWidth = 1.5 * scale
          overCtx!.stroke()
        }

        if (attrs.is_child) {
          overCtx!.beginPath()
          overCtx!.arc(
            v.x + attrs.radius * 0.7 * scale,
            v.y - attrs.radius * 0.7 * scale,
            3 * scale,
            0,
            Math.PI * 2
          )
          overCtx!.fillStyle = rgba(attrs.color, 0.6)
          overCtx!.fill()
        }

        if (attrs.thread_id == null) {
          overCtx!.beginPath()
          overCtx!.arc(
            v.x + attrs.radius * 0.72 * scale,
            v.y + attrs.radius * 0.72 * scale,
            3.25 * scale,
            0,
            Math.PI * 2
          )
          overCtx!.fillStyle = '#38bdf8'
          overCtx!.fill()
        }

        if (attrs.contradiction_flag) {
          overCtx!.font = `bold ${11 * scale}px Inter, sans-serif`
          overCtx!.fillStyle = '#ef4444'
          overCtx!.textAlign = 'center'
          overCtx!.textBaseline = 'middle'
          overCtx!.fillText('!', v.x, v.y)
        }

        const shouldDrawLabel = isHovered || isSelected || (hasFilter && isMatch)
        if (shouldDrawLabel) {
          let label = 'rgba(255,255,255,0.78)'
          if (isSelected) label = 'rgba(255,255,255,0.95)'
          if (hasFilter && isMatch) label = 'rgba(255,255,255,0.9)'

          overCtx!.font = `${11 * scale}px Inter, sans-serif`
          overCtx!.textAlign = 'center'
          overCtx!.textBaseline = 'top'
          overCtx!.fillStyle = label
          overCtx!.fillText(
            truncateWords(attrs.label, 4),
            v.x,
            v.y + ((isSelected ? drawRadius * 1.25 : drawRadius) + 7) * scale
          )
        }
        overCtx!.globalAlpha = 1
      })

      // Type labels on hover / inspect only — never a thesis, never at rest.
      {
        const labeled = new Set<string>()
        const maybeLabel = (re: (typeof runtime.visibleEdges)[number]) => {
          if (labeled.has(re.key)) return
          if (!graph.hasNode(re.source) || !graph.hasNode(re.target)) return
          const sourceAttrs = graph.getNodeAttributes(re.source)
          const targetAttrs = graph.getNodeAttributes(re.target)
          const style = getEdgeStyle(
            re,
            sourceAttrs.color,
            sourceAttrs.cluster !== targetAttrs.cluster,
            ctxStyle
          )
          if (style.hidden) return
          const aBody = runtime.bodies.get(re.source)
          const bBody = runtime.bodies.get(re.target)
          if (!aBody || !bBody) return
          const a = sigma.graphToViewport({ x: aBody.x, y: aBody.y })
          const b = sigma.graphToViewport({ x: bBody.x, y: bBody.y })
          labeled.add(re.key)
          drawEdgeTypeLabel(
            a.x,
            a.y,
            b.x,
            b.y,
            re.curvature,
            connectionCaption(re),
            scale
          )
        }

        if (runtime.hoveredEdgeKey) {
          const hovered = runtime.visibleEdgeByKey.get(runtime.hoveredEdgeKey)
          if (hovered) maybeLabel(hovered)
        }
        if (runtime.selectedNodeId) {
          const connected = runtime.visibleEdges.filter(
            re =>
              re.source === runtime.selectedNodeId ||
              re.target === runtime.selectedNodeId
          )
          connected.sort((a, b) => (b.strength_score ?? 0) - (a.strength_score ?? 0))
          for (const re of connected.slice(0, 12)) maybeLabel(re)
        }
      }

      // ---- Double-click ripple ----
      const ripple = runtime.ripple
      if (ripple.active) {
        const elapsed = now - ripple.startTime
        if (elapsed >= 400) {
          ripple.active = false
        } else {
          const t = elapsed / 400
          const radius = t * 80
          const alpha = 0.4 * (1 - t)
          const center = sigma.graphToViewport({ x: ripple.x, y: ripple.y })
          overCtx!.beginPath()
          overCtx!.arc(center.x, center.y, radius * scale, 0, Math.PI * 2)
          overCtx!.strokeStyle = `rgba(139, 92, 246, ${alpha.toFixed(3)})`
          overCtx!.lineWidth = 1.5 * scale
          overCtx!.stroke()
        }
      }

      // ---- Link / rewire rubber-band ----
      const FAMILY_TYPES = new Set(['parent-child', 'child-parent', 'sibling', 'co-capture'])

      function drawRubberBand(
        fromX: number,
        fromY: number,
        toX: number,
        toY: number,
        targetId: string | null,
        accent: string
      ) {
        const from = s.graphToViewport({ x: fromX, y: fromY })
        const to = s.graphToViewport({ x: toX, y: toY })
        overCtx!.beginPath()
        overCtx!.moveTo(from.x, from.y)
        overCtx!.lineTo(to.x, to.y)
        overCtx!.strokeStyle = accent
        overCtx!.lineWidth = 2 * scale
        overCtx!.setLineDash([6 * scale, 4 * scale])
        overCtx!.stroke()
        overCtx!.setLineDash([])
        overCtx!.beginPath()
        overCtx!.arc(to.x, to.y, 4 * scale, 0, Math.PI * 2)
        overCtx!.fillStyle = accent
        overCtx!.fill()
        if (targetId) {
          const tDisp = s.getNodeDisplayData(targetId)
          if (tDisp) {
            const tv = s.graphToViewport({ x: tDisp.x, y: tDisp.y })
            const r = (tDisp.size ?? 10) * 1.35
            overCtx!.beginPath()
            overCtx!.arc(tv.x, tv.y, r, 0, Math.PI * 2)
            overCtx!.strokeStyle = accent
            overCtx!.lineWidth = 2 * scale
            overCtx!.stroke()
          }
        }
      }

      if (runtime.linkDrag) {
        const src = runtime.bodies.get(runtime.linkDrag.sourceId)
        const fromX = src?.x ?? runtime.linkDrag.x
        const fromY = src?.y ?? runtime.linkDrag.y
        const accent =
          runtime.linkDrag.mode === 'reparent'
            ? 'rgba(96, 165, 250, 0.95)'
            : 'rgba(167, 139, 250, 0.95)'
        drawRubberBand(
          fromX,
          fromY,
          runtime.linkDrag.x,
          runtime.linkDrag.y,
          runtime.linkDrag.targetId,
          accent
        )
      }

      if (runtime.edgeRewire) {
        for (const re of runtime.visibleEdges) {
          const edgeKey = sigma.getGraph().hasEdge(re.originalId)
            ? re.originalId
            : re.key
          if (!sigma.getGraph().hasEdge(edgeKey)) continue
          const attrs = sigma.getGraph().getEdgeAttributes(edgeKey)
          if ((attrs.db_edge_id || edgeKey) !== runtime.edgeRewire.edgeId) continue
          const fixedId =
            runtime.edgeRewire.endpoint === 'source' ? re.target : re.source
          const fixed = runtime.bodies.get(fixedId)
          if (!fixed) break
          drawRubberBand(
            fixed.x,
            fixed.y,
            runtime.edgeRewire.x,
            runtime.edgeRewire.y,
            runtime.edgeRewire.targetId,
            FAMILY_TYPES.has(attrs.relationship_type ?? '')
              ? 'rgba(96, 165, 250, 0.95)'
              : 'rgba(167, 139, 250, 0.95)'
          )
          break
        }
      }
    }

    sigma.on('afterRender', draw)
    draw()

    return () => {
      sigma.off('afterRender', draw)
      sigma.off('resize', sizeCanvases)
      try {
        sigma.killLayer('graph-theme-halos')
        sigma.killLayer('graph-dashed-edges')
        sigma.killLayer('graph-decorations')
      } catch {
        // The sigma instance may already be killed during teardown.
      }
    }
  }, [sigma, runtime])

  return null
}
