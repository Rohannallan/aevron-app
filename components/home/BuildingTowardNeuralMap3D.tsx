'use client'

import { useMemo, useRef, type RefObject } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html, OrbitControls } from '@react-three/drei'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import * as THREE from 'three'
import { BUILDING_TOWARD_DIM_OPACITY, FONT } from './constants'
import { colors } from '@/lib/design-tokens'
import { NEURAL_PALETTE, buildBuildingTowardBrainScene, type BrainSceneNode } from './building-toward-neural-graph'
import {
  computeFocusExplanationLayout,
} from './building-toward-focus-layout'
import {
  getBuildingTowardProtectedRects,
  nudgeRectFromProtected,
  nudgeRectsApart,
  projectAnchorToCanvas,
  repelLabelFromProtected,
  separateLabelBoundingBoxes,
} from './building-toward-label-layout'

const CAMERA_DISTANCE = 1.78
const FOV = 46
const IDLE_ROTATION = 0.032
/** Camera sits this far past the node along its outward radial when fully focused. */
const FOCUS_APPROACH = 0.34
const FOCUS_LERP = 0.065
const LABEL_SPRING = 16
const LABEL_DAMPING = 14
const LABEL_TARGET_LERP = 5.5
const POPUP_SPRING = 14
const POPUP_DAMPING = 12

function defaultHtmlPosition(
  el: THREE.Object3D,
  camera: THREE.Camera,
  size: { width: number; height: number }
): [number, number] {
  const objectPos = new THREE.Vector3().setFromMatrixPosition(el.matrixWorld)
  objectPos.project(camera)
  const widthHalf = size.width / 2
  const heightHalf = size.height / 2
  return [objectPos.x * widthHalf + widthHalf, -(objectPos.y * heightHalf) + heightHalf]
}

const LABEL_IDLE_GLOW =
  '0 0 8px rgba(196, 181, 253, 0.55), 0 0 14px rgba(139, 92, 246, 0.35)'

function applyLabelVisuals(
  el: HTMLButtonElement,
  isFocused: boolean,
  isDimmed: boolean
) {
  el.style.transition = 'opacity 220ms ease, color 220ms ease, text-shadow 220ms ease'
  if (isDimmed) {
    el.style.opacity = String(BUILDING_TOWARD_DIM_OPACITY)
    el.style.color = 'rgba(232, 232, 242, 0.55)'
    el.style.textShadow = 'none'
  } else if (isFocused) {
    const pulse = 0.55 + 0.45 * Math.sin(performance.now() * 0.008)
    el.style.opacity = '1'
    el.style.color = 'rgba(255, 255, 255, 0.98)'
    el.style.textShadow = `0 0 ${22 * pulse}px rgba(165, 145, 255, ${0.55 * pulse}), 0 0 ${40 * pulse}px rgba(139, 92, 246, ${0.25 * pulse})`
  } else {
    el.style.opacity = '1'
    el.style.color = colors.accentLight
    el.style.textShadow = LABEL_IDLE_GLOW
  }
}
const CONCEPT_NODE_SIZE = 5.8

const POINT_VERTEX = /* glsl */ `
  uniform float uDpr;
  uniform float uSize;
  varying float vAlpha;
  void main() {
    vAlpha = 1.0;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = uSize * uDpr;
  }
`

const POINT_FRAGMENT = /* glsl */ `
  precision mediump float;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - vec2(0.5);
    float mask = smoothstep(0.5, 0.2, length(c));
    if (mask <= 0.001) discard;
    gl_FragColor = vec4(uColor, uOpacity * mask * vAlpha);
  }
`

function useNeuralPointMaterial(color: readonly [number, number, number], size: number, opacity: number) {
  const { gl } = useThree()
  return useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uDpr: { value: gl.getPixelRatio() },
        uSize: { value: size },
        uColor: { value: new THREE.Color(color[0], color[1], color[2]) },
        uOpacity: { value: opacity },
      },
      vertexShader: POINT_VERTEX,
      fragmentShader: POINT_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    })
  }, [gl, color, size, opacity])
}

function NeuralPoints({
  positions,
  color,
  size,
  opacity,
}: {
  positions: Float32Array
  color: readonly [number, number, number]
  size: number
  opacity: number
}) {
  const material = useNeuralPointMaterial(color, size, opacity)
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    return g
  }, [positions])

  return <points geometry={geo} material={material} />
}

