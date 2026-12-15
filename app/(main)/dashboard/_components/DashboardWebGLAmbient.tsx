'use client'

import React, { useEffect, useRef } from 'react'

type Props = {
  ideaCount?: number
}

type Orb = { x: number; y: number; vx: number; vy: number }

// ─── GLSL shaders ─────────────────────────────────────────────────────────────

const VERT = `
attribute vec2 a_position;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`

const FRAG = `
precision mediump float;
uniform float u_time;
uniform float u_light;
uniform vec2  u_resolution;
uniform vec2  u_orb0;
uniform float u_a0;
uniform vec2  u_orb1;
uniform float u_a1;
uniform vec2  u_orb2;
uniform float u_a2;

float bloom(vec2 uv, vec2 center, float radius) {
  float aspect = u_resolution.x / u_resolution.y;
  vec2 d = uv - center;
  d.x = d.x * aspect;
  float t = length(d) / radius;
  return exp(-t * t * 3.0);
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution;
  uv.y = 1.0 - uv.y;

  float breathe   = 0.88 + 0.12 * sin(u_time / 4.8);
  float intensity = (0.55 + u_light * 0.45) * breathe;

  float b0 = bloom(uv, u_orb0, 0.55) * u_a0;
  float b1 = bloom(uv, u_orb1, 0.44) * u_a1;
  float b2 = bloom(uv, u_orb2, 0.37) * u_a2;

  float alpha0 = b0 * 0.16;
  float alpha1 = b1 * 0.10;
  float alpha2 = b2 * 0.06;

  vec3 c = (vec3(0.486, 0.227, 0.929) * alpha0 +
            vec3(0.388, 0.400, 0.945) * alpha1 +
            vec3(0.925, 0.318, 0.600) * alpha2) * intensity;

  float a = clamp((alpha0 + alpha1 + alpha2) * intensity, 0.0, 1.0);

  if (a < 0.001) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 0.0);
  } else {
    gl_FragColor = vec4(c / a, a);
  }
}
`

// ─── Probe: compile shaders on a throw-away canvas, never touch the main canvas ──

function probeWebGL(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const tc = document.createElement('canvas')
    const gl = (tc.getContext('webgl') ??
      tc.getContext('experimental-webgl')) as WebGLRenderingContext | null
    if (!gl) return false

    const compileCheck = (type: number, src: string): boolean => {
      const s = gl.createShader(type)
      if (!s) return false
      gl.shaderSource(s, src)
      gl.compileShader(s)
      const ok = gl.getShaderParameter(s, gl.COMPILE_STATUS) as boolean
      if (!ok) console.error('[WebGL ambient] shader error:', gl.getShaderInfoLog(s))
      gl.deleteShader(s)
      return ok
    }

    return compileCheck(gl.VERTEX_SHADER, VERT) && compileCheck(gl.FRAGMENT_SHADER, FRAG)
  } catch {
    return false
  }
}

// ─── Shared data ──────────────────────────────────────────────────────────────

const ORB_INIT = [
  { x: 0.25, y: 0.30, vx:  0.00018, vy:  0.00012 },
  { x: 0.55, y: 0.60, vx: -0.00014, vy:  0.00020 },
  { x: 0.75, y: 0.40, vx:  0.00010, vy: -0.00015 },
]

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

