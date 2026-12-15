'use client'

import { useEffect, useRef } from 'react'
import { getAuthNeuralFieldConfig, getOnboardingNeuralFieldConfig, getOnboardingCaptureNeuralFieldConfig } from './auth-neural-config'

type Particle = { x: number; y: number; vx: number; vy: number; r: number; z: number }

export type NeuralBackgroundVariant = 'login' | 'onboarding' | 'onboarding-capture' | 'ambient' | 'synthesis'

type Config = {
  nodeCount: number
  cols: number
  rows: number
  connectionThreshold: number
  nodeOpacity: number
  lineOpacity: number
  layerOpacity: number
  focusIntensityScale: number
  interactive: boolean
  position: 'fixed' | 'absolute'
  zIndex: number
}

const CONFIGS: Record<Exclude<NeuralBackgroundVariant, 'login' | 'onboarding' | 'onboarding-capture'>, Config> = {
  ambient: {
    nodeCount: 60,
    cols: 10,
    rows: 6,
    connectionThreshold: 120,
    nodeOpacity: 0.15,
    lineOpacity: 0.04,
    layerOpacity: 1,
    focusIntensityScale: 1,
    interactive: false,
    position: 'absolute',
    zIndex: 0,
  },
  synthesis: {
    nodeCount: 100,
    cols: 10,
    rows: 10,
    connectionThreshold: 180,
    nodeOpacity: 0.32,
    lineOpacity: 0.1,
    layerOpacity: 1,
    focusIntensityScale: 1,
    interactive: false,
    position: 'absolute',
    zIndex: 1,
  },
}

function resolveConfig(
  variant: NeuralBackgroundVariant,
  focusedRef?: React.MutableRefObject<boolean>
): Config {
  if (variant === 'login') {
    return {
      ...getAuthNeuralFieldConfig(),
      interactive: true,
      position: 'fixed',
      zIndex: 1,
    }
  }
  if (variant === 'onboarding') {
    return {
      ...getOnboardingNeuralFieldConfig(),
      interactive: true,
      position: 'fixed',
      zIndex: 1,
    }
  }
  if (variant === 'onboarding-capture') {
    return {
      ...getOnboardingCaptureNeuralFieldConfig(),
      interactive: Boolean(focusedRef),
      position: 'fixed',
      zIndex: 0,
    }
  }
  return CONFIGS[variant]
}

type Props = {
  variant?: NeuralBackgroundVariant
  focusedRef?: React.MutableRefObject<boolean>
  /** Override the variant's pointer-events / mouse-follow. */
  interactive?: boolean
}

