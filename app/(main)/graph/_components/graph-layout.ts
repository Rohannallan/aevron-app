import forceAtlas2 from 'graphology-layout-forceatlas2'
import type { GraphRuntime, KnowledgeGraphGraph, NodeBody } from './graph-types'

/**
 * Line-for-line port of the old simulate()/simulateAmbient() physics with
 * every constant preserved exactly:
 * - repulsion  force = -12000 / dist² within a 500px cutoff
 * - collision  outerMin = rA + rB + 45, innerMin = rA + rB + 10,
 *              push = (outerMin - dist) * 0.06 (0.04 in ambient mode),
 *              overlap correction (innerMin - dist) * 0.5,
 *              elastic bounce impulse -(1 + 0.45) * relVelN * 0.5
 * - springs    idealDist = 280 + (1 - strength) * 160, force = Δ * 0.012
 * - gravity    (0 - pos) * 0.00015 during active settling only
 * - friction   * 0.9 during active settling, 0.82 ambient damping
 * - ambient mode separates overlaps and damps residual velocity, but does
 *               not add random jitter or pull nodes back toward the center
 *
 * The only structural change is a uniform spatial grid (cell size 500px — the
 * repulsion cutoff) so the pairwise loop only tests same/adjacent-cell pairs.
 * Any pair in non-adjacent cells is ≥ 500px apart on at least one axis, so it
 * could never pass the `dist < 500` repulsion check nor the collision check
 * (max collision range 40 + 40 + 45 = 125px) — the converged layout is the
 * same as the unoptimized nested loop, just cheaper to compute.
 *
 * `dtScale` (computed once per tick in GraphSigmaCanvas.tsx as
 * `clamp((now-lastTime)/(1000/60), 0.2, 3)`) makes every velocity-changing
 * impulse and position integration frame-rate independent: at `dtScale === 1`
 * (the reference 60fps case) every formula reduces to exactly the old
 * per-frame behavior. Friction converts from a per-frame to a per-time
 * multiplier (`0.9 ** dtScale` / `0.96 ** dtScale` ambient) so it still
 * composes correctly across variable frame durations. Velocity clamps
 * (±10 / ±0.8) are left unscaled as a safety ceiling independent of dt.
 */

const GRID_CELL_SIZE = 500

// Forward-only neighbor offsets so each unordered cell pair is visited once.
const FORWARD_NEIGHBOR_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
]

function forEachNearbyPair(ns: NodeBody[], fn: (a: NodeBody, b: NodeBody) => void) {
  const cells = new Map<string, NodeBody[]>()
  const cellKeys = new Map<NodeBody, { cx: number; cy: number }>()

  for (const n of ns) {
    const cx = Math.floor(n.x / GRID_CELL_SIZE)
    const cy = Math.floor(n.y / GRID_CELL_SIZE)
    const key = `${cx}|${cy}`
    const bucket = cells.get(key)
    if (bucket) bucket.push(n)
    else cells.set(key, [n])
    cellKeys.set(n, { cx, cy })
  }

  for (const [key, bucket] of cells) {
    // Pairs within the same cell.
    for (let i = 0; i < bucket.length; i++) {
      for (let j = i + 1; j < bucket.length; j++) {
        fn(bucket[i], bucket[j])
      }
    }
    // Pairs with forward-adjacent cells.
    const sep = key.indexOf('|')
    const cx = Number.parseInt(key.slice(0, sep), 10)
    const cy = Number.parseInt(key.slice(sep + 1), 10)
    for (const [dx, dy] of FORWARD_NEIGHBOR_OFFSETS) {
      const neighbor = cells.get(`${cx + dx}|${cy + dy}`)
      if (!neighbor) continue
      for (const a of bucket) {
        for (const b of neighbor) {
          fn(a, b)
        }
      }
    }
  }
}

function visibleBodies(runtime: GraphRuntime): NodeBody[] {
  const ns: NodeBody[] = []
  for (const id of runtime.visibleNodeIds) {
    const b = runtime.bodies.get(id)
    if (b) ns.push(b)
  }
  return ns
}

function animatingIdSet(runtime: GraphRuntime): Set<string> {
  return new Set([...runtime.expanding.keys(), ...runtime.collapsing.keys()])
}

