'use client'

import { useEffect, useRef, useState } from 'react'
import { colors } from '@/lib/design-tokens'
import { FONT, BUILDING_TOWARD_DIM_OPACITY, BUILDING_TOWARD_ELEMENTS } from './constants'
import { HOME_NEURAL_RGB, neuralRgba } from './building-toward-neural-graph'
import { computeFocusExplanationLayout } from './building-toward-focus-layout'
import {
  getBuildingTowardProtectedRects,
  LABEL_FALLBACK_BOTTOM,
  LABEL_FALLBACK_HALF_W,
  LABEL_FALLBACK_TOP,
  repelLabelFromProtected,
  separateLabelBoundingBoxes,
} from './building-toward-label-layout'

type Props = {
  shown: boolean
  focusedNodeId: string | null
  onToggleNode: (id: string) => void
  onClearFocus: () => void
  explanationRef: React.RefObject<HTMLDivElement | null>
  canvasWrapRef: React.RefObject<HTMLDivElement | null>
}

const FOCUS_SCALE = 1.22
const FOCUS_TRANSITION_MS = 620
/** SVG font size scaled from 3.6 @ 9.5px → 12px. */
const LABEL_FONT_SIZE_SVG = (3.6 * 12) / 9.5

/** Static fallback — mirrors 3D focus: brain zooms under fixed labels. */
export default function BuildingTowardNeuralMapFallback({
  shown,
  focusedNodeId,
  onToggleNode,
  onClearFocus,
  explanationRef,
  canvasWrapRef,
}: Props) {
  const [labelOffsets, setLabelOffsets] = useState<{ x: number; y: number }[]>(() =>
    BUILDING_TOWARD_ELEMENTS.map(() => ({ x: 0, y: 0 }))
  )
  const prevFocusedId = useRef<string | null>(null)
  const labelOffsetsRef = useRef(labelOffsets)
  labelOffsetsRef.current = labelOffsets
  const frozenLabelOffsets = useRef<{ x: number; y: number }[] | null>(null)
  const frozenPopupLayout = useRef<{ left: number; top: number } | null>(null)
  const focusMotionRef = useRef(false)
  const lastFocusedIdRef = useRef<string | null>(null)
  const pulseStart = useRef(0)
  const [, setPulseFrame] = useState(0)

  const nodes = BUILDING_TOWARD_ELEMENTS.map((label, i) => {
    const angle = (-90 + i * 60) * (Math.PI / 180)
    return {
      id: `n${i}`,
      label,
      cx: 50 + Math.cos(angle) * 30,
      cy: 46 + Math.sin(angle) * 30,
    }
  })

  const holdFrozen = Boolean(focusedNodeId) || focusMotionRef.current
  if (focusedNodeId) lastFocusedIdRef.current = focusedNodeId
  const activeFocusId = focusedNodeId ?? lastFocusedIdRef.current
  const displayOffsets = holdFrozen && frozenLabelOffsets.current ? frozenLabelOffsets.current : labelOffsets

  const captureFocusLayout = (nodeIndex: number) => {
    const wrap = canvasWrapRef.current
    if (!wrap) return
    const w = wrap.clientWidth
    const h = wrap.clientHeight
    if (w <= 0 || h <= 0) return

    frozenLabelOffsets.current = labelOffsetsRef.current.map((o) => ({ ...o }))
    const node = nodes[nodeIndex]
    const offset = frozenLabelOffsets.current[nodeIndex] ?? { x: 0, y: 0 }
    const anchorX = ((node.cx + offset.x) / 100) * w
    const anchorY = ((node.cy + 10 + offset.y) / 92) * h
    const labelRect = {
      left: anchorX - LABEL_FALLBACK_HALF_W,
      top: anchorY - LABEL_FALLBACK_TOP,
      right: anchorX + LABEL_FALLBACK_HALF_W,
      bottom: anchorY + LABEL_FALLBACK_BOTTOM,
    }
    const avoidRects = nodes
      .map((n, j) => {
        if (j === nodeIndex) return null
        const o = frozenLabelOffsets.current?.[j] ?? { x: 0, y: 0 }
        const cx = ((n.cx + o.x) / 100) * w
        const cy = ((n.cy + 10 + o.y) / 92) * h
        return {
          left: cx - LABEL_FALLBACK_HALF_W,
          top: cy - LABEL_FALLBACK_TOP,
          right: cx + LABEL_FALLBACK_HALF_W,
          bottom: cy + LABEL_FALLBACK_BOTTOM,
        }
      })
      .filter((rect): rect is { left: number; top: number; right: number; bottom: number } => rect !== null)

    const layout = computeFocusExplanationLayout(
      labelRect,
      w,
      h,
      getBuildingTowardProtectedRects(wrap),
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
    }
  }

  useEffect(() => {
    if (focusedNodeId) {
      focusMotionRef.current = true
      pulseStart.current = performance.now()
      let raf = 0
      const tick = () => {
        setPulseFrame((f) => f + 1)
        raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
      return () => cancelAnimationFrame(raf)
    }

    if (!lastFocusedIdRef.current) return

    focusMotionRef.current = true
    const timer = window.setTimeout(() => {
      focusMotionRef.current = false
      frozenLabelOffsets.current = null
      frozenPopupLayout.current = null
      lastFocusedIdRef.current = null
      setPulseFrame((f) => f + 1)
    }, FOCUS_TRANSITION_MS)

    return () => window.clearTimeout(timer)
  }, [focusedNodeId])

  const focused = nodes.find((n) => n.id === focusedNodeId)
  const pulse =
    activeFocusId && pulseStart.current
      ? 0.65 + 0.35 * Math.sin((performance.now() - pulseStart.current) * 0.008)
      : 1
  const focusTransform = focused
    ? `translate(${focused.cx} ${focused.cy}) scale(${FOCUS_SCALE}) translate(${-focused.cx} ${-focused.cy})`
    : undefined

  useEffect(() => {
    const wrap = canvasWrapRef.current
    if (!wrap) return

    const layoutLabels = () => {
      if (focusedNodeId || focusMotionRef.current) return
      const w = wrap.clientWidth
      const h = wrap.clientHeight
      if (w <= 0 || h <= 0) return

      const protectedRects = getBuildingTowardProtectedRects(wrap)
      const orbitOrigin = { x: w / 2, y: h / 2 }
      const centers = nodes.map((n) => ({
        x: (n.cx / 100) * w,
        y: ((n.cy + 10) / 92) * h,
      }))
      const naturalCenters = centers.map((c) => ({ ...c }))
      const repelled = centers.map((c) => repelLabelFromProtected(c.x, c.y, protectedRects))
      separateLabelBoundingBoxes(repelled, {
        radialAnchors: naturalCenters,
        radialOrigin: orbitOrigin,
      })
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 0; i < repelled.length; i++) {
          const pushed = repelLabelFromProtected(repelled[i].x, repelled[i].y, protectedRects)
          repelled[i].x = pushed.x
          repelled[i].y = pushed.y
        }
        separateLabelBoundingBoxes(repelled, {
          radialAnchors: naturalCenters,
          radialOrigin: orbitOrigin,
        })
      }
      setLabelOffsets(
        repelled.map((c, i) => ({
          x: ((c.x - centers[i].x) / w) * 100,
          y: ((c.y - centers[i].y) / h) * 92,
        }))
      )
    }

    layoutLabels()
    const ro = new ResizeObserver(layoutLabels)
    ro.observe(wrap)
    return () => ro.disconnect()
  }, [nodes, canvasWrapRef, focusedNodeId])

  useEffect(() => {
    const panel = explanationRef.current
    if (!panel) return

    if (!focusedNodeId && !focusMotionRef.current) {
      panel.style.transform = 'translate3d(-9999px, -9999px, 0)'
      prevFocusedId.current = null
      return
    }

    if (frozenPopupLayout.current) {
      panel.style.transform = `translate3d(${frozenPopupLayout.current.left}px, ${frozenPopupLayout.current.top}px, 0)`
    }

    prevFocusedId.current = focusedNodeId
  }, [focusedNodeId, explanationRef, pulse])

  const dimmed = Boolean(activeFocusId)

  return (
    <svg
      viewBox="0 0 100 92"
      style={{ width: '100%', height: '100%', overflow: 'visible', cursor: 'grab' }}
      onClick={() => onClearFocus()}
    >
      <defs>
        <filter id="building-toward-label-idle-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feDropShadow dx="0" dy="0" stdDeviation="0.45" floodColor="rgba(196, 181, 253, 0.55)" />
          <feDropShadow dx="0" dy="0" stdDeviation="0.9" floodColor="rgba(139, 92, 246, 0.35)" />
        </filter>
        <filter id="building-toward-label-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feDropShadow dx="0" dy="0" stdDeviation="1.2" floodColor="rgba(165, 145, 255, 0.65)" />
          <feDropShadow dx="0" dy="0" stdDeviation="2.4" floodColor="rgba(139, 92, 246, 0.35)" />
        </filter>
      </defs>

      <g style={{ transition: `transform ${FOCUS_TRANSITION_MS}ms ease` }} transform={focusTransform}>
        <ellipse
          cx={50}
          cy={46}
          rx={38}
          ry={28}
          fill={neuralRgba(HOME_NEURAL_RGB.lineFar, shown ? 0.04 : 0.02)}
          stroke={neuralRgba(HOME_NEURAL_RGB.lineFar, 0.12)}
          strokeWidth={0.5}
        />
        {nodes.map((n, i) => {
          const next = nodes[(i + 1) % nodes.length]
          const isFocused = activeFocusId === n.id
          const isDimmed = dimmed && !isFocused
          return (
            <line
              key={`l${i}`}
              x1={n.cx}
              y1={n.cy}
              x2={next.cx}
              y2={next.cy}
              stroke={neuralRgba(
                HOME_NEURAL_RGB.lineNear,
                (shown ? 0.24 : 0.11) * (isDimmed ? BUILDING_TOWARD_DIM_OPACITY : 1)
              )}
              strokeWidth={0.5}
            />
          )
        })}
        {nodes.map((n) => {
          const isFocused = activeFocusId === n.id
          const isDimmed = dimmed && !isFocused
          const nodeAlpha = isFocused ? 0.95 : (shown ? 0.5 : 0.25) * (isDimmed ? BUILDING_TOWARD_DIM_OPACITY : 1)
          const radius = isFocused ? 4 * pulse : 3.2
          const glowRadius = isFocused ? 7 * pulse : isDimmed ? 0 : 4.5

          return (
            <g key={`m${n.id}`} pointerEvents="none">
              {(isFocused || (!isDimmed && glowRadius > 0)) && (
                <circle
                  cx={n.cx}
                  cy={n.cy}
                  r={glowRadius}
                  fill={neuralRgba(
                    HOME_NEURAL_RGB.nodeMedium,
                    isFocused ? 0.4 * pulse : 0.16
                  )}
                />
              )}
              <circle cx={n.cx} cy={n.cy} r={radius} fill={neuralRgba(HOME_NEURAL_RGB.nodeMedium, nodeAlpha)} />
            </g>
          )
        })}
      </g>

      {nodes.map((n, i) => {
        const offset = displayOffsets[i] ?? { x: 0, y: 0 }
        const isFocused = activeFocusId === n.id
        const isDimmed = dimmed && !isFocused
        const labelOpacity = isFocused
          ? 1
          : isDimmed
            ? BUILDING_TOWARD_DIM_OPACITY
            : shown
              ? 1
              : 0.35
        const labelFilter = isFocused
          ? 'url(#building-toward-label-glow)'
          : isDimmed
            ? undefined
            : 'url(#building-toward-label-idle-glow)'

        return (
          <text
            key={n.id}
            x={n.cx + offset.x}
            y={n.cy + 10 + offset.y}
            textAnchor="middle"
            fill={
              isFocused
                ? 'rgba(255, 255, 255, 0.98)'
                : isDimmed
                  ? colors.foregroundMuted
                  : colors.accentLight
            }
            opacity={labelOpacity}
            fontSize={LABEL_FONT_SIZE_SVG}
            fontFamily={FONT.mono}
            fontWeight={700}
            letterSpacing="0.08em"
            style={{
              cursor: 'pointer',
              textTransform: 'uppercase',
              transition: 'opacity 220ms ease, fill 220ms ease, filter 220ms ease',
              filter: labelFilter,
            }}
            aria-pressed={isFocused}
            onClick={(e) => {
              e.stopPropagation()
              if (focusedNodeId !== n.id) {
                captureFocusLayout(i)
              }
              onToggleNode(n.id)
            }}
          >
            {n.label}
          </text>
        )
      })}
    </svg>
  )
}