export default function NeuralBackground({
  variant = 'ambient',
  focusedRef,
  interactive: interactiveProp,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const config = resolveConfig(variant, focusedRef)
  const interactive = interactiveProp ?? config.interactive

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const resolved = resolveConfig(variant, focusedRef)
    const {
      nodeCount,
      cols,
      rows,
      connectionThreshold,
      nodeOpacity,
      lineOpacity,
      focusIntensityScale,
      position,
    } = resolved
    const interactive = interactiveProp ?? resolved.interactive

    let raf: number
    let W = 0
    let H = 0
    const resize = () => {
      if (position === 'fixed') {
        W = canvas.width = innerWidth
        H = canvas.height = innerHeight
      } else {
        const parent = canvas.parentElement
        W = canvas.width = parent?.clientWidth ?? innerWidth
        H = canvas.height = parent?.clientHeight ?? innerHeight
      }
    }
    resize()
    window.addEventListener('resize', resize)
    const ro =
      position === 'absolute' && canvas.parentElement
        ? new ResizeObserver(resize)
        : null
    if (ro && canvas.parentElement) ro.observe(canvas.parentElement)

    const tgt = { x: 0, y: 0 }
    const lrp = { x: 0, y: 0 }
    let drag = false
    let lastDragPos = { x: 0, y: 0 }
    const cellW = () => W / cols
    const cellH = () => H / rows

    const allCells = Array.from({ length: nodeCount }, (_, i) => i)
    for (let i = nodeCount - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[allCells[i], allCells[j]] = [allCells[j], allCells[i]]
    }

    const particles: Particle[] = allCells.map((cell) => {
      const col = cell % cols
      const row = Math.floor(cell / cols)
      const rnd = Math.random()
      const r = rnd < 0.65 ? 1.4 : rnd < 0.9 ? 2.5 : 4
      const spd = 0.12 + Math.random() * 0.13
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

    let activeSet = new Set<number>()
    let prevFocused = false
    let deact = 1
    let flickerVal = 0
    let flickerPhase: 'idle' | 'rampUp' | 'pulse' | 'rampDown' = 'idle'
    let flickerT0 = 0
    let flickerV0 = 0

    const onMouse = (e: MouseEvent) => {
      if (!interactive) return
      tgt.x = Math.max(-22, Math.min(22, -((e.clientX / W) - 0.5) * 44))
      tgt.y = Math.max(-14, Math.min(14, -((e.clientY / H) - 0.5) * 28))
      if (drag) {
        const dx = e.clientX - lastDragPos.x
        const dy = e.clientY - lastDragPos.y
        lastDragPos = { x: e.clientX, y: e.clientY }
        for (const p of particles) {
          const dist = Math.hypot(p.x - e.clientX, p.y - e.clientY)
          if (dist < 120) {
            const influence = 1 - dist / 120
            p.x += dx * influence * 0.85
            p.y += dy * influence * 0.85
            p.vx += dx * influence * 0.04
            p.vy += dy * influence * 0.04
            const spd = Math.hypot(p.vx, p.vy)
            if (spd > 0.25) {
              p.vx = (p.vx / spd) * 0.25
              p.vy = (p.vy / spd) * 0.25
            }
          }
        }
      }
    }
    const onMouseDown = (e: MouseEvent) => {
      if (!interactive || e.button !== 0 || e.target !== canvas) return
      drag = true
      lastDragPos = { x: e.clientX, y: e.clientY }
      canvas.style.cursor = 'grabbing'
    }
    const onMouseUp = (e: MouseEvent) => {
      if (!interactive || e.button !== 0) return
      drag = false
      canvas.style.cursor = 'default'
    }

    if (interactive) {
      window.addEventListener('mousemove', onMouse)
      window.addEventListener('mouseup', onMouseUp)
      canvas.addEventListener('mousedown', onMouseDown)
    }

    const draw = () => {
      const now = Date.now()

      if (interactive) {
        lrp.x += (tgt.x - lrp.x) * 0.06
        lrp.y += (tgt.y - lrp.y) * 0.06
      }

      ctx.clearRect(0, 0, W, H)
      ctx.save()
      if (interactive) ctx.translate(lrp.x, lrp.y)

      if (interactive && focusedRef) {
        const isFocused = Boolean(focusedRef.current)
        if (isFocused && !prevFocused) {
          activeSet = new Set<number>()
          const n = 10 + Math.floor(Math.random() * 8)
          while (activeSet.size < n) activeSet.add(Math.floor(Math.random() * nodeCount))
          flickerPhase = 'rampUp'
          flickerT0 = now
          flickerV0 = flickerVal
        }
        if (!isFocused && prevFocused) {
          activeSet = new Set()
          flickerPhase = 'rampDown'
          flickerT0 = now
          flickerV0 = flickerVal
        }
        prevFocused = isFocused
        deact = isFocused ? 0 : Math.min(1, deact + 1 / 36)

        const elapsed = now - flickerT0
        if (flickerPhase === 'rampUp') {
          flickerVal = flickerV0 + (1 - flickerV0) * Math.min(1, elapsed / 180)
          if (elapsed >= 180) {
            flickerVal = 1
            flickerPhase = 'pulse'
            flickerT0 = now
          }
        } else if (flickerPhase === 'pulse') {
          flickerVal = 0.55 + 0.45 * Math.sin((now / 700) * Math.PI * 2)
        } else if (flickerPhase === 'rampDown') {
          flickerVal = flickerV0 * Math.max(0, 1 - elapsed / 500)
          if (elapsed >= 500) {
            flickerVal = 0
            flickerPhase = 'idle'
          }
        }
      }

      const intensity = interactive ? flickerVal * focusIntensityScale : 0
      const pulseA = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin((now / 900) * Math.PI * 2))

      for (const p of particles) {
        p.vx += (Math.random() - 0.5) * 0.008
        p.vy += (Math.random() - 0.5) * 0.008
        const spd = Math.hypot(p.vx, p.vy)
        if (spd > 0.25) {
          p.vx = (p.vx / spd) * 0.25
          p.vy = (p.vy / spd) * 0.25
        }
        if (spd < 0.12 && spd > 0) {
          p.vx = (p.vx / spd) * 0.12
          p.vy = (p.vy / spd) * 0.12
        }
        p.x += p.vx
        p.y += p.vy
        if (p.x <= -20) {
          p.x = -20
          p.vx = Math.abs(p.vx)
        }
        if (p.x >= W + 20) {
          p.x = W + 20
          p.vx = -Math.abs(p.vx)
        }
        if (p.y <= -20) {
          p.y = -20
          p.vy = Math.abs(p.vy)
        }
        if (p.y >= H + 20) {
          p.y = H + 20
          p.vy = -Math.abs(p.vy)
        }
      }

      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      for (let i = 0; i < nodeCount; i++) {
        const a = particles[i]
        for (let j = i + 1; j < nodeCount; j++) {
          const b = particles[j]
          const dist = Math.hypot(a.x - b.x, a.y - b.y)
          if (dist >= connectionThreshold) continue

          const fade = 1 - dist / connectionThreshold

          if (interactive) {
            const isActive = (activeSet.has(i) || activeSet.has(j)) && deact < 1
            if (isActive) {
              const alpha = (pulseA * (1 - deact) + 0.35 * deact) * fade * lineOpacity
              ctx.strokeStyle = `rgba(140,100,255,${Math.min(1, alpha).toFixed(3)})`
            } else {
              const lr = dist < 90 ? 155 : 120
              const lg = dist < 90 ? 135 : 100
              const lb = dist < 90 ? 255 : 230
              const baseA = (dist < 90 ? 0.65 : 0.28) * fade * lineOpacity

              if (intensity > 0 && Math.random() < 0.3) {
                ctx.strokeStyle = `rgba(190,168,255,${Math.min(1, 0.9 * intensity * fade * lineOpacity).toFixed(2)})`
              } else {
                const a2 =
                  intensity > 0
                    ? Math.max(
                        0,
                        Math.min(1, baseA * (1 + (Math.random() * 2.2 - 0.6) * intensity))
                      )
                    : baseA
                ctx.strokeStyle = `rgba(${lr},${lg},${lb},${a2.toFixed(2)})`
              }
            }
          } else {
            const near = dist < connectionThreshold * 0.45
            const lr = near ? 155 : 120
            const lg = near ? 135 : 100
            const lb = near ? 255 : 230
            const baseA = (near ? 0.55 : 0.22) * fade * lineOpacity
            ctx.strokeStyle = `rgba(${lr},${lg},${lb},${baseA.toFixed(3)})`
          }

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
          ctx.lineWidth = 0.75
          ctx.beginPath()
          ctx.moveTo(startX, startY)
          ctx.quadraticCurveTo(ctrlX, ctrlY, endX, endY)
          ctx.stroke()
        }
      }

      for (const p of particles) {
        const dr =
          interactive && p.r === 4 && intensity > 0
            ? p.r * p.z * (1 + Math.sin(now * 0.004) * 0.15 * intensity)
            : p.r * p.z

        const flash = interactive && intensity > 0 && Math.random() < 0.38
        const nR = flash ? 230 : p.r === 1.4 ? 140 : p.r === 2.5 ? 165 : 195
        const nG = flash ? 215 : p.r === 1.4 ? 120 : p.r === 2.5 ? 145 : 175
        const nB = 255
        const baseA = flash
          ? Math.min(1, intensity)
          : (p.r === 1.4 ? 0.78 * p.z : p.r === 2.5 ? 0.92 * p.z : 1.0 * p.z) * nodeOpacity
        const alpha =
          !flash && intensity > 0
            ? Math.max(0, Math.min(1, baseA + (Math.random() * 1.2 - 0.35) * intensity))
            : baseA

        if (interactive) {
          ctx.beginPath()
          ctx.arc(p.x, p.y, dr * 2.5, 0, Math.PI * 2)
          ctx.fillStyle = `rgba(${nR},${nG},${nB},${(alpha * 0.12).toFixed(3)})`
          ctx.fill()
        }
        ctx.beginPath()
        ctx.arc(p.x, p.y, dr, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(${nR},${nG},${nB},${alpha.toFixed(2)})`
        ctx.fill()
      }

      ctx.restore()
      raf = requestAnimationFrame(draw)
    }

    raf = requestAnimationFrame(draw)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      ro?.disconnect()
      if (interactive) {
        window.removeEventListener('mousemove', onMouse)
        window.removeEventListener('mouseup', onMouseUp)
        canvas.removeEventListener('mousedown', onMouseDown)
      }
    }
  }, [variant, focusedRef, interactiveProp])

  const { position, zIndex, layerOpacity } = config

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      style={{
        position,
        inset: 0,
        width: '100%',
        height: '100%',
        zIndex,
        opacity: layerOpacity,
        background: 'transparent',
        pointerEvents: interactive ? 'auto' : 'none',
      }}
    />
  )
}
