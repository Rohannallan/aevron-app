import type * as THREE from 'three'

/** DOM-aware layout helpers — keep labels and popups out of hero copy. */

export type ScreenRect = {
  left: number
  top: number
  right: number
  bottom: number
}

export const LABEL_W = 149
export const LABEL_H = 86
/** Half-width / vertical extents for SVG fallback label hit boxes (scaled from 12px type). */
export const LABEL_FALLBACK_HALF_W = 75
export const LABEL_FALLBACK_TOP = 43
export const LABEL_FALLBACK_BOTTOM = 5
/** Minimum clearance between any two label bounding boxes (px). */
export const LABEL_BOX_GAP = 14
const PAD = 18
const PROTECTED_MARGIN = 28

function rectsOverlap(a: ScreenRect, b: ScreenRect, pad = PAD) {
  return (
    a.left < b.right + pad &&
    a.right + pad > b.left &&
    a.top < b.bottom + pad &&
    a.bottom + pad > b.top
  )
}

function labelRect(cx: number, cy: number, w = LABEL_W, h = LABEL_H): ScreenRect {
  return {
    left: cx - w / 2,
    top: cy - h / 2,
    right: cx + w / 2,
    bottom: cy + h / 2,
  }
}

/** Read hero copy bounding boxes in canvas-local coordinates. */
export function getBuildingTowardProtectedRects(canvasEl: HTMLElement | null): ScreenRect[] {
  if (!canvasEl) return []
  const stage = canvasEl.closest('.home-building-stage')
  if (!stage) return []

  const canvasBox = canvasEl.getBoundingClientRect()
  const selectors = [
    '.home-building-hero-eyebrow',
    '.home-building-hero-headline',
    '.home-building-hero-cta',
  ]

  const rects: ScreenRect[] = []
  for (const sel of selectors) {
    const el = stage.querySelector(sel)
    if (!el) continue
    const r = el.getBoundingClientRect()
    rects.push({
      left: r.left - canvasBox.left - PROTECTED_MARGIN,
      top: r.top - canvasBox.top - PROTECTED_MARGIN,
      right: r.right - canvasBox.left + PROTECTED_MARGIN,
      bottom: r.bottom - canvasBox.top + PROTECTED_MARGIN,
    })
  }
  return rects
}

/** Push a label center away from protected copy regions. */
export function repelLabelFromProtected(
  cx: number,
  cy: number,
  protectedRects: ScreenRect[],
  labelW = LABEL_W,
  labelH = LABEL_H
): { x: number; y: number } {
  let x = cx
  let y = cy

  for (let pass = 0; pass < 6; pass++) {
    const box = labelRect(x, y, labelW, labelH)
    let moved = false

    for (const zone of protectedRects) {
      if (!rectsOverlap(box, zone)) continue

      const pushLeft = box.right - zone.left + PAD
      const pushRight = zone.right - box.left + PAD
      const pushUp = box.bottom - zone.top + PAD
      const pushDown = zone.bottom - box.top + PAD

      const minPush = Math.min(pushLeft, pushRight, pushUp, pushDown)
      if (minPush === pushLeft) x -= pushLeft
      else if (minPush === pushRight) x += pushRight
      else if (minPush === pushUp) y -= pushUp
      else y += pushDown

      Object.assign(box, labelRect(x, y, labelW, labelH))
      moved = true
    }

    if (!moved) break
  }

  return { x, y }
}

/** Push a box (popup) away from protected copy regions. */
export function repelBoxFromProtected(
  left: number,
  top: number,
  boxW: number,
  boxH: number,
  protectedRects: ScreenRect[]
): { left: number; top: number } {
  let x = left
  let y = top

  for (let pass = 0; pass < 6; pass++) {
    const box: ScreenRect = { left: x, top: y, right: x + boxW, bottom: y + boxH }
    let moved = false

    for (const zone of protectedRects) {
      if (!rectsOverlap(box, zone, 0)) continue

      const pushLeft = box.right - zone.left + PAD
      const pushRight = zone.right - box.left + PAD
      const pushUp = box.bottom - zone.top + PAD
      const pushDown = zone.bottom - box.top + PAD

      const minPush = Math.min(pushLeft, pushRight, pushUp, pushDown)
      if (minPush === pushLeft) x -= pushLeft
      else if (minPush === pushRight) x += pushRight
      else if (minPush === pushUp) y -= pushUp
      else y += pushDown

      moved = true
    }

    if (!moved) break
  }

  return { left: x, top: y }
}

