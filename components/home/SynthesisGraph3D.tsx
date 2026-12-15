'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import { Line2, LineGeometry, LineMaterial } from 'three-stdlib'
import { FONT } from './constants'
import {
  cloneHomeGraph,
  edgeStrengthGlobalAlpha,
  edgeStrengthLineWidth,
  GRAPH_NODE_DARK,
  nodeVisualRadius,
  sampleQuadEdge,
  truncateWords,
  type HEdge,
  type HNode,
} from './synthesis-graph-data'
import type { SynthesisCameraControl, SynthesisGraphRuntime, SynthesisPhase } from './synthesis-graph-runtime'
import { simulateGraph, simulateGraphAmbient } from './synthesis-graph-physics'
import { synthesisCameraTarget } from './useSynthesisGraphZoom'

const AMBER = '#fbbf24'
const CLUSTER_COLOR = '#8b5cf6'
const CAPTURED_COLOR = '#a78bfa'
const BEZIER_POINT_COUNT = 17
const MAX_SCALE = 5
const MIN_SCALE = 0.15

type Props = {
  base: { nodes: HNode[]; edges: HEdge[] }
  runtime: SynthesisGraphRuntime
  reduced: boolean
  phase: SynthesisPhase
  cameraControl: { current: SynthesisCameraControl | null }
}

function hexToThree(hex: string) {
  return new THREE.Color(hex)
}

function easeOutBack(t: number) {
  const c1 = 1.70158
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
}

function samplePartialEdge(
  a: Pick<HNode, 'x' | 'y' | 'z'>,
  b: Pick<HNode, 'x' | 'y' | 'z'>,
  index: number,
  progress: number
) {
  const full = sampleQuadEdge(a, b, index)
  const count = Math.max(2, Math.ceil(full.length * progress))
  return full.slice(0, count)
}

function setLinePositions(geometry: LineGeometry, samples: { x: number; y: number; z: number }[]) {
  const flat = new Float32Array(samples.length * 3)
  for (let i = 0; i < samples.length; i++) {
    flat[i * 3] = samples[i].x
    flat[i * 3 + 1] = -samples[i].y
    flat[i * 3 + 2] = samples[i].z - 0.8
  }
  geometry.setPositions(flat)
}

function createThickLine(
  color: string,
  opacity: number,
  lineWidth: number,
  dashed: boolean,
  resolution: THREE.Vector2
) {
  const geometry = new LineGeometry()
  geometry.setPositions(new Float32Array(BEZIER_POINT_COUNT * 3))
  const material = new LineMaterial({
    color: new THREE.Color(color).getHex(),
    linewidth: lineWidth,
    transparent: true,
    opacity,
    depthWrite: false,
    resolution,
    dashed,
    dashScale: dashed ? 1 : undefined,
    dashSize: dashed ? 4 : undefined,
    gapSize: dashed ? 4 : undefined,
  })
  const line = new Line2(geometry, material)
  line.computeLineDistances()
  line.frustumCulled = false
  return { line, geometry, material }
}

type EdgeVisual = {
  e: HEdge
  line: Line2
  geometry: LineGeometry
  material: LineMaterial
  index: number
}

type NodeVisual = {
  node: HNode
  group: THREE.Group
  shell: THREE.Mesh
  core: THREE.Mesh
  labelEl: HTMLDivElement | null
}

function NodeLabel({
  node,
  show,
  isSelected,
  dimNode,
}: {
  node: HNode
  show: boolean
  isSelected: boolean
  dimNode: boolean
}) {
  const ref = useRef<THREE.Group>(null)
  useFrame(() => {
    ref.current?.position.set(node.x, -node.y - nodeVisualRadius(node.radius) - 10, node.z)
  })
  if (!show || !node.label) return null
  return (
    <group ref={ref}>
      <Html center style={{ pointerEvents: 'none' }} zIndexRange={[10, 0]}>
        <div
          style={{
            fontFamily: FONT.inter,
            fontSize: 11,
            lineHeight: 1.3,
            color: isSelected ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.82)',
            opacity: dimNode ? 0.4 : 1,
            whiteSpace: 'nowrap',
            textAlign: 'center',
            textShadow: '0 1px 8px rgba(0,0,0,0.85)',
          }}
        >
          {truncateWords(node.label, 4)}
        </div>
      </Html>
    </group>
  )
}

