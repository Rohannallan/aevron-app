import type { MutableRefObject, Dispatch, SetStateAction } from 'react'
import type { HEdge, HNode } from './synthesis-graph-data'

export type SynthesisPhase = 'pre' | 'connecting' | 'insight' | 'revised'

export type SynthesisTooltip = {
  x: number
  y: number
  text: string
  meta: string
} | null

export type SynthesisGraphRuntime = {
  phaseRef: MutableRefObject<SynthesisPhase>
  reducedRef: MutableRefObject<boolean>
  captureRef: MutableRefObject<string>
  scrollProgressRef: MutableRefObject<number>
  clusterDrawStartRef: MutableRefObject<number | null>
  capturedDrawStartRef: MutableRefObject<number | null>
  pulseStartRef: MutableRefObject<number | null>
  submitRef: MutableRefObject<(() => void) | null>
  setTooltip: Dispatch<SetStateAction<SynthesisTooltip>>
}

export type SynthesisCameraControl = {
  zoomBy: (factor: number) => void
  reset: () => void
}

export type GraphInput = { nodes: HNode[]; edges: HEdge[] }