function ConceptNodeMarker({
  positions,
  focused,
  dimmed,
}: {
  positions: Float32Array
  focused: boolean
  dimmed: boolean
}) {
  const coreMat = useNeuralPointMaterial(NEURAL_PALETTE.node, CONCEPT_NODE_SIZE, 0.6)
  const glowMat = useNeuralPointMaterial(NEURAL_PALETTE.node, CONCEPT_NODE_SIZE * 2.8, 0.2)
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    return g
  }, [positions])

  useFrame(() => {
    const pulse = focused ? 0.65 + 0.35 * Math.sin(performance.now() * 0.008) : 1
    const dimMul = dimmed && !focused ? BUILDING_TOWARD_DIM_OPACITY : 1
    coreMat.uniforms.uOpacity.value = (focused ? 1 : 0.6) * dimMul
    coreMat.uniforms.uSize.value = CONCEPT_NODE_SIZE * (focused ? 1 + 0.2 * pulse : 1)
    glowMat.uniforms.uOpacity.value = focused ? 0.5 * pulse : dimmed ? 0 : 0.14
    glowMat.uniforms.uSize.value = CONCEPT_NODE_SIZE * (focused ? 3 * pulse : 2.2)
  })

  return (
    <group>
      <points geometry={geo} material={glowMat} />
      <points geometry={geo} material={coreMat} />
    </group>
  )
}

