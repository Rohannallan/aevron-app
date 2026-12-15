'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { colors, accentAlpha } from '@/lib/design-tokens'
import {
  FONT,
  CAPTURE_PREFILL,
  INSIGHT_INITIAL,
  INSIGHT_REVISED,
} from './constants'
import { useReducedMotion } from './useReducedMotion'
import {
  buildHomeGraph,
  homeGraphViewportScale,
  quadControl,
  rgba,
  truncateWords,
  type HEdge,
  type HNode,
} from './synthesis-graph-data'
import {
  KG_SYNTHESIS_DIM_LABEL,
  synthesisEdgePaint,
  synthesisNodeOpacity,
} from './knowledge-graph-render'
import { simulateGraph, simulateGraphAmbient } from './synthesis-graph-physics'
import SynthesisGraphSwitcher from './SynthesisGraphSwitcher'
import {
  useInView,
  revealStyle,
  SECTION_REVEAL_THRESHOLD,
  SECTION_REVEAL_ROOT_MARGIN,
} from './useInView'
import SectionContainer from './SectionContainer'
import { SYNTH_ZOOM_SEQUENCE_THRESHOLD, useSynthesisGraphZoom } from './useSynthesisGraphZoom'

/* --------------------------------------------------------------------------
 * Home knowledge graph — a faithful port of the product engine in
 * app/(main)/graph/_components/KnowledgeGraph.tsx. Same charge/spring physics,
 * the settle-then-ambient split, the separation guard, the quadratic-bezier
 * edge rendering with strength-based alpha/width/dash, cross-domain amber
 * edges, the #0d0d1a-backed colored nodes, labels-on-interaction, and camera
 * wheel-zoom / pan / double-tap to read a thought / reset. Wrapped with the synthesis
 * sequence (cluster connects, graph dims, insight + live capture). Scroll still
 * triggers the cluster sequence but no longer drives camera zoom.
 * ------------------------------------------------------------------------ */

type Phase = 'pre' | 'connecting' | 'insight' | 'revised'

// Module-scoped handle so the React zoom buttons can reach the canvas camera.
const cameraControl: { current: { zoomBy: (f: number) => void; reset: () => void } | null } = { current: null }

