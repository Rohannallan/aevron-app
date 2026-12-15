'use client'

import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import {
  getHomeNeuralFieldConfig,
  getHomeNeuralVisualConfig,
  type HomeNeuralFieldConfig,
  type HomeNeuralVisualConfig,
} from './home-neural-field-config'

/**
 * 3D depth-field version of the ambient neural background.
 *
 * A faithful depth enhancement of the original 2D field, not a new look: same
 * node count, same three size tiers, same blue-purple palette, same per-node
 * alpha, same connection web, same full-bleed footprint. Layer opacity and
 * per-element alpha are tuned separately from depth/camera so prominence can
 * be raised without flattening the field.
 *
 * Nodes render with `sizeAttenuation` OFF (constant screen-space pixel size) so
 * the field looks identical at rest and depth only ever reveals itself through
 * parallax / scroll-dolly camera motion — never by nodes ballooning.
 *
 * Keep field density config in lockstep with HomeNeuralBackgroundCanvas.tsx via
 * home-neural-field-config.ts so the 3D field and its 2D fallback stay visually
 * interchangeable.
 */
/** Generous upper bound on simultaneous edges; draw range is clamped to this. */
const MAX_EDGES = 8000

/** Camera framing — long focal length (low FOV) keeps perspective gentle. */
const CAMERA_Z = 100
const CAMERA_FOV = 35
/** Shallow depth so parallax reads as life, not a tunnel. */
const Z_SPREAD = 26
/** Screen-space point diameter (CSS px) per tier, scaled by per-node depth. */
const TIER_SIZE: Record<number, number> = { 1.4: 4.4, 2.5: 7, 4: 10.5 }

/** Mouse-parallax camera travel (world units) and scroll dolly depth. */
const PARALLAX_X = 6
const PARALLAX_Y = 4
const SCROLL_DOLLY = 24

type Node = {
  x: number
  y: number
  z: number
  vx: number
  vy: number
  r: number
  cr: number
  cg: number
  cb: number
  alpha: number
  size: number
}

type FieldState = {
  nodes: Node[]
  pointPositions: Float32Array
  pointColors: Float32Array
  pointAlphas: Float32Array
  pointSizes: Float32Array
  linePositions: Float32Array
  lineColors: Float32Array
  lineAlphas: Float32Array
  thresholdWorld: number
  worldW: number
  worldH: number
  driftScale: number
}

function buildState(
  worldW: number,
  worldH: number,
  pxWidth: number,
  field: HomeNeuralFieldConfig,
  visual: HomeNeuralVisualConfig
): FieldState {
  const { nodeCount, cols, rows, connectionThreshold } = field
  const cellW = worldW / cols
  const cellH = worldH / rows
  const ratio = pxWidth > 0 ? worldW / pxWidth : 1
  const driftScale = ratio

  const cells = Array.from({ length: nodeCount }, (_, i) => i)
  for (let i = nodeCount - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[cells[i], cells[j]] = [cells[j], cells[i]]
  }

  const nodes: Node[] = cells.map((cell) => {
    const col = cell % cols
    const row = Math.floor(cell / cols)
    const rnd = Math.random()
    const r = rnd < 0.65 ? 1.4 : rnd < 0.9 ? 2.5 : 4
    const depth = 0.4 + Math.random() * 0.6
    const spd = (0.1 + Math.random() * 0.1) * driftScale
    const ang = Math.random() * Math.PI * 2
    const cr = r === 1.4 ? 140 : r === 2.5 ? 165 : 195
    const cg = r === 1.4 ? 120 : r === 2.5 ? 145 : 175
    return {
      x: -worldW / 2 + col * cellW + Math.random() * cellW,
      y: worldH / 2 - (row * cellH + Math.random() * cellH),
      z: (Math.random() - 0.5) * Z_SPREAD,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      r,
      cr: cr / 255,
      cg: cg / 255,
      cb: 1,
      alpha: Math.min(
        1,
        (r === 1.4
          ? visual.nodeAlphaSmall
          : r === 2.5
            ? visual.nodeAlphaMedium
            : visual.nodeAlphaLarge) *
          depth *
          visual.alphaBoost
      ),
      size: TIER_SIZE[r] * (0.7 + depth * 0.5),
    }
  })

  const pointPositions = new Float32Array(nodeCount * 3)
  const pointColors = new Float32Array(nodeCount * 3)
  const pointAlphas = new Float32Array(nodeCount)
  const pointSizes = new Float32Array(nodeCount)
  nodes.forEach((n, i) => {
    pointPositions[i * 3 + 0] = n.x
    pointPositions[i * 3 + 1] = n.y
    pointPositions[i * 3 + 2] = n.z
    pointColors[i * 3 + 0] = n.cr
    pointColors[i * 3 + 1] = n.cg
    pointColors[i * 3 + 2] = n.cb
    pointAlphas[i] = n.alpha
    pointSizes[i] = n.size
  })

  return {
    nodes,
    pointPositions,
    pointColors,
    pointAlphas,
    pointSizes,
    linePositions: new Float32Array(MAX_EDGES * 2 * 3),
    lineColors: new Float32Array(MAX_EDGES * 2 * 3),
    lineAlphas: new Float32Array(MAX_EDGES * 2),
    thresholdWorld: connectionThreshold * ratio,
    worldW,
    worldH,
    driftScale,
  }
}