/** Nudge an actual label bounding box away from protected zones; returns pixel delta. */
export function nudgeRectFromProtected(
  rect: ScreenRect,
  protectedRects: ScreenRect[]
): { dx: number; dy: number } {
  let dx = 0
  let dy = 0
  const box = { ...rect }

  for (let pass = 0; pass < 6; pass++) {
    let moved = false
    for (const zone of protectedRects) {
      if (!rectsOverlap(box, zone, 0)) continue

      const pushLeft = box.right - zone.left + PAD
      const pushRight = zone.right - box.left + PAD
      const pushUp = box.bottom - zone.top + PAD
      const pushDown = zone.bottom - box.top + PAD

      const minPush = Math.min(pushLeft, pushRight, pushUp, pushDown)
      if (minPush === pushLeft) {
        dx -= pushLeft
        box.left -= pushLeft
        box.right -= pushLeft
      } else if (minPush === pushRight) {
        dx += pushRight
        box.left += pushRight
        box.right += pushRight
      } else if (minPush === pushUp) {
        dy -= pushUp
        box.top -= pushUp
        box.bottom -= pushUp
      } else {
        dy += pushDown
        box.top += pushDown
        box.bottom += pushDown
      }
      moved = true
    }
    if (!moved) break
  }

  return { dx, dy }
}

export type LabelSeparationOptions = {
  labelW?: number
  labelH?: number
  gap?: number
  passes?: number
  /** Natural anchor positions — used to bias nudges along each label's radial orbit. */
  radialAnchors?: { x: number; y: number }[]
  radialOrigin?: { x: number; y: number }
}

/** Ensure axis-aligned label boxes keep at least `gap` px between edges. */
export function separateLabelBoundingBoxes(
  centers: { x: number; y: number }[],
  options: LabelSeparationOptions = {}
) {
  const {
    labelW = LABEL_W,
    labelH = LABEL_H,
    gap = LABEL_BOX_GAP,
    passes = 12,
    radialAnchors,
    radialOrigin,
  } = options

  const radialDirs =
    radialAnchors && radialOrigin
      ? radialAnchors.map((anchor) => {
          const dx = anchor.x - radialOrigin.x
          const dy = anchor.y - radialOrigin.y
          const len = Math.hypot(dx, dy) || 1
          return { x: dx / len, y: dy / len }
        })
      : null

  for (let pass = 0; pass < passes; pass++) {
    let moved = false

    for (let i = 0; i < centers.length; i++) {
      for (let j = i + 1; j < centers.length; j++) {
        const a = centers[i]
        const b = centers[j]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const overlapX = labelW + gap - Math.abs(dx)
        const overlapY = labelH + gap - Math.abs(dy)
        if (overlapX <= 0 || overlapY <= 0) continue

        moved = true

        if (overlapX < overlapY) {
          const shift = overlapX / 2
          if (dx > 0) {
            a.x -= shift
            b.x += shift
          } else {
            a.x += shift
            b.x -= shift
          }
        } else {
          const shift = overlapY / 2
          if (dy > 0) {
            a.y -= shift
            b.y += shift
          } else {
            a.y += shift
            b.y -= shift
          }
        }

        if (radialDirs) {
          const nudge = Math.min(overlapX, overlapY) * 0.12
          a.x += radialDirs[i].x * nudge
          a.y += radialDirs[i].y * nudge
          b.x += radialDirs[j].x * nudge
          b.y += radialDirs[j].y * nudge
        }
      }
    }

    if (!moved) break
  }
}

/** Push measured DOM label boxes apart; returns per-label pixel deltas. */
export function nudgeRectsApart(rects: ScreenRect[], gap = LABEL_BOX_GAP): { dx: number; dy: number }[] {
  const deltas = rects.map(() => ({ dx: 0, dy: 0 }))

  for (let pass = 0; pass < 8; pass++) {
    let moved = false

    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a: ScreenRect = {
          left: rects[i].left + deltas[i].dx,
          top: rects[i].top + deltas[i].dy,
          right: rects[i].right + deltas[i].dx,
          bottom: rects[i].bottom + deltas[i].dy,
        }
        const b: ScreenRect = {
          left: rects[j].left + deltas[j].dx,
          top: rects[j].top + deltas[j].dy,
          right: rects[j].right + deltas[j].dx,
          bottom: rects[j].bottom + deltas[j].dy,
        }

        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left) + gap
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) + gap
        if (overlapX <= 0 || overlapY <= 0) continue

        moved = true

        if (overlapX < overlapY) {
          const shift = overlapX / 2
          if (a.left + a.right <= b.left + b.right) {
            deltas[i].dx -= shift
            deltas[j].dx += shift
          } else {
            deltas[i].dx += shift
            deltas[j].dx -= shift
          }
        } else {
          const shift = overlapY / 2
          if (a.top + a.bottom <= b.top + b.bottom) {
            deltas[i].dy -= shift
            deltas[j].dy += shift
          } else {
            deltas[i].dy += shift
            deltas[j].dy -= shift
          }
        }
      }
    }

    if (!moved) break
  }

  return deltas
}

export function projectAnchorToCanvas(
  world: THREE.Vector3,
  camera: THREE.Camera,
  canvasW: number,
  canvasH: number
): { x: number; y: number; visible: boolean } {
  const v = world.clone().project(camera)
  if (v.z < -1 || v.z > 1) return { x: 0, y: 0, visible: false }
  return {
    x: (v.x * 0.5 + 0.5) * canvasW,
    y: (-v.y * 0.5 + 0.5) * canvasH,
    visible: true,
  }
}
