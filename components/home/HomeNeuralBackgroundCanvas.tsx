'use client'

import { useEffect, useRef } from 'react'
import { getHomeNeuralFieldConfig, getHomeNeuralVisualConfig } from './home-neural-field-config'
import { useReducedMotion } from './useReducedMotion'

type Particle = { x: number; y: number; vx: number; vy: number; r: number; z: number }

/**
 * 2D ambient cognitive-infrastructure backdrop — the original canvas renderer.
 *
 * Kept as the guaranteed fallback for the 3D version: it renders whenever
 * WebGL is unavailable or the user prefers reduced motion. This is the exact
 * look the marketing page shipped with — do not let it drift from the 3D
 * field's palette/density so the two stay visually interchangeable at rest.
 *
 * Desktop: 190 nodes, 240px connection threshold. Mobile (<768px): 68 nodes,
 * 165px threshold, softer layer opacity and alphas. Distance-based fade, quadratic bezier
 * connections, and a gentle mouse parallax. Rendered at low opacity behind the
 * page so it never competes with the foreground. Honours prefers-reduced-motion
 * by painting a single static frame with no animation or parallax.
 */
export default function HomeNeuralBackgroundCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const reducedMotion = useReducedMotion()

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const { nodeCount, cols, rows, connectionThreshold } = getHomeNeuralFieldConfig()
    const visual = getHomeNeuralVisualConfig()

    let raf = 0
    let W = 0
    let H = 0

    const resize = () => {
      W = canvas.width = window.innerWidth
      H = canvas.height = window.innerHeight
    }
    resize()
    window.addEventListener('resize', resize)

    const cellW = () => W / cols
    const cellH = () => H / rows

    const cells = Array.from({ length: nodeCount }, (_, i) => i)
    for (let i = nodeCount - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[cells[i], cells[j]] = [cells[j], cells[i]]
    }

    const particles: Particle[] = cells.map((cell) => {
      const col = cell % cols
      const row = Math.floor(cell / cols)
      const rnd = Math.random()
      const r = rnd < 0.65 ? 1.4 : rnd < 0.9 ? 2.5 : 4
      const spd = 0.1 + Math.random() * 0.1
      const ang = Math.random() * Math.PI * 2
      return {
        x: col * cellW() + Math.random() * cellW(),
        y: row * cellH() + Math.random() * cellH(),
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        r,
        z: 0.4 + Math.random() * 0.6,
      }
    })

    // Mouse parallax (skipped under reduced motion).
    const target = { x: 0, y: 0 }
    const lerp = { x: 0, y: 0 }
    const onMouse = (e: MouseEvent) => {
      target.x = Math.max(-18, Math.min(18, -((e.clientX / W) - 0.5) * 36))
      target.y = Math.max(-11, Math.min(11, -((e.clientY / H) - 0.5) * 22))
    }
    if (!reducedMotion) window.addEventListener('mousemove', onMouse)

    const renderFrame = (animate: boolean) => {
      if (animate) {
        lerp.x += (target.x - lerp.x) * 0.05
        lerp.y += (target.y - lerp.y) * 0.05
      }

      ctx.clearRect(0, 0, W, H)
      ctx.save()
      ctx.translate(lerp.x, lerp.y)

      if (animate) {
        for (const p of particles) {
          p.vx += (Math.random() - 0.5) * 0.006
          p.vy += (Math.random() - 0.5) * 0.006
          const spd = Math.hypot(p.vx, p.vy)
          if (spd > 0.2) {
            p.vx = (p.vx / spd) * 0.2
            p.vy = (p.vy / spd) * 0.2
          }
          p.x += p.vx
          p.y += p.vy
          if (p.x <= -20) { p.x = -20; p.vx = Math.abs(p.vx) }
          if (p.x >= W + 20) { p.x = W + 20; p.vx = -Math.abs(p.vx) }
          if (p.y <= -20) { p.y = -20; p.vy = Math.abs(p.vy) }
          if (p.y >= H + 20) { p.y = H + 20; p.vy = -Math.abs(p.vy) }
        }
      }

      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.lineWidth = 0.7
      for (let i = 0; i < nodeCount; i++) {
        const a = particles[i]
        for (let j = i + 1; j < nodeCount; j++) {
          const b = particles[j]
          const dist = Math.hypot(a.x - b.x, a.y - b.y)
          if (dist >= connectionThreshold) continue

          const fade = 1 - dist / connectionThreshold
          const near = dist < connectionThreshold * 0.45
          const lr = near ? 150 : 120
          const lg = near ? 130 : 100
          const lb = near ? 250 : 225
          const alpha = (near ? visual.edgeAlphaNear : visual.edgeAlphaFar) * fade
          ctx.strokeStyle = `rgba(${lr},${lg},${lb},${alpha.toFixed(3)})`

          const angle = Math.atan2(b.y - a.y, b.x - a.x)
          const startX = a.x + Math.cos(angle) * (a.r * a.z + 1)
          const startY = a.y + Math.sin(angle) * (a.r * a.z + 1)
          const endX = b.x - Math.cos(angle) * (b.r * b.z + 1)
          const endY = b.y - Math.sin(angle) * (b.r * b.z + 1)
          const curvature = (i + j) % 2 === 0 ? 0.22 : -0.22
          const midX = (startX + endX) / 2
          const midY = (startY + endY) / 2
          const cdx = endX - startX
          const cdy = endY - startY
          const ctrlX = midX + -cdy * curvature
          const ctrlY = midY + cdx * curvature
          ctx.beginPath()
          ctx.moveTo(startX, startY)
          ctx.quadraticCurveTo(ctrlX, ctrlY, endX, endY)
          ctx.stroke()
        }
      }

      for (const p of particles) {
        const dr = p.r * p.z
        const nR = p.r === 1.4 ? 140 : p.r === 2.5 ? 165 : 195
        const nG = p.r === 1.4 ? 120 : p.r === 2.5 ? 145 : 175
        const alpha =
          (p.r === 1.4
            ? visual.nodeAlphaSmall
            : p.r === 2.5
              ? visual.nodeAlphaMedium
              : visual.nodeAlphaLarge) * p.z
        ctx.beginPath()
        ctx.arc(p.x, p.y, dr, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(${nR},${nG},255,${alpha.toFixed(2)})`
        ctx.fill()
      }

      ctx.restore()
    }

    if (reducedMotion) {
      renderFrame(false)
    } else {
      const loop = () => {
        renderFrame(true)
        raf = requestAnimationFrame(loop)
      }
      raf = requestAnimationFrame(loop)
    }

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      window.removeEventListener('mousemove', onMouse)
    }
  }, [reducedMotion])

  const layerOpacity = typeof window === 'undefined'
    ? 0.75
    : getHomeNeuralVisualConfig().layerOpacity2d

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className="home-neural-canvas"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100%',
        height: '100%',
        zIndex: 0,
        opacity: layerOpacity,
        pointerEvents: 'none',
        background: 'transparent',
      }}
    />
  )
}