function ConceptLabels({
  nodes,
  brainGroup,
  focusedNodeId,
  cameraMotionRef,
  onToggleNode,
  canvasWrapRef,
  explanationRef,
}: {
  nodes: BrainSceneNode[]
  brainGroup: React.RefObject<THREE.Group | null>
  focusedNodeId: string | null
  cameraMotionRef: React.RefObject<boolean>
  onToggleNode: (id: string) => void
  canvasWrapRef: RefObject<HTMLDivElement | null>
  explanationRef: RefObject<HTMLDivElement | null>
}) {
  const { camera, size } = useThree()
  const spanRefs = useRef<(HTMLButtonElement | null)[]>([])
  const offsets = useRef(nodes.map(() => ({ x: 0, y: 0 })))
  const velocities = useRef(nodes.map(() => ({ x: 0, y: 0 })))
  const targetOffsets = useRef(nodes.map(() => ({ x: 0, y: 0 })))
  const popupPos = useRef({ left: -9999, top: -9999 })
  const popupVel = useRef({ x: 0, y: 0 })
  const prevFocusedId = useRef<string | null>(null)
  const focusedIdRef = useRef<string | null>(null)
  focusedIdRef.current = focusedNodeId
  const lastFocusedIdRef = useRef<string | null>(null)
  const wasHoldingFrozen = useRef(false)
  const frozenScreenPos = useRef<{ x: number; y: number }[] | null>(null)
  const frozenPopupLayout = useRef<{ left: number; top: number } | null>(null)

  const captureFocusLayout = (focusIndex: number) => {
    const canvasBox = canvasWrapRef.current?.getBoundingClientRect()
    if (!canvasBox) return

    const canvasW = canvasWrapRef.current?.clientWidth ?? size.width
    const canvasH = canvasWrapRef.current?.clientHeight ?? size.height
    const protectedRects = getBuildingTowardProtectedRects(canvasWrapRef.current)

    const captured = nodes.map((_, i) => {
      const el = spanRefs.current[i]
      if (!el) return null
      const r = el.getBoundingClientRect()
      return {
        x: r.left + r.width / 2 - canvasBox.left,
        y: r.top + r.height / 2 - canvasBox.top,
      }
    })
    if (!captured.every(Boolean)) return
    frozenScreenPos.current = captured as { x: number; y: number }[]

    const focusEl = spanRefs.current[focusIndex]
    if (!focusEl) return
    const r = focusEl.getBoundingClientRect()
    const labelRect = {
      left: r.left - canvasBox.left,
      top: r.top - canvasBox.top,
      right: r.right - canvasBox.left,
      bottom: r.bottom - canvasBox.top,
    }
    const avoidRects = nodes
      .map((_, j) => {
        if (j === focusIndex) return null
        const el = spanRefs.current[j]
        if (!el) return null
        const lr = el.getBoundingClientRect()
        return {
          left: lr.left - canvasBox.left - 8,
          top: lr.top - canvasBox.top - 8,
          right: lr.right - canvasBox.left + 8,
          bottom: lr.bottom - canvasBox.top + 8,
        }
      })
      .filter((rect): rect is { left: number; top: number; right: number; bottom: number } => rect !== null)

    const layout = computeFocusExplanationLayout(
      labelRect,
      canvasW,
      canvasH,
      protectedRects,
      [
        ...avoidRects,
        {
          left: labelRect.left - 8,
          top: labelRect.top - 8,
          right: labelRect.right + 8,
          bottom: labelRect.bottom + 8,
        },
      ]
    )
    if (layout.visible) {
      frozenPopupLayout.current = { left: layout.left, top: layout.top }
      popupPos.current.left = layout.left
      popupPos.current.top = layout.top
      popupVel.current.x = 0
      popupVel.current.y = 0
    }
  }

  const localAnchors = useMemo(
    () => nodes.map((n) => new THREE.Vector3(...n.labelAnchor)),
    [nodes]
  )
  const worldPos = useMemo(() => new THREE.Vector3(), [])
  const dimmed = focusedNodeId !== null

  const syncOffsetsFromFrozen = () => {
    if (!brainGroup.current || !frozenScreenPos.current) return
    for (let i = 0; i < nodes.length; i++) {
      const frozen = frozenScreenPos.current[i]
      if (!frozen) continue
      worldPos.copy(localAnchors[i]).applyMatrix4(brainGroup.current.matrixWorld)
      const projected = projectAnchorToCanvas(
        worldPos,
        camera,
        canvasWrapRef.current?.clientWidth ?? size.width,
        canvasWrapRef.current?.clientHeight ?? size.height
      )
      if (!projected.visible) continue
      const dx = frozen.x - projected.x
      const dy = frozen.y - projected.y
      offsets.current[i].x = dx
      offsets.current[i].y = dy
      targetOffsets.current[i].x = dx
      targetOffsets.current[i].y = dy
      velocities.current[i].x = 0
      velocities.current[i].y = 0
    }
  }

  const htmlPositionFns = useMemo(
    () =>
      nodes.map((_, i) => (el: THREE.Object3D, cam: THREE.Camera, canvasSize: { width: number; height: number }) => {
        const frozen = frozenScreenPos.current
        const hold = frozen && (focusedIdRef.current || cameraMotionRef.current)
        if (hold && frozen?.[i]) return [frozen[i].x, frozen[i].y] as [number, number]
        return defaultHtmlPosition(el, cam, canvasSize)
      }),
    [nodes.length, cameraMotionRef]
  )

  useFrame((_, delta) => {
    if (!brainGroup.current) return
    const dt = Math.min(delta, 0.05)
    const canvasW = canvasWrapRef.current?.clientWidth ?? size.width
    const canvasH = canvasWrapRef.current?.clientHeight ?? size.height
    const protectedRects = getBuildingTowardProtectedRects(canvasWrapRef.current)
    const canvasBox = canvasWrapRef.current?.getBoundingClientRect()
    const holdFrozen = Boolean(focusedNodeId) || cameraMotionRef.current
    if (focusedNodeId) lastFocusedIdRef.current = focusedNodeId
    const activeFocusId = focusedNodeId ?? lastFocusedIdRef.current

    if (focusedNodeId && focusedNodeId !== prevFocusedId.current) {
      prevFocusedId.current = focusedNodeId
    } else if (!focusedNodeId) {
      prevFocusedId.current = null
    }

    if (holdFrozen) {
      if (!frozenScreenPos.current && canvasBox && focusedNodeId) {
        captureFocusLayout(nodes.findIndex((n) => n.id === focusedNodeId))
      }

      for (let i = 0; i < nodes.length; i++) {
        const el = spanRefs.current[i]
        if (!el) continue
        el.style.transform = 'none'
        applyLabelVisuals(el, activeFocusId === nodes[i].id, holdFrozen && activeFocusId !== nodes[i].id)
      }

      const panel = explanationRef.current
      if (panel && frozenPopupLayout.current) {
        panel.style.transform = `translate3d(${frozenPopupLayout.current.left}px, ${frozenPopupLayout.current.top}px, 0)`
      } else if (panel) {
        panel.style.transform = 'translate3d(-9999px, -9999px, 0)'
      }

      wasHoldingFrozen.current = true
      return
    }

    if (wasHoldingFrozen.current) {
      syncOffsetsFromFrozen()
      frozenScreenPos.current = null
      frozenPopupLayout.current = null
      wasHoldingFrozen.current = false
      lastFocusedIdRef.current = null
    }
    const targetBlend = 1 - Math.pow(0.001, dt * LABEL_TARGET_LERP)

    const projected = nodes.map((_, i) => {
      worldPos.copy(localAnchors[i]).applyMatrix4(brainGroup.current!.matrixWorld)
      return projectAnchorToCanvas(worldPos, camera, canvasW, canvasH)
    })

    const naturalCenters = projected.map((p) =>
      p.visible ? { x: p.x, y: p.y } : { x: canvasW / 2, y: canvasH / 2 }
    )
    const orbitOrigin = { x: canvasW / 2, y: canvasH / 2 }

    const targetCenters = projected.map((p) => {
      if (!p.visible) return { x: canvasW / 2, y: canvasH / 2 }
      return repelLabelFromProtected(p.x, p.y, protectedRects)
    })
    separateLabelBoundingBoxes(targetCenters, {
      radialAnchors: naturalCenters,
      radialOrigin: orbitOrigin,
    })
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < targetCenters.length; i++) {
        const pushed = repelLabelFromProtected(
          targetCenters[i].x,
          targetCenters[i].y,
          protectedRects
        )
        targetCenters[i].x = pushed.x
        targetCenters[i].y = pushed.y
      }
      separateLabelBoundingBoxes(targetCenters, {
        radialAnchors: naturalCenters,
        radialOrigin: orbitOrigin,
      })
    }

    const rawTargets = targetCenters.map((center, i) => {
      if (!projected[i].visible) return { x: 0, y: 0 }
      return {
        x: center.x - projected[i].x,
        y: center.y - projected[i].y,
      }
    })

    for (let i = 0; i < nodes.length; i++) {
      const tgt = targetOffsets.current[i]
      const raw = rawTargets[i]
      tgt.x += (raw.x - tgt.x) * targetBlend
      tgt.y += (raw.y - tgt.y) * targetBlend
    }

    for (let i = 0; i < nodes.length; i++) {
      const o = offsets.current[i]
      const v = velocities.current[i]
      const t = targetOffsets.current[i]
      const ax = (t.x - o.x) * LABEL_SPRING - v.x * LABEL_DAMPING
      const ay = (t.y - o.y) * LABEL_SPRING - v.y * LABEL_DAMPING
      v.x += ax * dt
      v.y += ay * dt
      o.x += v.x * dt
      o.y += v.y * dt
      const el = spanRefs.current[i]
      if (!el) continue
      el.style.transform = `translate(${o.x}px, ${o.y}px)`
      applyLabelVisuals(el, focusedNodeId === nodes[i].id, dimmed && focusedNodeId !== nodes[i].id)
    }

    if (canvasBox) {
      const labelRects: { left: number; top: number; right: number; bottom: number }[] = []
      const labelIndices: number[] = []

      for (let i = 0; i < nodes.length; i++) {
        const el = spanRefs.current[i]
        if (!el) continue
        const r = el.getBoundingClientRect()
        labelRects.push({
          left: r.left - canvasBox.left,
          top: r.top - canvasBox.top,
          right: r.right - canvasBox.left,
          bottom: r.bottom - canvasBox.top,
        })
        labelIndices.push(i)
      }

      if (labelRects.length > 1) {
        const apart = nudgeRectsApart(labelRects)
        for (let k = 0; k < labelIndices.length; k++) {
          const i = labelIndices[k]
          if (Math.abs(apart[k].dx) < 0.5 && Math.abs(apart[k].dy) < 0.5) continue
          targetOffsets.current[i].x += apart[k].dx
          targetOffsets.current[i].y += apart[k].dy
        }
      }

      if (protectedRects.length) {
        for (let i = 0; i < nodes.length; i++) {
          const el = spanRefs.current[i]
          if (!el) continue
          const r = el.getBoundingClientRect()
          const rect = {
            left: r.left - canvasBox.left,
            top: r.top - canvasBox.top,
            right: r.right - canvasBox.left,
            bottom: r.bottom - canvasBox.top,
          }
          const { dx, dy } = nudgeRectFromProtected(rect, protectedRects)
          if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue
          targetOffsets.current[i].x += dx
          targetOffsets.current[i].y += dy
        }
      }
    }

    const panel = explanationRef.current
    if (!panel) return

    panel.style.transform = 'translate3d(-9999px, -9999px, 0)'
  })

  return (
    <>
      {nodes.map((node, i) => (
        <Html
          key={node.id}
          position={node.labelAnchor}
          center
          calculatePosition={htmlPositionFns[i]}
          style={{ pointerEvents: 'none', userSelect: 'none' }}
        >
          <button
            type="button"
            aria-pressed={focusedNodeId === node.id}
            ref={(el) => {
              spanRefs.current[i] = el
            }}
            onClick={(e) => {
              e.stopPropagation()
              if (focusedNodeId !== node.id) {
                captureFocusLayout(i)
              }
              onToggleNode(node.id)
            }}
            style={{
              display: 'block',
              maxWidth: 149,
              textAlign: 'center',
              fontFamily: FONT.mono,
              fontSize: 12,
              fontWeight: 700,
              lineHeight: 1.35,
              letterSpacing: '0.11em',
              textTransform: 'uppercase',
              whiteSpace: 'normal',
              color: colors.accentLight,
              textShadow: LABEL_IDLE_GLOW,
              willChange: 'transform, opacity',
              pointerEvents: 'auto',
              cursor: 'pointer',
              background: 'transparent',
              border: 'none',
              padding: 0,
            }}
          >
            {node.label}
          </button>
        </Html>
      ))}
    </>
  )
}