const POINT_VERTEX = /* glsl */ `
  attribute vec3 aColor;
  attribute float aAlpha;
  attribute float aSize;
  uniform float uDpr;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uDpr;
  }
`

const POINT_FRAGMENT = /* glsl */ `
  precision mediump float;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - vec2(0.5);
    float mask = smoothstep(0.5, 0.18, length(c));
    if (mask <= 0.001) discard;
    gl_FragColor = vec4(vColor, vAlpha * mask);
  }
`

const LINE_VERTEX = /* glsl */ `
  attribute vec3 aColor;
  attribute float aAlpha;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const LINE_FRAGMENT = /* glsl */ `
  precision mediump float;
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    gl_FragColor = vec4(vColor, vAlpha);
  }
`

function NeuralField() {
  const viewport = useThree((s) => s.viewport)
  const size = useThree((s) => s.size)
  const dpr = useThree((s) => s.gl.getPixelRatio())
  const camera = useThree((s) => s.camera)

  const fieldConfig = useMemo(() => getHomeNeuralFieldConfig(), [])
  const visualConfig = useMemo(() => getHomeNeuralVisualConfig(), [])
  const state = useMemo(
    () => buildState(viewport.width, viewport.height, size.width, fieldConfig, visualConfig),
    [viewport.width, viewport.height, size.width, fieldConfig, visualConfig]
  )

  const pointsGeo = useRef<THREE.BufferGeometry>(null)
  const linesGeo = useRef<THREE.BufferGeometry>(null)
  const pointUniforms = useMemo(() => ({ uDpr: { value: dpr } }), [dpr])

  // Pointer + scroll drive the camera only (never node layout), via refs.
  const mouse = useRef({ tx: 0, ty: 0, x: 0, y: 0 })
  const scroll = useRef(0)

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      mouse.current.tx = -((e.clientX / window.innerWidth) - 0.5) * 2
      mouse.current.ty = ((e.clientY / window.innerHeight) - 0.5) * 2
    }
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight
      scroll.current = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0
    }
    onScroll()
    window.addEventListener('mousemove', onMove)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('scroll', onScroll)
    }
  }, [])

  useFrame(() => {
    if (typeof document !== 'undefined' && document.hidden) return

    const {
      nodes,
      pointPositions,
      linePositions,
      lineColors,
      lineAlphas,
      thresholdWorld,
      worldW,
      worldH,
      driftScale,
    } = state

    const marginX = worldW / 2 + 20 * driftScale
    const marginY = worldH / 2 + 20 * driftScale
    const maxV = 0.2 * driftScale
    const jitter = 0.006 * driftScale

    // Ambient drift (ported from the 2D field).
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i]
      n.vx += (Math.random() - 0.5) * jitter
      n.vy += (Math.random() - 0.5) * jitter
      const spd = Math.hypot(n.vx, n.vy)
      if (spd > maxV) {
        n.vx = (n.vx / spd) * maxV
        n.vy = (n.vy / spd) * maxV
      }
      n.x += n.vx
      n.y += n.vy
      if (n.x <= -marginX) { n.x = -marginX; n.vx = Math.abs(n.vx) }
      if (n.x >= marginX) { n.x = marginX; n.vx = -Math.abs(n.vx) }
      if (n.y <= -marginY) { n.y = -marginY; n.vy = Math.abs(n.vy) }
      if (n.y >= marginY) { n.y = marginY; n.vy = -Math.abs(n.vy) }
      pointPositions[i * 3 + 0] = n.x
      pointPositions[i * 3 + 1] = n.y
      pointPositions[i * 3 + 2] = n.z
    }

    // Rebuild the connection web (near/far color + distance fade, like 2D).
    const thr2 = thresholdWorld * thresholdWorld
    const nearThr = thresholdWorld * 0.45
    let e = 0
    for (let i = 0; i < nodes.length && e < MAX_EDGES; i++) {
      const a = nodes[i]
      for (let j = i + 1; j < nodes.length && e < MAX_EDGES; j++) {
        const b = nodes[j]
        const dx = a.x - b.x
        const dy = a.y - b.y
        const dz = a.z - b.z
        const d2 = dx * dx + dy * dy + dz * dz
        if (d2 >= thr2) continue
        const dist = Math.sqrt(d2)
        const fade = 1 - dist / thresholdWorld
        const near = dist < nearThr
        const lr = (near ? 150 : 120) / 255
        const lg = (near ? 130 : 100) / 255
        const lb = (near ? 250 : 225) / 255
        const alpha = Math.min(
          1,
          (near ? visualConfig.edgeAlphaNear : visualConfig.edgeAlphaFar) * fade * visualConfig.alphaBoost
        )

        const o = e * 6
        linePositions[o + 0] = a.x
        linePositions[o + 1] = a.y
        linePositions[o + 2] = a.z
        linePositions[o + 3] = b.x
        linePositions[o + 4] = b.y
        linePositions[o + 5] = b.z
        lineColors[o + 0] = lr; lineColors[o + 1] = lg; lineColors[o + 2] = lb
        lineColors[o + 3] = lr; lineColors[o + 4] = lg; lineColors[o + 5] = lb
        lineAlphas[e * 2 + 0] = alpha
        lineAlphas[e * 2 + 1] = alpha
        e++
      }
    }

    const pg = pointsGeo.current
    if (pg) (pg.attributes.position as THREE.BufferAttribute).needsUpdate = true

    const lg = linesGeo.current
    if (lg) {
      ;(lg.attributes.position as THREE.BufferAttribute).needsUpdate = true
      ;(lg.attributes.aColor as THREE.BufferAttribute).needsUpdate = true
      ;(lg.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true
      lg.setDrawRange(0, e * 2)
    }

    // Camera parallax + scroll dolly (the only place depth becomes visible).
    const m = mouse.current
    m.x += (m.tx - m.x) * 0.05
    m.y += (m.ty - m.y) * 0.05
    camera.position.x = m.x * PARALLAX_X
    camera.position.y = m.y * PARALLAX_Y
    camera.position.z = CAMERA_Z - scroll.current * SCROLL_DOLLY
    camera.lookAt(0, 0, 0)
  })

  return (
    <>
      <lineSegments>
        <bufferGeometry ref={linesGeo}>
          <bufferAttribute attach="attributes-position" args={[state.linePositions, 3]} />
          <bufferAttribute attach="attributes-aColor" args={[state.lineColors, 3]} />
          <bufferAttribute attach="attributes-aAlpha" args={[state.lineAlphas, 1]} />
        </bufferGeometry>
        <shaderMaterial
          vertexShader={LINE_VERTEX}
          fragmentShader={LINE_FRAGMENT}
          transparent
          depthWrite={false}
          depthTest={false}
          blending={THREE.NormalBlending}
        />
      </lineSegments>

      <points>
        <bufferGeometry ref={pointsGeo}>
          <bufferAttribute attach="attributes-position" args={[state.pointPositions, 3]} />
          <bufferAttribute attach="attributes-aColor" args={[state.pointColors, 3]} />
          <bufferAttribute attach="attributes-aAlpha" args={[state.pointAlphas, 1]} />
          <bufferAttribute attach="attributes-aSize" args={[state.pointSizes, 1]} />
        </bufferGeometry>
        <shaderMaterial
          uniforms={pointUniforms}
          vertexShader={POINT_VERTEX}
          fragmentShader={POINT_FRAGMENT}
          transparent
          depthWrite={false}
          depthTest={false}
          blending={THREE.NormalBlending}
        />
      </points>
    </>
  )
}

export default function HomeNeuralBackground3D() {
  const layerOpacity = typeof window === 'undefined'
    ? 0.92
    : getHomeNeuralVisualConfig().layerOpacity3d

  return (
    <Canvas
      aria-hidden
      className="home-neural-canvas"
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      camera={{ position: [0, 0, CAMERA_Z], fov: CAMERA_FOV, near: 0.1, far: 1000 }}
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
    >
      <NeuralField />
    </Canvas>
  )
}
