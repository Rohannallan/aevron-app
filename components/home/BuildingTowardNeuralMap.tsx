'use client'

import { Component, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { colors } from '@/lib/design-tokens'
import { FONT } from './constants'
import { useReducedMotion } from './useReducedMotion'
import BuildingTowardNeuralMapFallback from './BuildingTowardNeuralMapFallback'
import BuildingTowardFocusExplanation from './BuildingTowardFocusExplanation'

const BuildingTowardNeuralMap3D = dynamic(() => import('./BuildingTowardNeuralMap3D'), {
  ssr: false,
})

class WebGLErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error('[home] building-toward brain scene failed, using fallback:', error)
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

function detectWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext('webgl2') || canvas.getContext('webgl'))
    )
  } catch {
    return false
  }
}

type Mode = 'pending' | '3d' | 'fallback'

type Props = {
  active: boolean
}

/** Neural galaxy on the dedicated stage surface — drag to rotate. */
export default function BuildingTowardNeuralMap({ active }: Props) {
  const reducedMotion = useReducedMotion()
  const [mode, setMode] = useState<Mode>('pending')
  const [hint, setHint] = useState('Drag to explore')
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null)
  const explanationRef = useRef<HTMLDivElement>(null)
  const canvasWrapRef = useRef<HTMLDivElement>(null)

  const toggleNode = useCallback((id: string) => {
    setFocusedNodeId((prev) => (prev === id ? null : id))
  }, [])

  const clearFocus = useCallback(() => {
    setFocusedNodeId(null)
  }, [])

  useEffect(() => {
    if (!focusedNodeId) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      clearFocus()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [focusedNodeId, clearFocus])

  useEffect(() => {
    if (reducedMotion) {
      setMode('fallback')
      setHint('Six dimensions of your thinking model')
      return
    }
    setMode(detectWebGL() ? '3d' : 'fallback')
  }, [reducedMotion])

  const fallback = (
    <BuildingTowardNeuralMapFallback
      shown={active}
      focusedNodeId={focusedNodeId}
      onToggleNode={toggleNode}
      onClearFocus={clearFocus}
      explanationRef={explanationRef}
      canvasWrapRef={canvasWrapRef}
    />
  )

  return (
    <div className="home-building-neural-map">
      <div className="home-building-neural-map__surface home-stage-vignette-mask" aria-hidden />
      <div
        ref={canvasWrapRef}
        className="home-building-neural-map__canvas home-stage-vignette-mask"
        style={{
          opacity: active ? 1 : 0.35,
          transition: 'opacity 800ms ease',
        }}
      >
        {mode === 'pending' ? null : mode === 'fallback' ? (
          fallback
        ) : (
          <WebGLErrorBoundary fallback={fallback}>
            <BuildingTowardNeuralMap3D
              active={active}
              reduced={reducedMotion}
              focusedNodeId={focusedNodeId}
              onToggleNode={toggleNode}
              onClearFocus={clearFocus}
              explanationRef={explanationRef}
              canvasWrapRef={canvasWrapRef}
            />
          </WebGLErrorBoundary>
        )}
        <BuildingTowardFocusExplanation ref={explanationRef} focusedNodeId={focusedNodeId} />
      </div>

      {hint && mode !== 'fallback' && !focusedNodeId && (
        <p className="home-building-neural-map__hint">{hint}</p>
      )}

      <style>{`
        .home-building-neural-map {
          position: absolute;
          inset: 0;
          z-index: 1;
          pointer-events: none;
        }
        .home-building-neural-map__surface {
          position: absolute;
          inset: 0;
          z-index: 0;
          pointer-events: none;
          background-color: ${colors.background};
        }
        .home-building-neural-map__canvas {
          position: absolute;
          inset: 0;
          z-index: 1;
          pointer-events: auto;
        }
        .home-building-neural-map__hint {
          z-index: 2;
          position: absolute;
          left: 0;
          right: 0;
          bottom: clamp(8px, 1vh, 12px);
          margin: 0;
          text-align: center;
          font-family: ${FONT.mono};
          font-size: 12px;
          letter-spacing: 0.1em;
          text-transform: uppercase;
          color: rgba(232, 232, 242, 0.85);
          pointer-events: none;
        }
      `}</style>
    </div>
  )
}
