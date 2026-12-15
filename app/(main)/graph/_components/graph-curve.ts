/** Shared quadratic used by overlay strokes and edge hover hit-tests. */

export function quadraticControlPoint(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  curvature: number
): { x: number; y: number } {
  const midX = (ax + bx) / 2
  const midY = (ay + by) / 2
  const perpX = -(by - ay)
  const perpY = bx - ax
  const perpLen = Math.sqrt(perpX * perpX + perpY * perpY) || 1
  const dist = Math.sqrt((bx - ax) ** 2 + (by - ay) ** 2)
  return {
    x: midX + (perpX / perpLen) * dist * curvature,
    y: midY + (perpY / perpLen) * dist * curvature,
  }
}

export function quadraticPoint(
  ax: number,
  ay: number,
  cpX: number,
  cpY: number,
  bx: number,
  by: number,
  t: number
): { x: number; y: number } {
  const mt = 1 - t
  return {
    x: mt * mt * ax + 2 * mt * t * cpX + t * t * bx,
    y: mt * mt * ay + 2 * mt * t * cpY + t * t * by,
  }
}

export function quadraticMidpoint(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  curvature: number
): { x: number; y: number } {
  const cp = quadraticControlPoint(ax, ay, bx, by, curvature)
  return quadraticPoint(ax, ay, cp.x, cp.y, bx, by, 0.5)
}

export function distToQuadratic(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  curvature: number
): number {
  const cp = quadraticControlPoint(ax, ay, bx, by, curvature)
  let best = Infinity
  for (let i = 0; i <= 8; i += 1) {
    const p = quadraticPoint(ax, ay, cp.x, cp.y, bx, by, i / 8)
    const d = Math.hypot(px - p.x, py - p.y)
    if (d < best) best = d
  }
  return best
}
