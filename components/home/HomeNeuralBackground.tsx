'use client'

import { Component, type ReactNode, useEffect, useState } from 'react'
import dynamic from 'next/dynamic'
import { useReducedMotion } from './useReducedMotion'
import HomeNeuralBackgroundCanvas from './HomeNeuralBackgroundCanvas'

/**
 * Ambient neural background entry point.
 *
 * Renders the WebGL depth-field version when motion is allowed and WebGL is
 * available; otherwise falls back to the original 2D canvas. The 3D module is
 * dynamically imported (ssr: false) so three.js never runs on the server, and
 * an error boundary guarantees we drop back to the 2D field if WebGL fails at
 * runtime. The fallback is visually interchangeable with the 3D field at rest.
 */
const HomeNeuralBackground3D = dynamic(() => import('./HomeNeuralBackground3D'), {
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
    console.error('[home] 3D neural background failed, using 2D fallback:', error)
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

type Mode = 'pending' | '3d' | '2d'

export default function HomeNeuralBackground() {
  const reducedMotion = useReducedMotion()
  const [mode, setMode] = useState<Mode>('pending')

  useEffect(() => {
    if (reducedMotion) {
      setMode('2d')
      return
    }
    setMode(detectWebGL() ? '3d' : '2d')
  }, [reducedMotion])

  if (mode === 'pending') return null
  if (mode === '2d') return <HomeNeuralBackgroundCanvas />

  return (
    <WebGLErrorBoundary fallback={<HomeNeuralBackgroundCanvas />}>
      <HomeNeuralBackground3D />
    </WebGLErrorBoundary>
  )
}
