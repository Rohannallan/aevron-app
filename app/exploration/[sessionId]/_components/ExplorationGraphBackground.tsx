'use client'

import { useEffect, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useAppStore } from '@/lib/stores/app-store'

import type { SemanticTopicChain } from '@/lib/exploration/semantic-chains'

type Props = {
  pulsingNodeIds: string[]
  semanticLinkIds?: string[]
  topicChains?: SemanticTopicChain[]
  growthEdges?: Array<{ source: string; target: string; expiresAt: number }>
  thoughtLight?: number
  glowOriginY?: number
  wakeActive?: boolean
  /** Slow ambient drift. Pauses while typing or if the user prefers reduced motion. */
  animate?: boolean
}

/** Purple-primary palette with blue/pink variation for graph themes */
const MIND_GRAPH_PALETTE = [
  '#8b5cf6',
  '#a78bfa',
  '#6366f1',
  '#818cf8',
  '#ec4899',
  '#c084fc',
  '#7c3aed',
]

const themeColorMap = new Map<string, string>()
let colorIndex = 0

function getThemeColor(theme: string): string {
  if (!themeColorMap.has(theme)) {
    themeColorMap.set(theme, MIND_GRAPH_PALETTE[colorIndex % MIND_GRAPH_PALETTE.length])
    colorIndex += 1
  }
  return themeColorMap.get(theme)!
}

function rgba(hex: string, alpha: number): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  if (!m) return `rgba(255,255,255,${alpha})`
  return `rgba(${parseInt(m[1],16)},${parseInt(m[2],16)},${parseInt(m[3],16)},${alpha.toFixed(3)})`
}

type BgNode = {
  id: string
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  color: string
  pulseOpacity: number
}

type BgEdge = {
  source: string
  target: string
  strength_score: number
  contradiction: boolean
}

