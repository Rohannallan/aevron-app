'use client'

import { useEffect, useRef } from 'react'

type Props = {
  ideaCount?: number
}

type Orb = {
  x: number
  y: number
  vx: number
  vy: number
}

type Particle = {
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  opacity: number
}

const ORB_CONFIGS = [
  { color: '#7c3aed', baseOpacity: 0.16, radiusFactor: 0.55, phaseOffset: 0 },
  { color: '#6366f1', baseOpacity: 0.10, radiusFactor: 0.44, phaseOffset: 2.1 },
  { color: '#ec4899', baseOpacity: 0.06, radiusFactor: 0.37, phaseOffset: 4.3 },
]

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  if (!m) return `rgba(255,255,255,${alpha})`
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${alpha.toFixed(3)})`
}

export default function DashboardCanvasAmbient({ ideaCount = 0 }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const orbsRef = useRef<Orb[]>([])
  const particlesRef = useRef<Particle[]>([])
  const animRef = useRef<number>(0)
  const ideaCountRef = useRef(ideaCount)

  useEffect(() => {
    ideaCountRef.current = ideaCount
  }, [ideaCount])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const resize = () => {
      canvas.width = canvas.offsetWidth || window.innerWidth
      canvas.height = canvas.offsetHeight || window.innerHeight
    }
    resize()
    window.addEventListener('resize', resize)

    // Initialise orbs once
    if (orbsRef.current.length === 0) {
      orbsRef.current = ORB_CONFIGS.map((_, i) => ({
        x: (canvas.width || window.innerWidth) * (0.2 + i * 0.3),
        y: (canvas.height || window.innerHeight) * (0.25 + (i % 2) * 0.35),
        vx: (Math.random() - 0.5) * 0.25,
        vy: (Math.random() - 0.5) * 0.25,
      }))
    }

    // Initialise particles once
    if (particlesRef.current.length === 0) {
      const W = canvas.width || window.innerWidth
      const H = canvas.height || window.innerHeight
      particlesRef.current = Array.from({ length: 22 }, () => ({
        x: Math.random() * W,
        y: Math.random() * H,
        vx: (Math.random() - 0.5) * 0.12,
        vy: (Math.random() - 0.5) * 0.12,
        radius: 0.8 + Math.random() * 1.4,
        opacity: 0.07 + Math.random() * 0.16,
      }))
    }

    const tick = () => {
      const W = canvas.width
      const H = canvas.height
      ctx.clearRect(0, 0, W, H)

      const now = Date.now()
      const light = Math.min(1, (ideaCountRef.current ?? 0) / 20)
      const breathe = 0.88 + 0.12 * Math.sin(now / 4800)
      const intensity = (0.55 + light * 0.45) * breathe

      // Draw orbs
      orbsRef.current = orbsRef.current.map((orb, i) => {
        let { x, y, vx, vy } = orb
        const cfg = ORB_CONFIGS[i]

        // Slow random drift
        vx += (Math.random() - 0.5) * 0.004
        vy += (Math.random() - 0.5) * 0.004
        vx *= 0.996
        vy *= 0.996
        vx = Math.max(-0.4, Math.min(0.4, vx))
        vy = Math.max(-0.4, Math.min(0.4, vy))
        x += vx
        y += vy

        // Soft wrap
        const margin = Math.max(W, H) * cfg.radiusFactor * 0.5
        if (x < -margin) x = W + margin
        if (x > W + margin) x = -margin
        if (y < -margin) y = H + margin
        if (y > H + margin) y = -margin

        const orbBreathe = 0.84 + 0.16 * Math.sin(now / 5200 + cfg.phaseOffset)
        const alpha = cfg.baseOpacity * orbBreathe * intensity
        const radius = Math.max(W, H) * cfg.radiusFactor

        const grad = ctx.createRadialGradient(x, y, 0, x, y, radius)
        grad.addColorStop(0, hexToRgba(cfg.color, alpha))
        grad.addColorStop(0.4, hexToRgba(cfg.color, alpha * 0.4))
        grad.addColorStop(1, 'rgba(0,0,0,0)')

        ctx.globalAlpha = 1
        ctx.fillStyle = grad
        ctx.fillRect(0, 0, W, H)

        return { ...orb, x, y, vx, vy }
      })

      // Draw particles
      ctx.fillStyle = 'rgba(180,160,255,1)'
      particlesRef.current = particlesRef.current.map(p => {
        let { x, y, vx, vy } = p

        vx += (Math.random() - 0.5) * 0.008
        vy += (Math.random() - 0.5) * 0.008
        vx *= 0.992
        vy *= 0.992
        x += vx
        y += vy

        if (x < 0) x = W
        if (x > W) x = 0
        if (y < 0) y = H
        if (y > H) y = 0

        ctx.globalAlpha = p.opacity * intensity * (0.4 + light * 0.6)
        ctx.beginPath()
        ctx.arc(x, y, p.radius, 0, Math.PI * 2)
        ctx.fill()

        return { ...p, x, y, vx, vy }
      })

      ctx.globalAlpha = 1
      animRef.current = requestAnimationFrame(tick)
    }

    animRef.current = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(animRef.current)
      window.removeEventListener('resize', resize)
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: -1,
      }}
    />
  )
}
