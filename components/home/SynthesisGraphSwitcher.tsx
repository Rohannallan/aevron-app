'use client'

import { Component, type ReactNode } from 'react'
import type { HEdge, HNode } from './synthesis-graph-data'
import type { SynthesisCameraControl, SynthesisGraphRuntime, SynthesisPhase } from './synthesis-graph-runtime'

export type SynthesisGraphMode = 'pending' | '3d' | '2d'

type Props = {
  mode: SynthesisGraphMode
  base: { nodes: HNode[]; edges: HEdge[] }
  runtime: SynthesisGraphRuntime
  reduced: boolean
  phase: SynthesisPhase
  cameraControl: { current: SynthesisCameraControl | null }
  canvas: ReactNode
}

/**
 * Home synthesis uses the 2D canvas engine — a direct port of the product
 * KnowledgeGraph renderer. WebGL is intentionally disabled until it reaches
 * pixel parity with the app graph (edges, labels, interaction).
 */
export default function SynthesisGraphSwitcher({ canvas }: Props) {
  return <>{canvas}</>
}

/** @deprecated WebGL path retained for future parity work; not shown on the home page. */
export class WebGLErrorBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}