function stepOrb(orb: Orb): Orb {
  let { x, y, vx, vy } = orb
  vx += (Math.random() - 0.5) * 0.000044
  vy += (Math.random() - 0.5) * 0.000044
  vx *= 0.998
  vy *= 0.998
  vx = Math.max(-0.0005, Math.min(0.0005, vx))
  vy = Math.max(-0.0005, Math.min(0.0005, vy))
  x += vx
  y += vy
  const m = 0.35
  if (x < -m) x = 1 + m
  if (x > 1 + m) x = -m
  if (y < -m) y = 1 + m
  if (y > 1 + m) y = -m
  return { x, y, vx, vy }
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function DashboardWebGLAmbient({ ideaCount = 0 }: Props) {
  const canvasRef    = useRef<HTMLCanvasElement>(null)
  const animRef      = useRef<number>(0)
  const ideaCountRef = useRef(ideaCount)
  const orbsRef      = useRef<Orb[]>([])
  const webglOkRef   = useRef<boolean | null>(null)

  useEffect(() => { ideaCountRef.current = ideaCount }, [ideaCount])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return

    // Probe once — use a SEPARATE canvas so the main canvas stays clean
    if (webglOkRef.current === null) {
      webglOkRef.current = probeWebGL()
      if (!webglOkRef.current) {
        console.warn('[WebGL ambient] WebGL unavailable or shaders failed, using Canvas 2D')
      }
    }

    if (orbsRef.current.length === 0) {
      orbsRef.current = ORB_INIT.map(o => ({ ...o }))
    }

    // ── WebGL path ──────────────────────────────────────────────────────────
    if (webglOkRef.current) {
      const gl = (canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false }) ??
        canvas.getContext('experimental-webgl', { alpha: true, premultipliedAlpha: false })) as WebGLRenderingContext | null
      if (!gl) {
        webglOkRef.current = false
        return startCanvas2D(canvas, ideaCountRef, orbsRef, animRef)
      }

      const makeShader = (type: number, src: string) => {
        const s = gl.createShader(type)!
        gl.shaderSource(s, src)
        gl.compileShader(s)
        return s
      }
      const prog = gl.createProgram()!
      gl.attachShader(prog, makeShader(gl.VERTEX_SHADER, VERT))
      gl.attachShader(prog, makeShader(gl.FRAGMENT_SHADER, FRAG))
      gl.linkProgram(prog)
      gl.useProgram(prog)

      const buf = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, buf)
      gl.bufferData(gl.ARRAY_BUFFER,
        new Float32Array([-1,-1, 1,-1, -1,1, -1,1, 1,-1, 1,1]),
        gl.STATIC_DRAW)
      const pos = gl.getAttribLocation(prog, 'a_position')
      gl.enableVertexAttribArray(pos)
      gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0)

      const uTime  = gl.getUniformLocation(prog, 'u_time')
      const uLight = gl.getUniformLocation(prog, 'u_light')
      const uRes   = gl.getUniformLocation(prog, 'u_resolution')
      const uOrb0  = gl.getUniformLocation(prog, 'u_orb0')
      const uOrb1  = gl.getUniformLocation(prog, 'u_orb1')
      const uOrb2  = gl.getUniformLocation(prog, 'u_orb2')
      const uA0    = gl.getUniformLocation(prog, 'u_a0')
      const uA1    = gl.getUniformLocation(prog, 'u_a1')
      const uA2    = gl.getUniformLocation(prog, 'u_a2')

      gl.enable(gl.BLEND)
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)

      const resize = () => {
        canvas.width  = canvas.offsetWidth  || window.innerWidth
        canvas.height = canvas.offsetHeight || window.innerHeight
        gl.viewport(0, 0, canvas.width, canvas.height)
      }
      resize()
      window.addEventListener('resize', resize)

      const tick = () => {
        const t     = Date.now() / 1000
        const light = Math.min(1, (ideaCountRef.current ?? 0) / 20)
        orbsRef.current = orbsRef.current.map(stepOrb)
        const [o0, o1, o2] = orbsRef.current

        gl.clearColor(0, 0, 0, 0)
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.uniform1f(uTime,  t)
        gl.uniform1f(uLight, light)
        gl.uniform2f(uRes,   canvas.width, canvas.height)
        gl.uniform2f(uOrb0,  o0.x, o0.y)
        gl.uniform2f(uOrb1,  o1.x, o1.y)
        gl.uniform2f(uOrb2,  o2.x, o2.y)
        gl.uniform1f(uA0, 0.84 + 0.16 * Math.sin(t / 5.2))
        gl.uniform1f(uA1, 0.84 + 0.16 * Math.sin(t / 5.2 + 2.1))
        gl.uniform1f(uA2, 0.84 + 0.16 * Math.sin(t / 5.2 + 4.3))
        gl.drawArrays(gl.TRIANGLES, 0, 6)
        animRef.current = requestAnimationFrame(tick)
      }

      animRef.current = requestAnimationFrame(tick)
      return () => {
        cancelAnimationFrame(animRef.current)
        window.removeEventListener('resize', resize)
      }
    }

    // ── Canvas 2D fallback ──────────────────────────────────────────────────
    return startCanvas2D(canvas, ideaCountRef, orbsRef, animRef)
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