function SynthesisGraphScene({
  base,
  runtime,
  reduced,
  phase,
  cameraControl,
}: Props) {
  const { size, camera, gl } = useThree()
  const graphRef = useRef(cloneHomeGraph(base))
  const nodes = graphRef.current.nodes
  const edges = graphRef.current.edges
  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])
  const clusterIds = useMemo(() => nodes.filter((n) => n.cluster).map((n) => n.id), [nodes])

  const frame = useRef(0)
  const pin = useRef({ nodeId: null as string | null })
  const cam = useRef({ x: 0, y: 0, scale: 1, targetX: 0, targetY: 0, targetScale: 1 })
  const manualCam = useRef({ active: false })
  const graphGroup = useRef<THREE.Group>(null)
  const resolution = useRef(new THREE.Vector2(size.width, size.height))
  const edgeVisuals = useRef<EdgeVisual[]>([])
  const nodeVisuals = useRef<Map<string, NodeVisual>>(new Map())
  const pulseMeshes = useRef<THREE.Mesh[]>([])
  const drag = useRef({
    node: null as HNode | null,
    panning: false,
    lastX: 0,
    lastY: 0,
    downX: 0,
    downY: 0,
    moved: false,
  })

  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [capturedVersion, setCapturedVersion] = useState(0)

  const {
    phaseRef,
    reducedRef,
    captureRef,
    scrollProgressRef,
    clusterDrawStartRef,
    capturedDrawStartRef,
    pulseStartRef,
    submitRef,
    setTooltip,
  } = runtime

  useLayoutEffect(() => {
    resolution.current.set(size.width, size.height)
    const ortho = camera as THREE.OrthographicCamera
    ortho.left = -size.width / 2
    ortho.right = size.width / 2
    ortho.top = size.height / 2
    ortho.bottom = -size.height / 2
    ortho.position.set(0, 0, 500)
    ortho.near = 0.1
    ortho.far = 2000
    ortho.updateProjectionMatrix()

    cam.current.x = size.width / 2
    cam.current.y = size.height / 2
    cam.current.targetX = size.width / 2
    cam.current.targetY = size.height / 2
  }, [camera, size.width, size.height])

  useLayoutEffect(() => {
    const group = graphGroup.current
    if (!group) return

    edgeVisuals.current = edges.map((e, i) => {
      const a = nodeMap.get(e.source)
      const b = nodeMap.get(e.target)
      const cross = a && b && a.theme !== b.theme
      let color = a?.color ?? '#ffffff'
      let opacity = edgeStrengthGlobalAlpha(e.strength) * 0.55
      let lineWidth = edgeStrengthLineWidth(e.strength) * 1.4
      let dashed = e.strength < 0.5

      if (e.kind === 'cluster') {
        color = CLUSTER_COLOR
        opacity = 0.9
        lineWidth = 2.2
        dashed = false
      } else if (e.kind === 'captured') {
        color = CAPTURED_COLOR
        opacity = 0.95
        lineWidth = 2.4
        dashed = false
      } else if (cross) {
        color = AMBER
        opacity = 0.55
      } else if (a) {
        opacity = edgeStrengthGlobalAlpha(e.strength) * 0.45
      }

      const { line, geometry, material } = createThickLine(
        color,
        opacity,
        lineWidth,
        dashed,
        resolution.current
      )
      group.add(line)
      return { e, line, geometry, material, index: i }
    })

    for (const n of nodes) {
      const vr = nodeVisualRadius(n.radius)
      const nodeGroup = new THREE.Group()
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(vr, 18, 18),
        new THREE.MeshBasicMaterial({ color: hexToThree(GRAPH_NODE_DARK), transparent: true })
      )
      const shell = new THREE.Mesh(
        new THREE.SphereGeometry(vr, 18, 18),
        new THREE.MeshBasicMaterial({ color: hexToThree(n.color), transparent: true })
      )
      nodeGroup.add(core, shell)
      group.add(nodeGroup)
      nodeVisuals.current.set(n.id, { node: n, group: nodeGroup, core, shell, labelEl: null })
    }

    for (const id of clusterIds) {
      const n = nodeMap.get(id)
      if (!n) continue
      const vr = nodeVisualRadius(n.radius)
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(vr + 1, vr + 2.5, 32),
        new THREE.MeshBasicMaterial({
          color: hexToThree(CLUSTER_COLOR),
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      )
      group.add(ring)
      pulseMeshes.current.push(ring)
    }

    return () => {
      for (const ev of edgeVisuals.current) {
        group.remove(ev.line)
        ev.geometry.dispose()
        ev.material.dispose()
      }
      edgeVisuals.current = []
      for (const nv of nodeVisuals.current.values()) {
        group.remove(nv.group)
        nv.core.geometry.dispose()
        nv.shell.geometry.dispose()
        ;(nv.core.material as THREE.Material).dispose()
        ;(nv.shell.material as THREE.Material).dispose()
      }
      nodeVisuals.current.clear()
      for (const ring of pulseMeshes.current) {
        group.remove(ring)
        ring.geometry.dispose()
        ;(ring.material as THREE.Material).dispose()
      }
      pulseMeshes.current = []
    }
  }, [base, clusterIds, edges, nodeMap, nodes])

  const mouseToWorld = (mx: number, my: number) => ({
    x: (mx - cam.current.x) / cam.current.scale,
    y: (my - cam.current.y) / cam.current.scale,
  })

  const findNodeAt = (wx: number, wy: number): HNode | null => {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i]
      if (Math.hypot(wx - n.x, wy - n.y) <= nodeVisualRadius(n.radius)) return n
    }
    return null
  }

  useEffect(() => {
    const registerSubmit = () => {
      if (nodeMap.has('captured')) return
      const cxs = clusterIds.map((id) => nodeMap.get(id)!).filter(Boolean)
      const cx = cxs.reduce((s, n) => s + n.x, 0) / cxs.length
      const cy = cxs.reduce((s, n) => s + n.y, 0) / cxs.length
      const captured: HNode = {
        id: 'captured',
        label: captureRef.current,
        theme: 'avoidance',
        color: CAPTURED_COLOR,
        cluster: true,
        isFiller: false,
        radius: 12,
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
        .sort(
          (a, b) =>
            Math.hypot(a.x - captured.x, a.y - captured.y) -
            Math.hypot(b.x - captured.x, b.y - captured.y)
        )
        .slice(0, 2)

      const group = graphGroup.current!
      const cvr = nodeVisualRadius(captured.radius)
      const nodeGroup = new THREE.Group()
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(cvr, 18, 18),
        new THREE.MeshBasicMaterial({ color: hexToThree(GRAPH_NODE_DARK), transparent: true })
      )
      const shell = new THREE.Mesh(
        new THREE.SphereGeometry(cvr, 18, 18),
        new THREE.MeshBasicMaterial({ color: hexToThree(captured.color), transparent: true })
      )
      nodeGroup.add(core, shell)
      group.add(nodeGroup)
      nodeVisuals.current.set(captured.id, {
        node: captured,
        group: nodeGroup,
        core,
        shell,
        labelEl: null,
      })

      for (const n of nearest) {
        const edge: HEdge = { source: captured.id, target: n.id, strength: 0.7, kind: 'captured' }
        edges.push(edge)
        const index = edges.length - 1
        const { line, geometry, material } = createThickLine(
          CAPTURED_COLOR,
          0.95,
          2.4,
          false,
          resolution.current
        )
        group.add(line)
        edgeVisuals.current.push({ e: edge, line, geometry, material, index })
      }

      capturedDrawStartRef.current = performance.now()
      frame.current = Math.min(frame.current, 360)
      setCapturedVersion((v) => v + 1)
    }

    submitRef.current = registerSubmit
    cameraControl.current = {
      zoomBy(factor: number) {
        manualCam.current.active = true
        cam.current.targetScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, cam.current.targetScale * factor))
      },
      reset() {
        manualCam.current.active = false
        setSelectedId(null)
      },
    }
    return () => {
      submitRef.current = null
      cameraControl.current = null
    }
  }, [
    cameraControl,
    captureRef,
    capturedDrawStartRef,
    clusterIds,
    edges,
    nodeMap,
    nodes,
    submitRef,
  ])

  useEffect(() => {
    const el = gl.domElement
    const W = () => size.width
    const H = () => size.height

    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault()
      manualCam.current.active = true
      const rect = el.getBoundingClientRect()
      const mx = ev.clientX - rect.left
      const my = ev.clientY - rect.top
      const zoomFactor = ev.deltaY < 0 ? 1.08 : 0.93
      const w = mouseToWorld(mx, my)
      const newScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, cam.current.targetScale * zoomFactor))
      cam.current.targetX = mx - w.x * newScale
      cam.current.targetY = my - w.y * newScale
      cam.current.targetScale = newScale
    }

    const onMouseDown = (ev: MouseEvent) => {
      if (ev.button !== 0) return
      const rect = el.getBoundingClientRect()
      const mx = ev.clientX - rect.left
      const my = ev.clientY - rect.top
      const w = mouseToWorld(mx, my)
      const node = findNodeAt(w.x, w.y)
      drag.current.downX = mx
      drag.current.downY = my
      drag.current.moved = false
      if (node) {
        drag.current.node = node
        pin.current.nodeId = node.id
        node.vx = 0
        node.vy = 0
        drag.current.panning = false
      } else {
        drag.current.panning = true
        manualCam.current.active = true
        drag.current.lastX = ev.clientX
        drag.current.lastY = ev.clientY
      }
    }

    const onMouseMove = (ev: MouseEvent) => {
      const rect = el.getBoundingClientRect()
      const mx = ev.clientX - rect.left
      const my = ev.clientY - rect.top
      if (Math.hypot(mx - drag.current.downX, my - drag.current.downY) > 4) drag.current.moved = true
      const w = mouseToWorld(mx, my)

      if (drag.current.node) {
        drag.current.node.x = w.x
        drag.current.node.y = w.y
        el.style.cursor = 'grabbing'
        setHoveredId(null)
        setTooltip(null)
        return
      }

      if (drag.current.panning) {
        cam.current.targetX += ev.clientX - drag.current.lastX
        cam.current.targetY += ev.clientY - drag.current.lastY
        drag.current.lastX = ev.clientX
        drag.current.lastY = ev.clientY
        el.style.cursor = 'grabbing'
        return
      }

      const hovered = findNodeAt(w.x, w.y)
      setHoveredId(hovered?.id ?? null)
      if (hovered?.label) {
        el.style.cursor = 'pointer'
        setTooltip({
          x: Math.min(mx + 16, W() - 260),
          y: my - 8,
          text: hovered.label,
          meta: `${hovered.connectionCount} connections · ${hovered.theme}`,
        })
      } else {
        el.style.cursor = 'grab'
        setTooltip(null)
      }
    }

    const onMouseUp = (ev: MouseEvent) => {
      if (drag.current.node) {
        drag.current.node = null
        pin.current.nodeId = null
      }
      drag.current.panning = false
      if (!drag.current.moved) {
        const rect = el.getBoundingClientRect()
        const mx = ev.clientX - rect.left
        const my = ev.clientY - rect.top
        const w = mouseToWorld(mx, my)
        const clicked = findNodeAt(w.x, w.y)
        setSelectedId(clicked ? clicked.id : null)
      }
      el.style.cursor = 'grab'
    }

    const onDblClick = (ev: MouseEvent) => {
      const rect = el.getBoundingClientRect()
      const mx = ev.clientX - rect.left
      const my = ev.clientY - rect.top
      const w = mouseToWorld(mx, my)
      const node = findNodeAt(w.x, w.y)
      if (node) {
        manualCam.current.active = true
        setSelectedId(node.id)
        cam.current.targetScale = 1.6
        cam.current.targetX = W() / 2 - node.x * 1.6
        cam.current.targetY = H() / 2 - node.y * 1.6
      }
    }

    el.style.cursor = 'grab'
    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('mousedown', onMouseDown)
    el.addEventListener('mousemove', onMouseMove)
    el.addEventListener('mouseup', onMouseUp)
    el.addEventListener('dblclick', onDblClick)

    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('mousedown', onMouseDown)
      el.removeEventListener('mousemove', onMouseMove)
      el.removeEventListener('mouseup', onMouseUp)
      el.removeEventListener('dblclick', onDblClick)
    }
  }, [cameraControl, captureRef, capturedDrawStartRef, gl.domElement, setTooltip, size.height, size.width, submitRef])

  useFrame(() => {
    frame.current += 1
    const settle = frame.current <= 500
    if (settle) simulateGraph(nodes, edges, nodeMap, pin.current)
    else if (!reducedRef.current) simulateGraphAmbient(nodes, pin.current)

    resolution.current.set(size.width, size.height)
    for (const ev of edgeVisuals.current) {
      ev.material.resolution.copy(resolution.current)
    }

    if (!manualCam.current.active && !reducedRef.current) {
      const clusterNodes = clusterIds.map((id) => nodeMap.get(id)!).filter(Boolean)
      const clusterX =
        clusterNodes.length > 0
          ? clusterNodes.reduce((s, n) => s + n.x, 0) / clusterNodes.length
          : 0
      const clusterY =
        clusterNodes.length > 0
          ? clusterNodes.reduce((s, n) => s + n.y, 0) / clusterNodes.length
          : 0
      const target = synthesisCameraTarget(
        scrollProgressRef.current,
        size.width,
        size.height,
        clusterX,
        clusterY
      )
      cam.current.targetScale = target.scale
      cam.current.targetX = target.x
      cam.current.targetY = target.y
    }

    cam.current.x += (cam.current.targetX - cam.current.x) * 0.1
    cam.current.y += (cam.current.targetY - cam.current.y) * 0.1
    cam.current.scale += (cam.current.targetScale - cam.current.scale) * 0.1

    const group = graphGroup.current
    if (group) {
      group.position.set(cam.current.x - size.width / 2, -(cam.current.y - size.height / 2), 0)
      group.scale.setScalar(cam.current.scale)
    }

    const ph = phaseRef.current
    const sequenceActive = ph !== 'pre'
    const dim = ph === 'insight' || ph === 'revised'
    let clusterEdgeIndex = 0
    const drawCluster = clusterDrawStartRef.current
    const capturedStart = capturedDrawStartRef.current

    const sortedEdges = [...edgeVisuals.current].sort((a, b) => a.e.strength - b.e.strength)

    for (const ev of sortedEdges) {
      const { e, geometry, material, index } = ev
      const a = nodeMap.get(e.source)
      const b = nodeMap.get(e.target)
      if (!a || !b) continue

      let visible = true
      let progress = 1
      let opacity = material.opacity
      let dimFactor = 1

      if (e.kind === 'cluster') {
        visible = sequenceActive
        if (drawCluster !== null && !reducedRef.current) {
          const local = clusterEdgeIndex * 150
          progress = Math.max(0, Math.min(1, (performance.now() - drawCluster - local) / 700))
        }
        clusterEdgeIndex++
        opacity = 0.9
      } else if (e.kind === 'captured') {
        visible = capturedStart !== null
        if (capturedStart !== null && !reducedRef.current) {
          progress = Math.max(0, Math.min(1, (performance.now() - capturedStart) / 700))
        }
        opacity = 0.95
      } else {
        const touchesCluster = a.cluster || b.cluster
        dimFactor = dim && !touchesCluster ? 0.22 : 1
        const cross = a.theme !== b.theme
        opacity =
          edgeStrengthGlobalAlpha(e.strength) * (cross ? 0.5 : 0.45) * dimFactor
      }

      ev.line.visible = visible && progress > 0
      if (!ev.line.visible) continue

      const samples = samplePartialEdge(a, b, index, progress)
      setLinePositions(geometry, samples)
      material.opacity = opacity
      material.needsUpdate = true
      if (e.strength < 0.5 && e.kind === 'ambient') {
        ev.line.computeLineDistances()
      }
    }

    if (pulseStartRef.current !== null && !reducedRef.current) {
      const pe = performance.now() - pulseStartRef.current
      if (pe < 1400) {
        const t = (pe % 700) / 700
        pulseMeshes.current.forEach((ring, i) => {
          const id = clusterIds[i]
          const n = id ? nodeMap.get(id) : null
          if (!n) return
          ring.position.set(n.x, -n.y, n.z + 0.5)
          const scale = 1 + (t * 14) / nodeVisualRadius(n.radius)
          ring.scale.setScalar(scale)
          ;(ring.material as THREE.MeshBasicMaterial).opacity = 0.4 * (1 - t)
          ring.visible = true
        })
      } else {
        pulseMeshes.current.forEach((ring) => {
          ring.visible = false
        })
        pulseStartRef.current = null
      }
    }

    for (const n of nodes) {
      const visual = nodeVisuals.current.get(n.id)
      if (!visual) continue
      const isHovered = hoveredId === n.id
      const isSelected = selectedId === n.id
      const dimNode = dim && !n.cluster && !isHovered && !isSelected

      let r = n.radius
      if (n.spawnTime !== null && !reducedRef.current) {
        const t = Math.min(1, (performance.now() - n.spawnTime) / 550)
        r = n.radius * easeOutBack(t)
      }

      const baseVisualR = nodeVisualRadius(n.radius)
      const animScale = nodeVisualRadius(r) / baseVisualR

      visual.group.position.set(n.x, -n.y, n.z)
      visual.core.scale.setScalar(animScale)
      visual.shell.scale.setScalar(animScale)
      const nodeOpacity = dimNode ? 0.25 : 1
      ;(visual.shell.material as THREE.MeshBasicMaterial).opacity = nodeOpacity
      ;(visual.core.material as THREE.MeshBasicMaterial).opacity = nodeOpacity
    }
  })

  const sequenceActive = phase !== 'pre'
  const dim = phase === 'insight' || phase === 'revised'

  return (
    <group ref={graphGroup}>
      {nodes.map((n) => {
        const isHovered = hoveredId === n.id
        const isSelected = selectedId === n.id
        const dimNode = dim && !n.cluster && !isHovered && !isSelected
        const shouldLabel =
          (isHovered || isSelected || (sequenceActive && n.cluster)) && !!n.label
        return (
          <NodeLabel
            key={`${n.id}-${capturedVersion}`}
            node={n}
            show={shouldLabel}
            isSelected={isSelected}
            dimNode={dimNode}
          />
        )
      })}
    </group>
  )
}

export default function SynthesisGraph3D({
  base,
  runtime,
  reduced,
  phase,
  cameraControl,
}: Props) {
  return (
    <Canvas
      orthographic
      dpr={[1, 2]}
      gl={{ alpha: true, antialias: true, powerPreference: 'high-performance', premultipliedAlpha: false }}
      onCreated={({ gl, scene }) => {
        gl.setClearColor(0x000000, 0)
        scene.background = null
      }}
      style={{
        position: 'absolute',
        inset: 0,
        touchAction: 'none',
        zIndex: 2,
        background: 'transparent',
      }}
      camera={{ position: [0, 0, 500], zoom: 1, near: 0.1, far: 2000 }}
    >
      <SynthesisGraphScene
        base={base}
        runtime={runtime}
        reduced={reduced}
        phase={phase}
        cameraControl={cameraControl}
      />
    </Canvas>
  )
}