export default function SynthesisDemo() {
  const reduced = useReducedMotion()
  const sectionRef = useRef<HTMLElement>(null)
  const graphWrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const backdropRef = useRef<HTMLDivElement>(null)
  const { ref: headerRef, inView: headerInView } = useInView<HTMLDivElement>({
    threshold: SECTION_REVEAL_THRESHOLD,
    rootMargin: SECTION_REVEAL_ROOT_MARGIN,
  })

  const [phase, setPhase] = useState<Phase>('pre')
  const [submitted, setSubmitted] = useState(false)
  const [capture, setCapture] = useState(CAPTURE_PREFILL)
  const [captureMultiline, setCaptureMultiline] = useState(false)
  const [tooltip, setTooltip] = useState<{ x: number; y: number; text: string; meta: string } | null>(null)
  const [expandedThought, setExpandedThought] = useState<{
    id: string
    text: string
    meta: string
  } | null>(null)

  const base = useMemo(() => buildHomeGraph(), [])

  // Imperative state shared with the rAF loop.
  const phaseRef = useRef<Phase>('pre')
  const reducedRef = useRef(reduced)
  const captureRef = useRef(CAPTURE_PREFILL)
  const playedRef = useRef(false)
  const submitRef = useRef<null | (() => void)>(null)
  const scrollProgressRef = useRef(reduced ? 1 : 0)
  const clusterDrawStartRef = useRef<number | null>(null)
  const capturedDrawStartRef = useRef<number | null>(null)
  const pulseStartRef = useRef<number | null>(null)
  const expandedThoughtRef = useRef<string | null>(null)

  useEffect(() => {
    expandedThoughtRef.current = expandedThought?.id ?? null
  }, [expandedThought])

  const graphRuntime = useMemo(
    () => ({
      phaseRef,
      reducedRef,
      captureRef,
      scrollProgressRef,
      clusterDrawStartRef,
      capturedDrawStartRef,
      pulseStartRef,
      submitRef,
      setTooltip,
    }),
    [setTooltip]
  )

  useEffect(() => { phaseRef.current = phase }, [phase])
  useEffect(() => { reducedRef.current = reduced }, [reduced])

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)')
    const update = () => setCaptureMultiline(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])

  const onSubmit = () => {
    if (submitted || phase === 'pre' || phase === 'connecting') return
    setSubmitted(true)
    setPhase('revised')
    submitRef.current?.()
  }

  const onSequenceThreshold = useCallback(() => {
    setPhase('connecting')
    clusterDrawStartRef.current = performance.now()
    pulseStartRef.current = performance.now()
    const ms = 650 + 6 * 150 + 750
    window.setTimeout(() => setPhase('insight'), ms)
  }, [])

  useSynthesisGraphZoom({
    graphRef: graphWrapRef,
    backdropRef,
    scrollProgressRef,
    playedRef,
    reduced,
    onSequenceThreshold,
  })

  useEffect(() => {
    if (!reduced || playedRef.current) return
    playedRef.current = true
    scrollProgressRef.current = 1
    setPhase('insight')
  }, [reduced])

  useEffect(() => {
    const canvas = canvasRef.current
    const container = graphWrapRef.current
    const section = sectionRef.current
    if (!canvas || !container || !section) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const isMobileViewport = window.innerWidth < 768

    let W = 0
    let H = 0
    let raf = 0

    const nodes: HNode[] = base.nodes.map((n) => ({ ...n }))
    const edges: HEdge[] = base.edges.map((e) => ({ ...e }))
    const nodeMap = new Map(nodes.map((n) => [n.id, n]))
    const clusterIds = nodes.filter((n) => n.cluster).map((n) => n.id)

    const cam = { x: 0, y: 0, scale: 1, targetX: 0, targetY: 0, targetScale: 1 }
    const drag = { node: null as HNode | null, panning: false, lastX: 0, lastY: 0, downX: 0, downY: 0, moved: false }
    const pin = { nodeId: null as string | null }
    let hoveredId: string | null = null
    let selectedId: string | null = null
    let cameraLayoutFitted = false
    const maxNodeRadius = Math.max(...nodes.map((n) => n.radius), 40)

    /** Fixed camera from scatter bounds — never chases live node positions. */
    function fitCameraToLayout(snap = false) {
      if (W <= 0 || H <= 0) return
      const scale = homeGraphViewportScale(W, H, maxNodeRadius)
      cam.targetScale = scale
      cam.targetX = W / 2
      cam.targetY = H / 2
      if (snap) {
        cam.scale = scale
        cam.x = cam.targetX
        cam.y = cam.targetY
      }
      cameraLayoutFitted = true
    }

    /** Refit after graph topology changes (e.g. captured thought). */
    function fitGraphToView(snap = false) {
      if (nodes.length === 0 || W <= 0 || H <= 0) return
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (const n of nodes) {
        const labelPad = n.label ? 22 : 0
        minX = Math.min(minX, n.x - n.radius - 6)
        maxX = Math.max(maxX, n.x + n.radius + 6)
        minY = Math.min(minY, n.y - n.radius - 6)
        maxY = Math.max(maxY, n.y + n.radius + labelPad + 8)
      }
      const gw = Math.max(maxX - minX, 80)
      const gh = Math.max(maxY - minY, 80)
      const cx = (minX + maxX) / 2
      const cy = (minY + maxY) / 2
      const margin = 52
      const fitScale = Math.min((W - margin * 2) / gw, (H - margin * 2) / gh)
      const scale = Math.max(0.45, Math.min(1.15, fitScale))
      cam.targetScale = scale
      cam.targetX = W / 2 - cx * scale
      cam.targetY = H / 2 - cy * scale
      if (snap) {
        cam.scale = scale
        cam.x = cam.targetX
        cam.y = cam.targetY
      }
    }

    function resize() {
      W = container!.clientWidth
      H = container!.clientHeight
      if (W <= 0 || H <= 0) return
      const dpr = window.devicePixelRatio || 1
      canvas!.width = Math.round(W * dpr)
      canvas!.height = Math.round(H * dpr)
      canvas!.style.width = `${W}px`
      canvas!.style.height = `${H}px`
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)
      if (cameraLayoutFitted) fitCameraToLayout(true)
    }
    resize()
    fitCameraToLayout(true)
    let frame = 0
    let fitAfterCaptureFrame = -1

    function strokeEdge(a: HNode, b: HNode, index: number, progress = 1) {
      const { cpX, cpY } = quadControl(a, b, index)
      ctx!.beginPath()
      if (progress >= 1) {
        ctx!.moveTo(a.x, a.y)
        ctx!.quadraticCurveTo(cpX, cpY, b.x, b.y)
        return
      }
      const steps = 24
      const end = Math.max(1, Math.floor(steps * progress))
      ctx!.moveTo(a.x, a.y)
      for (let s = 1; s <= end; s++) {
        const t = (s / steps)
        const it = 1 - t
        const px = it * it * a.x + 2 * it * t * cpX + t * t * b.x
        const py = it * it * a.y + 2 * it * t * cpY + t * t * b.y
        ctx!.lineTo(px, py)
      }
    }

    function easeOutBack(t: number) {
      const c1 = 1.70158
      const c3 = c1 + 1
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
    }

    function draw(now: number) {
      ctx!.clearRect(0, 0, W, H)
      ctx!.save()
      ctx!.translate(cam.x, cam.y)
      ctx!.scale(cam.scale, cam.scale)

      const ph = phaseRef.current
      const sequenceActive = ph !== 'pre'
      const dim = ph === 'insight' || ph === 'revised'

      // Cluster connection progress (staggered draw-on).
      let clusterEdgeIndex = 0
      const drawCluster = clusterDrawStartRef.current
      const capturedStart = capturedDrawStartRef.current

      const sorted = [...edges].sort((a, b) => a.strength - b.strength)
      for (let i = 0; i < sorted.length; i++) {
        const e = sorted[i]
        const a = nodeMap.get(e.source)
        const b = nodeMap.get(e.target)
        if (!a || !b) continue

        if (e.kind === 'cluster') {
          if (!sequenceActive) continue
          let progress = 1
          if (drawCluster !== null && !reducedRef.current) {
            const local = clusterEdgeIndex * 150
            progress = Math.max(0, Math.min(1, (now - drawCluster - local) / 700))
          }
          clusterEdgeIndex++
          if (progress <= 0) continue
          ctx!.globalAlpha = 1
          ctx!.lineWidth = 1.6
          ctx!.setLineDash([])
          ctx!.strokeStyle = rgba('#8b5cf6', 0.85)
          ctx!.shadowColor = rgba('#8b5cf6', 0.6)
          ctx!.shadowBlur = 8
          strokeEdge(a, b, i, progress)
          ctx!.stroke()
          ctx!.shadowBlur = 0
          continue
        }

        if (e.kind === 'captured') {
          if (!submitRefSubmitted()) continue
          let progress = 1
          if (capturedStart !== null && !reducedRef.current) {
            progress = Math.max(0, Math.min(1, (now - capturedStart) / 700))
          }
          if (progress <= 0) continue
          ctx!.globalAlpha = 1
          ctx!.lineWidth = 1.8
          ctx!.setLineDash([])
          ctx!.strokeStyle = rgba('#a78bfa', 0.95)
          ctx!.shadowColor = rgba('#a78bfa', 0.7)
          ctx!.shadowBlur = 10
          strokeEdge(a, b, i, progress)
          ctx!.stroke()
          ctx!.shadowBlur = 0
          continue
        }

        // Ambient edges — always drawn; synthesis cluster stays forward via dim tiers.
        const paint = synthesisEdgePaint(e, a, b, dim)
        ctx!.globalAlpha = paint.globalAlpha
        ctx!.lineWidth = paint.lineWidth
        ctx!.setLineDash(paint.dashed ? [4, 4] : [])
        ctx!.strokeStyle = paint.stroke
        strokeEdge(a, b, i, 1)
        ctx!.stroke()
        ctx!.setLineDash([])
        ctx!.globalAlpha = 1
      }

      // Cluster pulse rings.
      if (pulseStartRef.current !== null && !reducedRef.current) {
        const pe = now - pulseStartRef.current
        if (pe < 1400) {
          for (const id of clusterIds) {
            const n = nodeMap.get(id)
            if (!n) continue
            const t = (pe % 700) / 700
            ctx!.beginPath()
            ctx!.arc(n.x, n.y, n.radius + t * 22, 0, Math.PI * 2)
            ctx!.strokeStyle = rgba('#8b5cf6', 0.4 * (1 - t))
            ctx!.lineWidth = 1.5
            ctx!.stroke()
          }
        } else {
          pulseStartRef.current = null
        }
      }

      // Nodes.
      for (const n of nodes) {
        const isHovered = hoveredId === n.id
        const isSelected = selectedId === n.id
        const isExpanded = expandedThoughtRef.current === n.id
        const dimNode = dim && !n.cluster
        let r = n.radius
        if (n.spawnTime !== null && !reducedRef.current) {
          const t = Math.min(1, (now - n.spawnTime) / 550)
          r = n.radius * easeOutBack(t)
        }

        ctx!.globalAlpha = synthesisNodeOpacity(dimNode)

        ctx!.beginPath()
        ctx!.arc(n.x, n.y, r, 0, Math.PI * 2)
        ctx!.fillStyle = '#0d0d1a'
        ctx!.fill()

        ctx!.beginPath()
        ctx!.arc(n.x, n.y, r, 0, Math.PI * 2)
        ctx!.fillStyle = rgba(n.color, 1)
        ctx!.strokeStyle = rgba(n.color, 1)
        ctx!.lineWidth = isSelected ? 2 : 1.5
        if (isHovered || isSelected || n.cluster) {
          ctx!.shadowColor = rgba(n.color, 0.8)
          ctx!.shadowBlur = isHovered || isSelected ? 16 : sequenceActive ? 12 : 0
        }
        ctx!.fill()
        ctx!.stroke()
        ctx!.shadowBlur = 0

        const shouldLabel =
          isHovered || isSelected || isExpanded || (sequenceActive && n.cluster)
        if (shouldLabel && n.label) {
          ctx!.globalAlpha = dimNode ? KG_SYNTHESIS_DIM_LABEL : 1
          ctx!.font = '11px Inter, sans-serif'
          ctx!.textAlign = 'center'
          ctx!.textBaseline = 'top'
          ctx!.fillStyle = isSelected || isExpanded ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.82)'
          ctx!.fillText(isExpanded ? n.label : truncateWords(n.label, 4), n.x, n.y + r + 7)
        }
        ctx!.globalAlpha = 1
      }

      ctx!.restore()
    }

    function submitRefSubmitted() {
      return capturedDrawStartRef.current !== null
    }

    function tick(now: number) {
      frame += 1
      const settle = frame <= 500
      pin.nodeId = drag.node?.id ?? null
      if (settle) simulateGraph(nodes, edges, nodeMap, pin)
      else if (!reducedRef.current) simulateGraphAmbient(nodes, pin)

      if (fitAfterCaptureFrame > 0 && frame === fitAfterCaptureFrame) {
        fitGraphToView(true)
        fitAfterCaptureFrame = -1
      }

      cam.x += (cam.targetX - cam.x) * 0.1
      cam.y += (cam.targetY - cam.y) * 0.1
      cam.scale += (cam.targetScale - cam.scale) * 0.1

      draw(now)
      raf = requestAnimationFrame(tick)
    }

    function mouseToWorld(mx: number, my: number) {
      return { x: (mx - cam.x) / cam.scale, y: (my - cam.y) / cam.scale }
    }
    function findNodeAt(wx: number, wy: number): HNode | null {
      for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i]
        if (Math.sqrt((wx - n.x) ** 2 + (wy - n.y) ** 2) <= n.radius) return n
      }
      return null
    }

    function openThought(node: HNode) {
      if (!node.label) return
      selectedId = node.id
      setExpandedThought({
        id: node.id,
        text: node.label,
        meta: `${node.connectionCount} connections · ${node.theme}`,
      })
      setTooltip(null)
    }

    function clientToLocal(clientX: number, clientY: number) {
      const rect = canvas!.getBoundingClientRect()
      return { mx: clientX - rect.left, my: clientY - rect.top }
    }

    function beginPointer(clientX: number, clientY: number) {
      const { mx, my } = clientToLocal(clientX, clientY)
      const w = mouseToWorld(mx, my)
      const node = findNodeAt(w.x, w.y)
      drag.downX = mx
      drag.downY = my
      drag.moved = false
      if (node) {
        drag.node = node
        node.vx = 0
        node.vy = 0
        drag.panning = false
      } else {
        drag.panning = true
        drag.lastX = clientX
        drag.lastY = clientY
      }
    }

    function movePointer(clientX: number, clientY: number) {
      const { mx, my } = clientToLocal(clientX, clientY)
      if (Math.hypot(mx - drag.downX, my - drag.downY) > 4) drag.moved = true
      const w = mouseToWorld(mx, my)
      if (drag.node) {
        drag.node.x = w.x
        drag.node.y = w.y
        canvas!.style.cursor = 'grabbing'
        hoveredId = null
        setTooltip(null)
        return
      }
      if (drag.panning) {
        cam.targetX += clientX - drag.lastX
        cam.targetY += clientY - drag.lastY
        drag.lastX = clientX
        drag.lastY = clientY
        canvas!.style.cursor = 'grabbing'
        return
      }
      const hovered = findNodeAt(w.x, w.y)
      hoveredId = hovered?.id ?? null
      if (hovered?.label) {
        canvas!.style.cursor = 'pointer'
        setTooltip({
          x: Math.min(mx + 16, W - 260),
          y: my - 8,
          text: truncateWords(hovered.label, 8),
          meta: `${hovered.connectionCount} connections · ${hovered.theme}`,
        })
      } else {
        canvas!.style.cursor = 'grab'
        setTooltip(null)
      }
    }

    function endPointer() {
      if (drag.node) drag.node = null
      drag.panning = false
      if (!drag.moved) {
        const w = mouseToWorld(drag.downX, drag.downY)
        const clicked = findNodeAt(w.x, w.y)
        selectedId = clicked ? clicked.id : null
      }
      canvas!.style.cursor = 'grab'
    }

    function onMouseDown(ev: MouseEvent) {
      if (ev.button !== 0) return
      beginPointer(ev.clientX, ev.clientY)
    }
    function onMouseMove(ev: MouseEvent) {
      movePointer(ev.clientX, ev.clientY)
    }
    function onMouseUp() {
      endPointer()
    }
    function onWindowMouseMove(ev: MouseEvent) {
      if (!drag.node && !drag.panning) return
      movePointer(ev.clientX, ev.clientY)
    }
    function onWindowMouseUp() {
      if (!drag.node && !drag.panning) return
      endPointer()
    }
    function onDblClick(ev: MouseEvent) {
      const rect = canvas!.getBoundingClientRect()
      const mx = ev.clientX - rect.left
      const my = ev.clientY - rect.top
      const w = mouseToWorld(mx, my)
      const node = findNodeAt(w.x, w.y)
      if (node) openThought(node)
    }

    let lastTapAt = 0
    let lastTapX = 0
    let lastTapY = 0

    function onTouchStart(ev: TouchEvent) {
      if (ev.touches.length !== 1) return
      const touch = ev.touches[0]
      beginPointer(touch.clientX, touch.clientY)
    }

    function onTouchMove(ev: TouchEvent) {
      if (ev.touches.length !== 1) return
      const touch = ev.touches[0]
      if (drag.node || drag.panning) {
        ev.preventDefault()
        movePointer(touch.clientX, touch.clientY)
      }
    }

    function onTouchEnd(ev: TouchEvent) {
      if (ev.changedTouches.length !== 1) return
      const touch = ev.changedTouches[0]
      const { mx, my } = clientToLocal(touch.clientX, touch.clientY)
      const now = Date.now()

      if (!drag.moved && now - lastTapAt < 320 && Math.hypot(mx - lastTapX, my - lastTapY) < 24) {
        const w = mouseToWorld(mx, my)
        const node = findNodeAt(w.x, w.y)
        if (node) {
          openThought(node)
          ev.preventDefault()
          drag.node = null
          drag.panning = false
          lastTapAt = 0
          return
        }
      }

      if (!drag.moved) {
        lastTapAt = now
        lastTapX = mx
        lastTapY = my
      }

      endPointer()
    }

    canvas.style.cursor = 'grab'
    canvas.addEventListener('mousedown', onMouseDown)
    canvas.addEventListener('mousemove', onMouseMove)
    canvas.addEventListener('mouseup', onMouseUp)
    canvas.addEventListener('dblclick', onDblClick)
    if (!isMobileViewport) {
      canvas.addEventListener('touchstart', onTouchStart, { passive: false })
      canvas.addEventListener('touchmove', onTouchMove, { passive: false })
      canvas.addEventListener('touchend', onTouchEnd, { passive: false })
    }
    window.addEventListener('mousemove', onWindowMouseMove)
    window.addEventListener('mouseup', onWindowMouseUp)
    window.addEventListener('resize', resize)

    // Camera control handles exposed to the React buttons.
    cameraControl.current = {
      zoomBy(factor: number) {
        cam.targetScale = Math.max(0.15, Math.min(5, cam.targetScale * factor))
      },
      reset() {
        fitCameraToLayout(true)
        selectedId = null
        setExpandedThought(null)
      },
    }

    // Submit handler: add the captured node + live edges into the live graph.
    submitRef.current = () => {
      const cxs = clusterIds.map((id) => nodeMap.get(id)!).filter(Boolean)
      const cx = cxs.reduce((s, n) => s + n.x, 0) / cxs.length
      const cy = cxs.reduce((s, n) => s + n.y, 0) / cxs.length
      const captured: HNode = {
        id: 'captured',
        label: captureRef.current,
        theme: 'avoidance',
        color: '#a78bfa',
        cluster: true,
        isFiller: false,
        radius: 16,
        x: cx - 150,
        y: cy + 130,
        z: 0,
        vx: 0,
        vy: 0,
        connectionCount: 2,
        spawnTime: performance.now(),
      }
      nodes.push(captured)
      nodeMap.set(captured.id, captured)
      const nearest = [...clusterIds]
        .map((id) => nodeMap.get(id)!)
        .sort((a, b) => Math.hypot(a.x - captured.x, a.y - captured.y) - Math.hypot(b.x - captured.x, b.y - captured.y))
        .slice(0, 2)
      for (const n of nearest) {
        edges.push({ source: captured.id, target: n.id, strength: 0.7, kind: 'captured' })
      }
      capturedDrawStartRef.current = performance.now()
      frame = Math.min(frame, 360) // re-engage a little settling so it eases in
      fitAfterCaptureFrame = frame + 160
    }

    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      canvas.removeEventListener('mousedown', onMouseDown)
      canvas.removeEventListener('mousemove', onMouseMove)
      canvas.removeEventListener('mouseup', onMouseUp)
      canvas.removeEventListener('dblclick', onDblClick)
      if (!isMobileViewport) {
        canvas.removeEventListener('touchstart', onTouchStart)
        canvas.removeEventListener('touchmove', onTouchMove)
        canvas.removeEventListener('touchend', onTouchEnd)
      }
      window.removeEventListener('mousemove', onWindowMouseMove)
      window.removeEventListener('mouseup', onWindowMouseUp)
      window.removeEventListener('resize', resize)
      submitRef.current = null
      cameraControl.current = null
    }
  }, [base, setExpandedThought])

  const insightVisible = phase === 'insight' || phase === 'revised'

  const captureFieldStyle = {
    border: `1px solid ${submitted ? accentAlpha(0.32) : 'rgba(255,255,255,0.1)'}`,
    boxShadow: submitted
      ? `0 0 0 1px ${accentAlpha(0.12)}, 0 14px 40px rgba(0,0,0,0.4)`
      : '0 14px 40px rgba(0,0,0,0.35)',
    transition: 'border-color 300ms ease, box-shadow 300ms ease',
  } as const

  const captureInputStyle = {
    fontFamily: FONT.inter,
    color: colors.body,
    opacity: submitted ? 0.65 : 1,
  } as const

  const submitButton = (
    <button
      type="button"
      onClick={onSubmit}
      disabled={submitted}
      className="home-synthesis-capture-submit"
      style={{
        fontFamily: FONT.inter,
        fontSize: 15,
        fontWeight: 600,
        padding: '0 26px',
        borderRadius: 11,
        border: 'none',
        cursor: submitted ? 'default' : 'pointer',
        color: '#0a0a0f',
        background: submitted
          ? 'rgba(167,139,250,0.45)'
          : `linear-gradient(180deg, ${colors.accentLight}, ${colors.accent})`,
        boxShadow: submitted ? 'none' : `0 6px 20px ${accentAlpha(0.32)}`,
        transition: 'background 300ms ease, box-shadow 220ms ease',
      }}
    >
      {submitted ? 'Connected' : 'Submit'}
    </button>
  )

  return (
    <section id="how-it-works" ref={sectionRef} className="section">
      <SectionContainer style={{ position: 'relative' }}>
        <div ref={headerRef} style={{ maxWidth: 580, marginBottom: 'clamp(16px, 2.5vw, 28px)', position: 'relative', zIndex: 4, ...revealStyle(headerInView, reduced) }}>
          <p
            style={{
              fontFamily: FONT.mono,
              fontSize: 13,
              fontWeight: 500,
              letterSpacing: '0.2em',
              textTransform: 'uppercase',
              color: colors.accentLight,
              margin: '0 0 18px',
            }}
          >
            The synthesis
          </p>
          <h2
            style={{
              fontFamily: FONT.inter,
              fontWeight: 300,
              fontSize: 'clamp(28px, 3.6vw, 44px)',
              lineHeight: 1.15,
              letterSpacing: '-0.02em',
              color: colors.hero,
              margin: 0,
            }}
          >
            Seventeen loose thoughts. Watch four of them{' '}
            <span style={{ fontFamily: FONT.serif, fontWeight: 500, color: colors.foreground }}>agree</span>{' '}
            on something you never said out loud.
          </h2>
        </div>

        {/* Graph stage — borderless canvas that bleeds into the page */}
        <div
          ref={graphWrapRef}
          className="home-synthesis-graph"
          style={{
            position: 'relative',
            height: 'clamp(560px, 86vh, 900px)',
            marginInline: 'calc(50% - 50vw)',
            width: '100vw',
          }}
        >
          <div
            aria-hidden
            className="home-stage-vignette-mask"
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 0,
              pointerEvents: 'none',
              backgroundColor: colors.background,
            }}
          />
          <div
            ref={backdropRef}
            aria-hidden
            className="home-stage-vignette-mask"
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 1,
              opacity: reduced ? 1 : 0.25,
              background:
                'radial-gradient(ellipse 70% 70% at 50% 50%, #0a0a0f 0%, rgba(10,10,15,0.92) 38%, rgba(10,10,15,0.55) 62%, transparent 82%)',
              pointerEvents: 'none',
            }}
          />
          <SynthesisGraphSwitcher
            mode="2d"
            base={base}
            runtime={graphRuntime}
            reduced={reduced}
            phase={phase}
            cameraControl={cameraControl}
            canvas={
              <canvas
                ref={canvasRef}
                className="home-synthesis-graph__canvas home-stage-vignette-mask"
                style={{
                  position: 'absolute',
                  inset: 0,
                  zIndex: 2,
                  cursor: 'grab',
                }}
              />
            }
          />

          <div className="home-synthesis-graph-controls">
            <div
              className="home-synthesis-graph-controls-zoom"
              style={{ display: 'flex', alignItems: 'center', gap: 8 }}
            >
              {[
                { label: '–', fn: () => cameraControl.current?.zoomBy(0.8), aria: 'Zoom out' },
                { label: '+', fn: () => cameraControl.current?.zoomBy(1.25), aria: 'Zoom in' },
              ].map((b) => (
                <button
                  key={b.aria}
                  type="button"
                  aria-label={b.aria}
                  onClick={b.fn}
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    border: '1px solid rgba(255,255,255,0.1)',
                    background: 'rgba(255,255,255,0.04)',
                    backdropFilter: 'blur(8px)',
                    WebkitBackdropFilter: 'blur(8px)',
                    color: colors.foregroundMuted,
                    fontFamily: FONT.inter,
                    fontSize: 16,
                    lineHeight: 1,
                    cursor: 'pointer',
                  }}
                >
                  {b.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => cameraControl.current?.reset()}
              style={{
                height: 32,
                padding: '0 14px',
                borderRadius: 8,
                border: '1px solid rgba(255,255,255,0.1)',
                background: 'rgba(255,255,255,0.04)',
                backdropFilter: 'blur(8px)',
                WebkitBackdropFilter: 'blur(8px)',
                color: colors.foregroundMuted,
                fontFamily: FONT.mono,
                fontSize: 11,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                cursor: 'pointer',
              }}
            >
              Reset view
            </button>
          </div>

          <p
            className="home-synthesis-graph-hint"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 'clamp(8px, 1vh, 12px)',
              margin: 0,
              textAlign: 'center',
              fontFamily: FONT.mono,
              fontSize: 12,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: 'rgba(232, 232, 242, 0.85)',
              pointerEvents: 'none',
              zIndex: 6,
            }}
          >
            Drag to pan · double-tap a node to read the thought
          </p>

          {expandedThought && (
            <div
              role="dialog"
              aria-label="Thought"
              onClick={() => setExpandedThought(null)}
              style={{
                position: 'absolute',
                inset: 0,
                zIndex: 10,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 'clamp(20px, 5vw, 48px)',
                background: 'rgba(8,8,15,0.55)',
                backdropFilter: 'blur(6px)',
                WebkitBackdropFilter: 'blur(6px)',
              }}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                style={{
                  maxWidth: 440,
                  width: '100%',
                  padding: 'clamp(22px, 3vw, 32px)',
                  borderRadius: 16,
                  background: 'rgba(20,20,32,0.96)',
                  border: `1px solid ${accentAlpha(0.22)}`,
                  boxShadow: '0 24px 60px rgba(0,0,0,0.55)',
                }}
              >
                <p
                  style={{
                    margin: 0,
                    fontFamily: FONT.inter,
                    fontSize: 'clamp(16px, 2vw, 20px)',
                    lineHeight: 1.55,
                    color: colors.hero,
                  }}
                >
                  {expandedThought.text}
                </p>
                <p
                  style={{
                    margin: '14px 0 0',
                    fontFamily: FONT.mono,
                    fontSize: 10.5,
                    letterSpacing: '0.1em',
                    textTransform: 'capitalize',
                    color: colors.foregroundSubtle,
                  }}
                >
                  {expandedThought.meta}
                </p>
                <button
                  type="button"
                  onClick={() => setExpandedThought(null)}
                  style={{
                    marginTop: 18,
                    fontFamily: FONT.mono,
                    fontSize: 10.5,
                    letterSpacing: '0.12em',
                    textTransform: 'uppercase',
                    color: colors.foregroundMuted,
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  Close
                </button>
              </div>
            </div>
          )}

          {tooltip && !expandedThought && (
            <div
              style={{
                position: 'absolute',
                left: tooltip.x,
                top: tooltip.y,
                maxWidth: 240,
                padding: '10px 14px',
                borderRadius: 10,
                background: 'rgba(20,20,32,0.92)',
                border: `1px solid ${accentAlpha(0.18)}`,
                backdropFilter: 'blur(12px)',
                WebkitBackdropFilter: 'blur(12px)',
                pointerEvents: 'none',
                zIndex: 8,
                boxShadow: '0 12px 30px rgba(0,0,0,0.5)',
              }}
            >
              <div style={{ fontFamily: FONT.inter, fontSize: 12.5, lineHeight: 1.5, color: colors.foreground }}>
                {tooltip.text}
              </div>
              <div style={{ fontFamily: FONT.mono, fontSize: 10, color: colors.foregroundSubtle, marginTop: 5, textTransform: 'capitalize' }}>
                {tooltip.meta}
              </div>
            </div>
          )}

          {/* Insight — offset left, scrim behind so it never fights the lines */}
          <div
            className="section-content-inset-left home-synthesis-insight"
            style={{
              position: 'absolute',
              opacity: insightVisible ? 1 : 0,
              transition: 'opacity 800ms ease',
              pointerEvents: 'none',
              zIndex: 7,
            }}
          >
            <div
              aria-hidden
              style={{
                position: 'absolute',
                inset: '-10% -16%',
                background:
                  'radial-gradient(ellipse at 42% 50%, rgba(8,8,15,0.85) 0%, rgba(8,8,15,0.5) 50%, transparent 80%)',
              }}
            />
            <div style={{ position: 'relative', minHeight: 'clamp(150px, 22vh, 220px)' }}>
              <p
                style={{
                  position: 'absolute',
                  inset: 0,
                  margin: 0,
                  fontFamily: FONT.serif,
                  fontWeight: 400,
                  fontSize: 'clamp(19px, 2.3vw, 28px)',
                  lineHeight: 1.42,
                  letterSpacing: '-0.01em',
                  color: colors.hero,
                  textShadow: '0 2px 30px rgba(0,0,0,0.6)',
                  opacity: insightVisible && phase !== 'revised' ? 1 : 0,
                  transform: insightVisible && phase !== 'revised' ? 'translateY(0)' : 'translateY(-6px)',
                  transition: 'opacity 650ms ease, transform 650ms ease',
                }}
              >
                {INSIGHT_INITIAL}
              </p>
              <p
                style={{
                  position: 'absolute',
                  inset: 0,
                  margin: 0,
                  fontFamily: FONT.serif,
                  fontWeight: 400,
                  fontSize: 'clamp(23px, 2.9vw, 35px)',
                  lineHeight: 1.34,
                  letterSpacing: '-0.01em',
                  color: colors.hero,
                  textShadow: '0 2px 30px rgba(0,0,0,0.6)',
                  opacity: phase === 'revised' ? 1 : 0,
                  transform: phase === 'revised' ? 'translateY(0)' : 'translateY(8px)',
                  transition: 'opacity 700ms ease 120ms, transform 700ms ease 120ms',
                }}
              >
                {INSIGHT_REVISED}
              </p>
            </div>
          </div>
        </div>

        {/* Capture bar — centered in the content column */}
        <div
          style={{
            maxWidth: 720,
            width: '100%',
            marginLeft: 'auto',
            marginRight: 'auto',
            marginTop: 'clamp(36px, 5vh, 56px)',
            opacity: insightVisible ? 1 : 0,
            transform: insightVisible ? 'translateY(0)' : 'translateY(12px)',
            transition: 'opacity 700ms ease 260ms, transform 700ms ease 260ms',
            position: 'relative',
            zIndex: 5,
          }}
        >
          {captureMultiline ? (
            <div className="home-synthesis-capture-stack">
              <div className="home-synthesis-capture-field" style={captureFieldStyle}>
                <textarea
                  rows={3}
                  value={capture}
                  onChange={(e) => {
                    setCapture(e.target.value)
                    captureRef.current = e.target.value
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault()
                      onSubmit()
                    }
                  }}
                  disabled={submitted}
                  aria-label="Capture a thought"
                  className="home-synthesis-capture-input home-synthesis-capture-input--multiline"
                  style={captureInputStyle}
                />
              </div>
              {submitButton}
            </div>
          ) : (
            <div className="home-synthesis-capture-field" style={captureFieldStyle}>
              <input
                value={capture}
                onChange={(e) => {
                  setCapture(e.target.value)
                  captureRef.current = e.target.value
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onSubmit()
                }}
                disabled={submitted}
                aria-label="Capture a thought"
                className="home-synthesis-capture-input"
                style={captureInputStyle}
              />
              {submitButton}
            </div>
          )}
        </div>
      </SectionContainer>
    </section>
  )
}
