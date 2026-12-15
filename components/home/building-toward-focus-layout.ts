import type { ScreenRect } from './building-toward-label-layout'
import { repelBoxFromProtected } from './building-toward-label-layout'

/** Screen-space placement for the Building Toward explanation popup. */

export type FocusScreenLayout = {
  left: number
  top: number
  visible: boolean
}

const BOX_W = 248
const BOX_H = 168
const GAP = 18
const EDGE_MARGIN = 14

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v))
}

function boxFromLt(left: number, top: number): ScreenRect {
  return { left, top, right: left + BOX_W, bottom: top + BOX_H }
}

function overlaps(a: ScreenRect, b: ScreenRect, pad = 0) {
  return (
    a.left < b.right + pad &&
    a.right + pad > b.left &&
    a.top < b.bottom + pad &&
    a.bottom + pad > b.top
  )
}

function scorePlacement(
  left: number,
  top: number,
  protectedRects: ScreenRect[],
  avoidRects: ScreenRect[]
) {
  const box = boxFromLt(left, top)
  let score = 0
  for (const zone of protectedRects) {
    if (overlaps(box, zone)) score += 10_000
  }
  for (const zone of avoidRects) {
    if (overlaps(box, zone, 6)) score += 800
  }
  const cx = (box.left + box.right) / 2
  const cy = (box.top + box.bottom) / 2
  const edgeDist = Math.min(cx, cy, BOX_W - cx, BOX_H - cy)
  score += Math.max(0, 80 - edgeDist)
  return score
}

function clampPlacement(left: number, top: number, canvasW: number, canvasH: number) {
  return {
    left: clamp(left, EDGE_MARGIN, canvasW - BOX_W - EDGE_MARGIN),
    top: clamp(top, EDGE_MARGIN, canvasH - BOX_H - EDGE_MARGIN),
  }
}

/** Place the popup near the focused label, avoiding hero copy and other labels. */
export function computeFocusExplanationLayout(
  labelRect: ScreenRect,
  canvasW: number,
  canvasH: number,
  protectedRects: ScreenRect[] = [],
  avoidRects: ScreenRect[] = []
): FocusScreenLayout {
  if (canvasW <= 0 || canvasH <= 0) return { left: 0, top: 0, visible: false }

  const anchorX = (labelRect.left + labelRect.right) / 2
  const anchorY = (labelRect.top + labelRect.bottom) / 2

  const candidates = [
  { left: anchorX - BOX_W / 2, top: labelRect.bottom + GAP },
  { left: anchorX - BOX_W / 2, top: labelRect.top - BOX_H - GAP },
  { left: labelRect.right + GAP, top: anchorY - BOX_H / 2 },
  { left: labelRect.left - BOX_W - GAP, top: anchorY - BOX_H / 2 },
  ]

  let best = { left: candidates[0].left, top: candidates[0].top, score: Infinity }

  for (const candidate of candidates) {
    let { left, top } = clampPlacement(candidate.left, candidate.top, canvasW, canvasH)
    if (protectedRects.length) {
      const repelled = repelBoxFromProtected(left, top, BOX_W, BOX_H, protectedRects)
      left = repelled.left
      top = repelled.top
      ;({ left, top } = clampPlacement(left, top, canvasW, canvasH))
    }
    const score = scorePlacement(left, top, protectedRects, avoidRects)
    if (score < best.score) best = { left, top, score }
  }

  return { left: best.left, top: best.top, visible: true }
}

export { projectAnchorToCanvas as projectWorldToCanvas } from './building-toward-label-layout'
