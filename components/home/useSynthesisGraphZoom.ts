'use client'

import { useEffect, type RefObject } from 'react'

/** Scroll progress at which the cluster connection sequence begins. */
export const SYNTH_ZOOM_SEQUENCE_THRESHOLD = 0.62

const AMBIENT_SCALE = 0.4
const FOCUS_SCALE = 1.28

/**
 * Maps the graph stage's viewport position to a 0–1 zoom progress.
 * Ramps up as the stage enters from below, peaks when centered, and returns
 * to 0 once the stage has scrolled past (no persistent focus after exit).
 */
export function computeSynthesisGraphZoomProgress(rect: DOMRect, vh: number): number {
  if (rect.bottom <= 0 || rect.top >= vh) return 0

  const graphCenter = rect.top + rect.height * 0.45
  const viewportCenter = vh * 0.5

  if (graphCenter >= viewportCenter) {
    const enterStart = vh * 0.94
    const enterEnd = viewportCenter
    if (enterStart <= enterEnd) return 1
    const t = (enterStart - graphCenter) / (enterStart - enterEnd)
    return Math.max(0, Math.min(1, t))
  }

  const exitStart = viewportCenter
  const exitEnd = -rect.height * 0.32
  const span = exitEnd - exitStart
  if (span === 0) return 0
  const t = (graphCenter - exitStart) / span
  return Math.max(0, 1 - Math.min(1, t))
}

export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

export type SynthesisCameraTarget = {
  scale: number
  x: number
  y: number
}

/** Interpolate from a wide ambient framing to a cluster-focused framing. */
export function synthesisCameraTarget(
  progress: number,
  viewW: number,
  viewH: number,
  clusterX: number,
  clusterY: number
): SynthesisCameraTarget {
  const t = easeOutCubic(Math.max(0, Math.min(1, progress)))
  const scale = AMBIENT_SCALE + (FOCUS_SCALE - AMBIENT_SCALE) * t

  const ambientX = viewW / 2
  const ambientY = viewH / 2
  const focusX = viewW / 2 - clusterX * scale
  const focusY = viewH / 2 - clusterY * scale

  return {
    scale,
    x: ambientX + (focusX - ambientX) * t,
    y: ambientY + (focusY - ambientY) * t,
  }
}

type Args = {
  graphRef: RefObject<HTMLElement | null>
  backdropRef: RefObject<HTMLElement | null>
  scrollProgressRef: React.MutableRefObject<number>
  playedRef: React.MutableRefObject<boolean>
  reduced: boolean
  onSequenceThreshold: () => void
}

/**
 * Scroll listener scoped to the synthesis graph stage only. Writes progress into
 * a ref (no React re-renders) and fades the local backdrop mask. Does not alter
 * page scroll or any section outside the graph wrap.
 */
export function useSynthesisGraphZoom({
  graphRef,
  backdropRef,
  scrollProgressRef,
  playedRef,
  reduced,
  onSequenceThreshold,
}: Args) {
  useEffect(() => {
    const graph = graphRef.current
    if (!graph) return

    if (reduced) {
      scrollProgressRef.current = 1
      if (backdropRef.current) backdropRef.current.style.opacity = '1'
      return
    }

    let raf = 0
    let queued = false

    const compute = () => {
      queued = false
      const el = graphRef.current
      if (!el) return

      const rect = el.getBoundingClientRect()
      const vh = window.innerHeight
      const p = computeSynthesisGraphZoomProgress(rect, vh)
      scrollProgressRef.current = p

      const backdrop = backdropRef.current
      if (backdrop) backdrop.style.opacity = (0.25 + 0.75 * p).toFixed(3)

      if (!playedRef.current && p >= SYNTH_ZOOM_SEQUENCE_THRESHOLD) {
        playedRef.current = true
        onSequenceThreshold()
      }
    }

    const onScroll = () => {
      if (queued) return
      queued = true
      raf = requestAnimationFrame(compute)
    }

    compute()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll, { passive: true })

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [graphRef, backdropRef, scrollProgressRef, playedRef, reduced, onSequenceThreshold])
}