export default function ExplorationGraphBackground({
  pulsingNodeIds,
  semanticLinkIds = [],
  topicChains = [],
  growthEdges = [],
  thoughtLight = 0,
  glowOriginY = 0,
  wakeActive = false,
  animate = true,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const nodesRef = useRef<BgNode[]>([])
  const edgesRef = useRef<BgEdge[]>([])
  const animRef = useRef<number>(0)
  const initializedRef = useRef(false)
  const redrawRef = useRef<() => void>(() => {})

  const initGraph = () => {
    const state = useAppStore.getState()
    if (state.loadState !== 'ready' || !state.activeIdeas.length) return false

    const canvas = canvasRef.current
    if (!canvas) return false
    const W = canvas.offsetWidth || window.innerWidth
    const H = canvas.offsetHeight || window.innerHeight

    // Count connections per idea
    const connectionCounts = new Map<string, number>()
    for (const edge of state.edges) {
      connectionCounts.set(edge.source_idea_id, (connectionCounts.get(edge.source_idea_id) ?? 0) + 1)
      connectionCounts.set(edge.target_idea_id, (connectionCounts.get(edge.target_idea_id) ?? 0) + 1)
    }

    nodesRef.current = state.activeIdeas.slice(0, 100).map(idea => {
      const count = connectionCounts.get(idea.id) ?? 0
      const primaryTheme = idea.themes?.[0]?.trim() || 'untagged'
      // Same radius formula as KnowledgeGraph but 50% smaller
      const radius = Math.max(1.5, Math.min(10, (6 + count * 3.5) * 0.3))
      return {
        id: idea.id,
        x: Math.random() * W,
        y: Math.random() * H,
        vx: (Math.random() - 0.5) * 0.05,
        vy: (Math.random() - 0.5) * 0.05,
        radius,
        color: getThemeColor(primaryTheme),
        pulseOpacity: 0,
      }
    })

    edgesRef.current = state.edges
      .filter(e => !e.archived_at)
      .slice(0, 150)
      .map(e => ({
        source: e.source_idea_id,
        target: e.target_idea_id,
        strength_score: e.strength_score ?? 0,
        contradiction: e.contradiction ?? false,
      }))

    initializedRef.current = true
    redrawRef.current()
    return true
  }

  // Init graph data from store
  useEffect(() => {
    if (initGraph()) return

    const unsub = useAppStore.subscribe(state => {
      if (state.loadState === 'ready' && state.activeIdeas.length > 0) {
        initGraph()
        unsub()
      }
    })

    return () => unsub()
  }, [])

  useEffect(() => {
    if (window.matchMedia('(max-width: 767px)').matches) return
    // If store never becomes ready (e.g. direct navigation / refresh on session page),
    // fetch ideas and edges directly from Supabase after 2 seconds
    const timeout = setTimeout(async () => {
      // Give store one more chance
      if (initializedRef.current) return
      // Try store one more time before fetching
      const storeState = useAppStore.getState()
      if (storeState.loadState === 'ready' && storeState.activeIdeas.length > 0) {
        initGraph()
        if (initializedRef.current) return
      }
      try {
        const supabase = createClient()
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) return

        const [{ data: ideas }, { data: edges }] = await Promise.all([
          supabase
            .from('ideas')
            .select('id, themes')
            .eq('user_id', user.id)
            .not('embedding', 'is', null)
            .limit(100),
          supabase
            .from('knowledge_graph_edges')
            .select('source_idea_id, target_idea_id, strength_score, contradiction, archived_at')
            .eq('user_id', user.id)
            .is('archived_at', null)
            .limit(150),
        ])

        if (!ideas?.length) return

        const canvas = canvasRef.current
        if (!canvas) return
        const W = canvas.offsetWidth || window.innerWidth
        const H = canvas.offsetHeight || window.innerHeight

        const connectionCounts = new Map<string, number>()
        for (const edge of (edges ?? [])) {
          connectionCounts.set(edge.source_idea_id, (connectionCounts.get(edge.source_idea_id) ?? 0) + 1)
          connectionCounts.set(edge.target_idea_id, (connectionCounts.get(edge.target_idea_id) ?? 0) + 1)
        }

        nodesRef.current = ideas.map((idea: { id: string; themes?: string[] }) => {
          const count = connectionCounts.get(idea.id) ?? 0
          const primaryTheme = idea.themes?.[0]?.trim() || 'untagged'
          const radius = Math.max(1.5, Math.min(10, (6 + count * 3.5) * 0.3))
          return {
            id: idea.id,
            x: Math.random() * W,
            y: Math.random() * H,
            vx: (Math.random() - 0.5) * 0.05,
            vy: (Math.random() - 0.5) * 0.05,
            radius,
            color: getThemeColor(primaryTheme),
            pulseOpacity: 0,
          }
        })

        edgesRef.current = (edges ?? []).map((e: {
          source_idea_id: string
          target_idea_id: string
          strength_score: number | null
          contradiction: boolean | null
        }) => ({
          source: e.source_idea_id,
          target: e.target_idea_id,
          strength_score: e.strength_score ?? 0,
          contradiction: e.contradiction ?? false,
        }))

        initializedRef.current = true
        redrawRef.current()
        // Force canvas resize to ensure dimensions are correct
        canvas.width = canvas.offsetWidth || window.innerWidth
        canvas.height = canvas.offsetHeight || window.innerHeight
      } catch (err) {
        console.error('[ExplorationGraphBackground] fallback fetch failed:', err)
      }
    }, 800)

    return () => clearTimeout(timeout)
  }, [])

  // Trigger pulse on referenced ideas
  useEffect(() => {
    if (!pulsingNodeIds.length) return
    const pulsingSet = new Set(pulsingNodeIds)
    nodesRef.current = nodesRef.current.map(n =>
      pulsingSet.has(n.id) ? { ...n, pulseOpacity: 1 } : n
    )
  }, [pulsingNodeIds])

  const thoughtLightRef = useRef(thoughtLight)
  const glowOriginYRef = useRef(glowOriginY)
  useEffect(() => {
    thoughtLightRef.current = thoughtLight
  }, [thoughtLight])
  useEffect(() => {
    glowOriginYRef.current = glowOriginY
  }, [glowOriginY])

  const wakeActiveRef = useRef(wakeActive)
  useEffect(() => {
    wakeActiveRef.current = wakeActive
  }, [wakeActive])

  const semanticLinkRef = useRef<string[]>([])
  const semanticFlashUntilRef = useRef(0)
  const topicChainsRef = useRef<SemanticTopicChain[]>([])
  const growthEdgesRef = useRef<Array<{ source: string; target: string; expiresAt: number }>>([])
  useEffect(() => {
    topicChainsRef.current = topicChains
    redrawRef.current()
  }, [topicChains])
  useEffect(() => {
    growthEdgesRef.current = growthEdges
    redrawRef.current()
  }, [growthEdges])
  useEffect(() => {
    if (!semanticLinkIds.length) return
    semanticLinkRef.current = semanticLinkIds
    semanticFlashUntilRef.current = Date.now() + 2400
    const pulsingSet = new Set(semanticLinkIds)
    nodesRef.current = nodesRef.current.map((node) =>
      pulsingSet.has(node.id) ? { ...node, pulseOpacity: 1 } : node
    )
  }, [semanticLinkIds])

  // Animation loop
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const motionAllowed = () => animate && !reducedMotion.matches && !document.hidden &&
      !(document.activeElement instanceof HTMLTextAreaElement) &&
      !(document.activeElement instanceof HTMLInputElement) &&
      !(document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable)

    const resize = () => {
      canvas.width = canvas.offsetWidth || window.innerWidth
      canvas.height = canvas.offsetHeight || window.innerHeight
      redrawRef.current()
    }
    resize()
    window.addEventListener('resize', resize)

    const tick = () => {
      const W = canvas.width
      const H = canvas.height
      ctx.clearRect(0, 0, W, H)

      if (!initializedRef.current) {
        return
      }

      const nodeMap = new Map(nodesRef.current.map(n => [n.id, n]))
      const waking = wakeActiveRef.current
      const wakeZoom = waking ? 0.76 : 1

      // Ambient physics — subtle drift while waking (not a spotlight)
      const wakeBoost = waking ? 1.06 : 1
      nodesRef.current = nodesRef.current.map(n => {
        if (!motionAllowed()) return n
        let { x, y, vx, vy, pulseOpacity } = n

        vx += (Math.random() - 0.5) * 0.002 * wakeBoost
        vy += (Math.random() - 0.5) * 0.002 * wakeBoost
        vx *= waking ? 0.992 : 0.991
        vy *= waking ? 0.992 : 0.991
        vx = Math.max(-0.12, Math.min(0.12, vx * wakeBoost))
        vy = Math.max(-0.12, Math.min(0.12, vy * wakeBoost))
        x += vx
        y += vy

        // Soft boundary
        if (x < 30) { x = 30; vx = Math.abs(vx) }
        if (x > W - 30) { x = W - 30; vx = -Math.abs(vx) }
        if (y < 30) { y = 30; vy = Math.abs(vy) }
        if (y > H - 30) { y = H - 30; vy = -Math.abs(vy) }

        // Pulse decay
        if (pulseOpacity > 0) {
          pulseOpacity = Math.max(0, pulseOpacity - 0.008)
        }

        return { ...n, x, y, vx, vy, pulseOpacity }
      })

      const breathe = 0.94 + 0.06 * Math.sin(Date.now() / 5200)
      const light = thoughtLightRef.current
      const originY = glowOriginYRef.current
      const wakePulse = waking ? 0.01 * Math.sin(Date.now() / 1800) : 0
      const baseAlpha = (0.055 + light * 0.03 + wakePulse) * breathe * (waking ? 0.72 : 1)
      const originBias = waking ? 0.35 : originY

      ctx.save()
      ctx.translate(W / 2, H / 2)
      ctx.scale(wakeZoom, wakeZoom)
      ctx.translate(-W / 2, -H / 2)

      if (light > 0.2) {
        const glowY = H * (0.9 - originBias * 0.58)
        const glowRadius = Math.max(W, H) * (0.32 + light * 0.1)
        const ambient = ctx.createRadialGradient(W / 2, glowY, 0, W / 2, glowY, glowRadius)
        ambient.addColorStop(0, rgba('#8b5cf6', light * (0.03 + originBias * 0.04)))
        ambient.addColorStop(0.5, rgba('#6366f1', light * 0.012))
        ambient.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.globalAlpha = 0.25 + light * 0.15
        ctx.fillStyle = ambient
        ctx.fillRect(0, 0, W, H)
      }

      // Set global canvas opacity — living knowledge field
      ctx.globalAlpha = baseAlpha

      // Draw edges
      edgesRef.current.forEach(edge => {
        const a = nodesRef.current.find(n => n.id === edge.source)
        const b = nodesRef.current.find(n => n.id === edge.target)
        if (!a || !b) return

        const dist = Math.hypot(b.x - a.x, b.y - a.y)
        if (dist > 300) return

        // Quadratic bezier — same as real graph
        const midX = (a.x + b.x) / 2
        const midY = (a.y + b.y) / 2
        const perpX = -(b.y - a.y)
        const perpY = b.x - a.x
        const perpLen = Math.sqrt(perpX * perpX + perpY * perpY) || 1
        const curvature = 0.1
        const cpX = midX + (perpX / perpLen) * dist * curvature
        const cpY = midY + (perpY / perpLen) * dist * curvature

        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.quadraticCurveTo(cpX, cpY, b.x, b.y)

        if (edge.contradiction) {
          ctx.strokeStyle = 'rgba(239,68,68,0.6)'
        } else {
          const sourceNode = nodeMap.get(edge.source)
          const strength = edge.strength_score
          const opacity = strength >= 0.5 ? 0.7 : strength >= 0.3 ? 0.45 : 0.25
          ctx.strokeStyle = sourceNode
            ? rgba(sourceNode.color, opacity)
            : `rgba(255,255,255,${opacity})`
        }
        ctx.lineWidth = edge.strength_score >= 0.5 ? 1.2 : 0.6
        ctx.setLineDash(edge.strength_score >= 0.5 ? [] : [3, 3])
        ctx.stroke()
        ctx.setLineDash([])
      })

      if (Date.now() < semanticFlashUntilRef.current && semanticLinkRef.current.length > 0) {
        const flashAlpha = Math.max(0, (semanticFlashUntilRef.current - Date.now()) / 2400)
        const linked = semanticLinkRef.current
          .map((id) => nodesRef.current.find((node) => node.id === id))
          .filter(Boolean) as BgNode[]

        for (let i = 0; i < linked.length; i++) {
          const node = linked[i]
          const next = linked[i + 1]
          ctx.beginPath()
          ctx.moveTo(node.x, node.y)
          if (next) {
            ctx.lineTo(next.x, next.y)
          } else {
            ctx.lineTo(W * 0.5, H * 0.42)
          }
          ctx.strokeStyle = rgba(node.color, 0.55 * flashAlpha)
          ctx.lineWidth = 1.4
          ctx.setLineDash([])
          ctx.stroke()
        }
      }

      const now = Date.now()
      const activeGrowth = growthEdgesRef.current.filter((edge) => edge.expiresAt > now)
      for (const edge of activeGrowth) {
        const a = nodeMap.get(edge.source)
        const b = nodeMap.get(edge.target)
        if (!a || !b) continue
        const fade = Math.max(0, (edge.expiresAt - now) / 5000)
        ctx.beginPath()
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
        ctx.strokeStyle = rgba('#a78bfa', 0.75 * fade)
        ctx.lineWidth = 2.2
        ctx.setLineDash([])
        ctx.stroke()

        const midX = (a.x + b.x) / 2
        const midY = (a.y + b.y) / 2
        ctx.beginPath()
        ctx.arc(midX, midY, 3.5 * fade, 0, Math.PI * 2)
        ctx.fillStyle = rgba('#c4b5fd', 0.9 * fade)
        ctx.fill()
      }

      const activeChains = topicChainsRef.current.filter((chain) => chain.expiresAt > now)
      for (const chain of activeChains) {
        const chainFade = Math.max(0, (chain.expiresAt - now) / 4200)
        const progress = Math.min(1, (now - chain.startedAt) / 1600)
        const visibleSteps = Math.max(2, Math.ceil(chain.steps.length * progress))

        const points: Array<{ x: number; y: number; label: string }> = []
        for (let i = 0; i < visibleSteps; i++) {
          const step = chain.steps[i]
          const node = step.nodeId ? nodeMap.get(step.nodeId) : null
          const x = node?.x ?? W * (0.28 + i * 0.12)
          const y = node?.y ?? H * (0.34 + (i % 2) * 0.08)
          points.push({ x, y, label: step.label })
        }

        for (let i = 0; i < points.length - 1; i++) {
          const a = points[i]
          const b = points[i + 1]
          ctx.beginPath()
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
          ctx.strokeStyle = rgba('#8b5cf6', 0.5 * chainFade)
          ctx.lineWidth = 1.6
          ctx.stroke()
        }

        ctx.font = '500 11px Inter, sans-serif'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        for (const point of points) {
          ctx.fillStyle = rgba('#f5f3ff', 0.82 * chainFade)
          ctx.fillText(point.label, point.x, point.y - 14)
        }
      }

      // Draw nodes
      nodesRef.current.forEach(n => {
        const isPulsing = n.pulseOpacity > 0

        if (isPulsing) {
          ctx.globalAlpha = Math.min(0.9, n.pulseOpacity * 0.9)

          // Warm clinical glow ring
          ctx.beginPath()
          ctx.arc(n.x, n.y, n.radius * 4.5, 0, Math.PI * 2)
          ctx.fillStyle = 'rgba(139, 92, 246, 0.08)'
          ctx.fill()

          ctx.beginPath()
          ctx.arc(n.x, n.y, n.radius * 3.5, 0, Math.PI * 2)
          ctx.fillStyle = rgba(n.color, n.pulseOpacity * 0.15)
          ctx.fill()

          // Node fill
          ctx.beginPath()
          ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2)
          ctx.fillStyle = rgba(n.color, 0.9)
          ctx.fill()

          // Reset global alpha
          ctx.globalAlpha = baseAlpha
        } else {
          ctx.beginPath()
          ctx.arc(n.x, n.y, n.radius * 3.2, 0, Math.PI * 2)
          ctx.fillStyle = rgba(n.color, 0.016)
          ctx.fill()

          ctx.beginPath()
          ctx.arc(n.x, n.y, n.radius * 1.8, 0, Math.PI * 2)
          ctx.fillStyle = rgba(n.color, 0.045)
          ctx.fill()

          ctx.beginPath()
          ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2)
          ctx.fillStyle = rgba(n.color, 0.42)
          ctx.fill()
        }
      })

      ctx.globalAlpha = 1
      ctx.restore()

      if (motionAllowed()) animRef.current = requestAnimationFrame(tick)
    }

    const redraw = () => {
      cancelAnimationFrame(animRef.current)
      if (!document.hidden) animRef.current = requestAnimationFrame(tick)
    }
    redrawRef.current = redraw
    redraw()
    document.addEventListener('visibilitychange', redraw)
    document.addEventListener('focusin', redraw)
    document.addEventListener('focusout', redraw)
    reducedMotion.addEventListener('change', redraw)

    return () => {
      cancelAnimationFrame(animRef.current)
      window.removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', redraw)
      document.removeEventListener('focusin', redraw)
      document.removeEventListener('focusout', redraw)
      reducedMotion.removeEventListener('change', redraw)
      redrawRef.current = () => {}
    }
  }, [animate])

  return (
    <canvas
      ref={canvasRef}
      className="mind-graph-canvas"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 0,
        ...(wakeActive ? { opacity: 0.34 } : {}),
        transition: 'opacity 0.6s ease',
      }}
    />
  )
}