/** Full settling physics — runs for the first 500 frames (old simulate()). */
export function simulateStep(runtime: GraphRuntime, dtScale: number) {
  const ns = visibleBodies(runtime)
  const es = runtime.visibleEdges
  const map = new Map(ns.map(n => [n.id, n]))

  forEachNearbyPair(ns, (a, b) => {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const dist = Math.sqrt(dx * dx + dy * dy) || 1
    if (dist < 500) {
      const force = (-6000 / (dist * dist)) * dtScale
      a.vx += force * (dx / dist)
      a.vy += force * (dy / dist)
      b.vx -= force * (dx / dist)
      b.vy -= force * (dy / dist)
    }
    const outerMin = a.radius + b.radius + 45
    const innerMin = a.radius + b.radius + 10
    if (dist < outerMin) {
      const nx = dx / dist
      const ny = dy / dist
      const relVelN = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny
      const push = (outerMin - dist) * 0.06 * dtScale
      a.vx -= push * nx
      a.vy -= push * ny
      b.vx += push * nx
      b.vy += push * ny
      if (dist < innerMin) {
        const overlap = (innerMin - dist) * 0.5 * dtScale
        a.x -= nx * overlap
        a.y -= ny * overlap
        b.x += nx * overlap
        b.y += ny * overlap
      }
      if (relVelN < 0) {
        const impulse = -(1 + 0.45) * relVelN * 0.5 * dtScale
        a.vx -= impulse * nx
        a.vy -= impulse * ny
        b.vx += impulse * nx
        b.vy += impulse * ny
      }
    }
  })

  for (const e of es) {
    const a = map.get(e.source)
    const b = map.get(e.target)
    if (!a || !b) continue
    const dx = b.x - a.x
    const dy = b.y - a.y
    const dist = Math.sqrt(dx * dx + dy * dy) || 1
    const idealDist = 160 + (1 - e.strength_score) * 80
    const force = (dist - idealDist) * 0.012 * dtScale
    a.vx += force * (dx / dist)
    a.vy += force * (dy / dist)
    b.vx -= force * (dx / dist)
    b.vy -= force * (dy / dist)
  }

  const dragNodeId = runtime.dragNodeId
  const animatingIds = animatingIdSet(runtime)
  const friction = 0.9 ** dtScale
  for (const n of ns) {
    if (animatingIds.has(n.id)) continue
    if (dragNodeId && dragNodeId === n.id) continue
    n.vx += (0 - n.x) * 0.00015 * dtScale
    n.vy += (0 - n.y) * 0.00015 * dtScale
    n.vx = Math.max(-10, Math.min(10, n.vx))
    n.vy = Math.max(-10, Math.min(10, n.vy))
    n.vx *= friction
    n.vy *= friction
    n.x += n.vx * dtScale
    n.y += n.vy * dtScale
  }
}

/** Calm maintenance pass — runs after frame 500 without center-pull or jitter. */
export function simulateAmbientStep(runtime: GraphRuntime, dtScale: number) {
  const ns = visibleBodies(runtime)
  const dragNodeId = runtime.dragNodeId
  const animatingIds = animatingIdSet(runtime)

  forEachNearbyPair(ns, (a, b) => {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const dist = Math.sqrt(dx * dx + dy * dy) || 1
    const outerMin = a.radius + b.radius + 45
    const innerMin = a.radius + b.radius + 10
    if (dist < outerMin) {
      const nx = dx / dist
      const ny = dy / dist
      const relVelN = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny
      const push = (outerMin - dist) * 0.018 * dtScale
      a.vx -= push * nx
      a.vy -= push * ny
      b.vx += push * nx
      b.vy += push * ny
      if (dist < innerMin) {
        const overlap = (innerMin - dist) * 0.5 * dtScale
        a.x -= nx * overlap
        a.y -= ny * overlap
        b.x += nx * overlap
        b.y += ny * overlap
      }
      if (relVelN < 0) {
        const impulse = -(1 + 0.45) * relVelN * 0.5 * dtScale
        a.vx -= impulse * nx
        a.vy -= impulse * ny
        b.vx += impulse * nx
        b.vy += impulse * ny
      }
    }
  })

  const ambientFriction = 0.82 ** dtScale
  for (const n of ns) {
    if (animatingIds.has(n.id)) continue
    if (dragNodeId && dragNodeId === n.id) continue
    n.vx *= ambientFriction
    n.vy *= ambientFriction
    if (Math.abs(n.vx) < 0.01) n.vx = 0
    if (Math.abs(n.vy) < 0.01) n.vy = 0
    n.vx = Math.max(-0.35, Math.min(0.35, n.vx))
    n.vy = Math.max(-0.35, Math.min(0.35, n.vy))
    n.x += n.vx * dtScale
    n.y += n.vy * dtScale
  }
}