// ─── Canvas 2D renderer ───────────────────────────────────────────────────────

function startCanvas2D(
  canvas: HTMLCanvasElement,
  ideaCountRef: React.RefObject<number>,
  orbsRef: React.MutableRefObject<Orb[]>,
  animRef: React.MutableRefObject<number>,
): (() => void) | undefined {
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const resize = () => {
    canvas.width  = canvas.offsetWidth  || window.innerWidth
    canvas.height = canvas.offsetHeight || window.innerHeight
  }
  resize()
  window.addEventListener('resize', resize)

  if (orbsRef.current.length === 0) {
    const W = canvas.width || window.innerWidth
    const H = canvas.height || window.innerHeight
    orbsRef.current = ORB_INIT.map(o => ({
      x: W * o.x,
      y: H * o.y,
      vx: o.vx * W,
      vy: o.vy * H,
    }))
  } else {
    // Convert fractional positions to pixels if coming from WebGL path
    const W = canvas.width || window.innerWidth
    const H = canvas.height || window.innerHeight
    const first = orbsRef.current[0]
    if (first.x <= 1 && first.y <= 1) {
      orbsRef.current = orbsRef.current.map((o, i) => ({
        x: W * ORB_INIT[i].x,
        y: H * ORB_INIT[i].y,
        vx: ORB_INIT[i].vx * W,
        vy: ORB_INIT[i].vy * H,
      }))
    }
  }

  const tick2d = () => {
    const W   = canvas.width
    const H   = canvas.height
    ctx.clearRect(0, 0, W, H)

    const now       = Date.now()
    const light     = Math.min(1, (ideaCountRef.current ?? 0) / 20)
    const breathe   = 0.88 + 0.12 * Math.sin(now / 4800)
    const intensity = (0.55 + light * 0.45) * breathe

    orbsRef.current = orbsRef.current.map((orb, i) => {
      let { x, y, vx, vy } = orb
      const cfg = ORB_CONFIGS[i]

      vx += (Math.random() - 0.5) * 0.004
      vy += (Math.random() - 0.5) * 0.004
      vx *= 0.996
      vy *= 0.996
      vx = Math.max(-0.4, Math.min(0.4, vx))
      vy = Math.max(-0.4, Math.min(0.4, vy))
      x += vx
      y += vy

      const margin = Math.max(W, H) * cfg.radiusFactor * 0.5
      if (x < -margin) x = W + margin
      if (x > W + margin) x = -margin
      if (y < -margin) y = H + margin
      if (y > H + margin) y = -margin

      const orbBreathe = 0.84 + 0.16 * Math.sin(now / 5200 + cfg.phaseOffset)
      const alpha      = cfg.baseOpacity * orbBreathe * intensity
      const radius     = Math.max(W, H) * cfg.radiusFactor

      const grad = ctx.createRadialGradient(x, y, 0, x, y, radius)
      grad.addColorStop(0, hexToRgba(cfg.color, alpha))
      grad.addColorStop(0.4, hexToRgba(cfg.color, alpha * 0.4))
      grad.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.globalAlpha = 1
      ctx.fillStyle   = grad
      ctx.fillRect(0, 0, W, H)

      return { ...orb, x, y, vx, vy }
    })

    ctx.globalAlpha = 1
    animRef.current = requestAnimationFrame(tick2d)
  }

  animRef.current = requestAnimationFrame(tick2d)
  return () => {
    cancelAnimationFrame(animRef.current)
    window.removeEventListener('resize', resize)
  }
}