type GalaxyProps = {
  active: boolean
  reduced: boolean
  focusedNodeId: string | null
  onToggleNode: (id: string) => void
  explanationRef: RefObject<HTMLDivElement | null>
  canvasWrapRef: RefObject<HTMLDivElement | null>
}

function GalaxyBrain({
  active,
  reduced,
  focusedNodeId,
  onToggleNode,
  explanationRef,
  canvasWrapRef,
}: GalaxyProps) {
  const scene = useMemo(() => buildBuildingTowardBrainScene(17), [])
  const groupRef = useRef<THREE.Group>(null)
  const controlsRef = useRef<OrbitControlsImpl>(null)
  const dragging = useRef(false)
  const cameraMotionRef = useRef(false)
  const focusAmount = useRef(0)
  const focusNodeWorld = useRef(new THREE.Vector3())
  const travelFrom = useRef(new THREE.Vector3(0, 0, CAMERA_DISTANCE))
  const prevFocusedId = useRef<string | null>(null)
  const idleTarget = useMemo(() => new THREE.Vector3(0, 0, 0), [])
  const focusEndCamera = useMemo(() => new THREE.Vector3(), [])
  const radial = useMemo(() => new THREE.Vector3(), [])
  const desiredCamera = useMemo(() => new THREE.Vector3(), [])
  const { camera } = useThree()

  const fieldConnGeo = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(scene.fieldConnections, 3))
    return geo
  }, [scene])

  const shellGeo = useMemo(() => {
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(scene.shellLines, 3))
    return geo
  }, [scene])

  const conceptLinkGeo = useMemo(() => {
    const positions: number[] = []
    for (let i = 0; i < scene.nodes.length; i++) {
      const a = scene.nodes[i].position
      const b = scene.nodes[(i + 1) % scene.nodes.length].position
      positions.push(...a, ...b)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    return geo
  }, [scene])

  const conceptPointBuffers = useMemo(
    () =>
      scene.nodes.map((n) => {
        const buf = new Float32Array(3)
        buf[0] = n.position[0]
        buf[1] = n.position[1]
        buf[2] = n.position[2]
        return buf
      }),
    [scene.nodes]
  )

  useFrame((_, delta) => {
    const controls = controlsRef.current
    const group = groupRef.current

    if (group && active && !dragging.current && !reduced && !focusedNodeId) {
      group.rotation.y += delta * IDLE_ROTATION
    }

    if (focusedNodeId !== prevFocusedId.current) {
      if (focusedNodeId) {
        travelFrom.current.copy(camera.position)
        focusAmount.current = 0
      }
      prevFocusedId.current = focusedNodeId
    }

    if (focusedNodeId && group) {
      const node = scene.nodes.find((n) => n.id === focusedNodeId)
      if (node) {
        focusNodeWorld.current.set(node.position[0], node.position[1], node.position[2])
        group.updateMatrixWorld()
        focusNodeWorld.current.applyMatrix4(group.matrixWorld)
      }
    }

    const goal = focusedNodeId ? 1 : 0
    focusAmount.current = THREE.MathUtils.lerp(focusAmount.current, goal, FOCUS_LERP)
    const t = focusAmount.current

    if (controls && group) {
      radial.copy(focusNodeWorld.current)
      if (radial.lengthSq() > 1e-6) radial.normalize()
      else radial.set(0, 0, 1)

      focusEndCamera.copy(focusNodeWorld.current).addScaledVector(radial, FOCUS_APPROACH)
      desiredCamera.copy(travelFrom.current).lerp(focusEndCamera, t)

      const inFocusMotion = focusedNodeId !== null || t > 0.002
      cameraMotionRef.current = inFocusMotion

      if (inFocusMotion && !dragging.current) {
        controls.enabled = false
        controls.enableDamping = false
        controls.enableRotate = false
        controls.minDistance = 0.25
        controls.maxDistance = CAMERA_DISTANCE * 1.5
        controls.target.copy(idleTarget)
        camera.position.copy(desiredCamera)
        controls.object.position.copy(desiredCamera)
        camera.lookAt(controls.target)
      } else {
        controls.enabled = true
        controls.enableDamping = true
        controls.enableRotate = true
        controls.minDistance = CAMERA_DISTANCE * 0.96
        controls.maxDistance = CAMERA_DISTANCE * 1.04
        if (!dragging.current) {
          controls.update()
        }
      }
    }
  })

  return (
    <group ref={groupRef} scale={[1.12, 1, 1]}>
      <NeuralPoints
        positions={scene.haloPositions}
        color={NEURAL_PALETTE.nodeDim}
        size={2.6}
        opacity={0.18}
      />

      <NeuralPoints
        positions={scene.fieldPositions}
        color={NEURAL_PALETTE.nodeMedium}
        size={3.4}
        opacity={0.4}
      />

      <lineSegments geometry={fieldConnGeo}>
        <lineBasicMaterial
          color={new THREE.Color(...NEURAL_PALETTE.shell)}
          transparent
          opacity={0.13}
          depthWrite={false}
        />
      </lineSegments>

      <lineSegments geometry={shellGeo}>
        <lineBasicMaterial
          color={new THREE.Color(...NEURAL_PALETTE.shell)}
          transparent
          opacity={0.08}
          depthWrite={false}
        />
      </lineSegments>

      <lineSegments geometry={conceptLinkGeo}>
        <lineBasicMaterial
          color={new THREE.Color(...NEURAL_PALETTE.filament)}
          transparent
          opacity={0.24}
          depthWrite={false}
        />
      </lineSegments>

      {scene.nodes.map((node, i) => (
        <ConceptNodeMarker
          key={node.id}
          positions={conceptPointBuffers[i]}
          focused={focusedNodeId === node.id}
          dimmed={focusedNodeId !== null}
        />
      ))}

      <ConceptLabels
        nodes={scene.nodes}
        brainGroup={groupRef}
        focusedNodeId={focusedNodeId}
        cameraMotionRef={cameraMotionRef}
        onToggleNode={onToggleNode}
        canvasWrapRef={canvasWrapRef}
        explanationRef={explanationRef}
      />

      <OrbitControls
        ref={controlsRef}
        enablePan={false}
        enableZoom={false}
        target={[0, 0, 0]}
        minDistance={CAMERA_DISTANCE * 0.96}
        maxDistance={CAMERA_DISTANCE * 1.04}
        minPolarAngle={0.25}
        maxPolarAngle={Math.PI - 0.25}
        rotateSpeed={0.38}
        enableDamping
        dampingFactor={0.08}
        onStart={() => {
          dragging.current = true
          document.body.style.cursor = 'grabbing'
        }}
        onEnd={() => {
          dragging.current = false
          document.body.style.cursor = 'auto'
        }}
      />
    </group>
  )
}

type CanvasProps = {
  active: boolean
  reduced: boolean
  focusedNodeId: string | null
  onToggleNode: (id: string) => void
  onClearFocus: () => void
  explanationRef: RefObject<HTMLDivElement | null>
  canvasWrapRef: RefObject<HTMLDivElement | null>
}

export default function BuildingTowardNeuralMap3D({
  active,
  reduced,
  focusedNodeId,
  onToggleNode,
  onClearFocus,
  explanationRef,
  canvasWrapRef,
}: CanvasProps) {
  return (
    <Canvas
      className="home-building-neural-canvas"
      dpr={[1, 1.75]}
      gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
      camera={{ position: [0, 0, CAMERA_DISTANCE], fov: FOV, near: 0.1, far: 20 }}
      style={{ width: '100%', height: '100%', touchAction: 'none', background: 'transparent' }}
      onPointerMissed={() => onClearFocus()}
    >
      <GalaxyBrain
        active={active}
        reduced={reduced}
        focusedNodeId={focusedNodeId}
        onToggleNode={onToggleNode}
        explanationRef={explanationRef}
        canvasWrapRef={canvasWrapRef}
      />
    </Canvas>
  )
}
