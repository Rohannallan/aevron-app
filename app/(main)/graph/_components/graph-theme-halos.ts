import type { GraphRuntime, ThemeHalo } from './graph-types'

/**
 * Cluster (theme) halo centroid/spread computation, throttled recompute +
 * per-frame lerp. Named *theme*-halos deliberately, not *cluster*-halos: see
 * the `ThemeHalo` type doc in graph-types.ts for why "cluster" is ambiguous
 * in this codebase.
 *
 * Recomputing centroid/radius across every visible node, grouped by theme,
 * on every `afterRender` would be wasted work — the shape of a theme's
 * "region of thought" doesn't need to update 60x/sec to read as smooth.
 * `stepThemeHalos` recomputes targets only every `RECOMPUTE_INTERVAL_MS`, but
 * lerps the *drawn* halo toward that target every frame (scaled by
 * `dtScale`, so it stays frame-rate independent like the rest of the physics
 * loop) — smooth following at a fraction of the compute of a per-frame
 * recompute.
 */

const RECOMPUTE_INTERVAL_MS = 500
const RADIUS_PADDING = 60
/** Fraction of the remaining distance to target closed per dtScale unit. */
const LERP_RATE = 0.12

type HaloTarget = {
  x: number
  y: number
  radius: number
  color: string
}

/**
 * Groups visible bodies by `attrs.cluster`; centroid = mean position,
 * radius = max member distance (including that member's own radius) + padding.
 */
export function computeThemeHaloTargets(runtime: GraphRuntime): Map<string, HaloTarget> {
  type Group = { sumX: number; sumY: number; count: number; color: string; memberIds: string[] }
  const groups = new Map<string, Group>()

  for (const id of runtime.visibleNodeIds) {
    if (!runtime.graph.hasNode(id)) continue
    const body = runtime.bodies.get(id)
    if (!body) continue
    const attrs = runtime.graph.getNodeAttributes(id)
    let group = groups.get(attrs.cluster)
    if (!group) {
      group = { sumX: 0, sumY: 0, count: 0, color: attrs.color, memberIds: [] }
      groups.set(attrs.cluster, group)
    }
    group.sumX += body.x
    group.sumY += body.y
    group.count += 1
    group.memberIds.push(id)
  }

  const targets = new Map<string, HaloTarget>()
  for (const [cluster, group] of groups) {
    if (group.count === 0) continue
    const cx = group.sumX / group.count
    const cy = group.sumY / group.count
    let maxDist = 0
    for (const id of group.memberIds) {
      const body = runtime.bodies.get(id)
      if (!body) continue
      const dx = body.x - cx
      const dy = body.y - cy
      const dist = Math.sqrt(dx * dx + dy * dy) + body.radius
      if (dist > maxDist) maxDist = dist
    }
    targets.set(cluster, { x: cx, y: cy, radius: maxDist + RADIUS_PADDING, color: group.color })
  }
  return targets
}

/**
 * Advances halo state one frame: recomputes targets every 500ms (dropping
 * halos for themes with no visible members, adding new ones), then lerps
 * every halo's drawn position/radius toward its current target — every
 * frame, independent of whether a recompute just happened — so following
 * never visibly jumps.
 */
export function stepThemeHalos(runtime: GraphRuntime, nowMs: number, dtScale: number) {
  if (nowMs >= runtime.themeHaloNextRecomputeAt) {
    const targets = computeThemeHaloTargets(runtime)
    const existingByCluster = new Map(runtime.themeHalos.map(h => [h.cluster, h]))
    const next: ThemeHalo[] = []
    for (const [cluster, target] of targets) {
      const existing = existingByCluster.get(cluster)
      if (existing) {
        existing.targetX = target.x
        existing.targetY = target.y
        existing.targetRadius = target.radius
        existing.color = target.color
        next.push(existing)
      } else {
        next.push({
          cluster,
          color: target.color,
          x: target.x,
          y: target.y,
          radius: target.radius,
          targetX: target.x,
          targetY: target.y,
          targetRadius: target.radius,
        })
      }
    }
    runtime.themeHalos = next
    runtime.themeHaloNextRecomputeAt = nowMs + RECOMPUTE_INTERVAL_MS
  }

  const rate = Math.min(1, LERP_RATE * dtScale)
  for (const halo of runtime.themeHalos) {
    halo.x += (halo.targetX - halo.x) * rate
    halo.y += (halo.targetY - halo.y) * rate
    halo.radius += (halo.targetRadius - halo.radius) * rate
  }
}