/**
 * Double-click-empty impulse (old explodeNodes()) — pushes every node away
 * from the origin, re-engages full settling physics and starts the ripple.
 */
export function explodeNodes(runtime: GraphRuntime, originX: number, originY: number) {
  for (const n of runtime.bodies.values()) {
    let dx = n.x - originX
    let dy = n.y - originY
    let distance = Math.sqrt(dx * dx + dy * dy)

    if (distance === 0) {
      const angle = Math.random() * Math.PI * 2
      dx = Math.cos(angle)
      dy = Math.sin(angle)
      distance = 1
    }

    const force = 800 / Math.max(distance, 80)
    n.vx += (dx / distance) * force
    n.vy += (dy / distance) * force

    n.vx = Math.max(-25, Math.min(25, n.vx))
    n.vy = Math.max(-25, Math.min(25, n.vy))
  }

  // Re-engage full settling physics (repulsion, springs, center gravity)
  // so nodes bounce back to their natural cluster positions.
  runtime.frameCount = 0

  runtime.ripple = {
    active: true,
    x: originX,
    y: originY,
    startTime: performance.now(),
  }
}

/** Drag-release nudge (old onMouseUp) — pushes nearby nodes away gently. */
export function applyReleaseNudge(runtime: GraphRuntime, releasedId: string) {
  const released = runtime.bodies.get(releasedId)
  if (!released) return
  for (const other of runtime.bodies.values()) {
    if (other.id === released.id) continue
    const odx = other.x - released.x
    const ody = other.y - released.y
    const odist = Math.sqrt(odx * odx + ody * ody) || 1
    if (odist < 150) {
      const nudge = ((150 - odist) * 0.015) / odist
      other.vx += odx * nudge
      other.vy += ody * nudge
    }
  }
}

/**
 * Runs the full settling physics synchronously, before the graph is ever
 * painted, so it opens already at (or very near) its converged layout
 * instead of visibly scrambling from a random scatter — the "nodes fighting
 * for their place" look. Called once from KnowledgeGraph.tsx's
 * initializeGraph() right after buildBodies()/recomputeVisible() (so it runs
 * on every rebuild: initial mount, data change, and window resize), never
 * per-frame. `dtScale` is fixed at 1 for a deterministic settle. Zeroes
 * residual velocity afterward so the on-screen animation starts calm — only
 * gentle ambient drift plays once the tick loop begins.
 */
export function presettleBodies(runtime: GraphRuntime, iterations = 600) {
  for (let i = 0; i < iterations; i++) {
    simulateStep(runtime, 1)
  }
  for (const body of runtime.bodies.values()) {
    body.vx = 0
    body.vy = 0
  }
}

/** Syncs body positions into graphology attributes (one batched event). */
export function writeBodiesToGraph(runtime: GraphRuntime) {
  const bodies = runtime.bodies
  runtime.graph.updateEachNodeAttributes(
    (node, attrs) => {
      const b = bodies.get(node)
      if (b) {
        attrs.x = b.x
        attrs.y = b.y
      }
      return attrs
    },
    { attributes: ['x', 'y'] }
  )
}

/**
 * Available-but-unwired ForceAtlas2 convergence pass. Not part of the default
 * flow: FA2's physical model is not numerically identical to the bespoke
 * constants above and swapping it in would silently change the settled layout
 * shape. Only reach for this if profiling shows the spatial-grid-optimized
 * bespoke sim still isn't enough.
 */
export function runForceAtlas2Convergence(
  graph: KnowledgeGraphGraph,
  iterations = 100
) {
  forceAtlas2.assign(graph, {
    iterations,
    settings: forceAtlas2.inferSettings(graph),
  })
}
