'use client'

import { forwardRef } from 'react'
import { colors } from '@/lib/design-tokens'
import { BUILDING_TOWARD_EXPLANATIONS, FONT } from './constants'
import { buildBuildingTowardBrainScene } from './building-toward-neural-graph'

const sceneNodes = buildBuildingTowardBrainScene(17).nodes

type Props = {
  focusedNodeId: string | null
}

/** Canvas-layer explanation popup — sits below hero copy (z-index 1). */
const BuildingTowardFocusExplanation = forwardRef<HTMLDivElement, Props>(
  function BuildingTowardFocusExplanation({ focusedNodeId }, ref) {
    const node = focusedNodeId ? sceneNodes.find((n) => n.id === focusedNodeId) : null
    const text = node
      ? BUILDING_TOWARD_EXPLANATIONS[node.label as keyof typeof BUILDING_TOWARD_EXPLANATIONS]
      : null

    return (
      <div
        ref={ref}
        role="note"
        aria-live="polite"
        aria-hidden={!text}
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: 248,
          padding: '12px 14px',
          borderRadius: 10,
          background: 'rgba(12, 12, 20, 0.92)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          boxShadow: '0 12px 32px rgba(0, 0, 0, 0.45)',
          fontFamily: FONT.inter,
          fontSize: 12.5,
          lineHeight: 1.55,
          color: colors.body,
          pointerEvents: 'none',
          opacity: text ? 1 : 0,
          visibility: text ? 'visible' : 'hidden',
          transition: 'opacity 280ms ease, visibility 280ms ease',
          transform: 'translate3d(-9999px, -9999px, 0)',
          willChange: 'transform',
          zIndex: 2,
        }}
      >
        {text}
      </div>
    )
  }
)

export default BuildingTowardFocusExplanation
