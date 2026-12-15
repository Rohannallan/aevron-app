import type { HEdge, HNode } from './synthesis-graph-data'

type Pin = { nodeId: string | null }

/** Matches KnowledgeGraph.tsx simulate / simulateAmbient constants. */
const REPULSE_RANGE = 500
const REPULSE_FORCE = 12000
const SEPARATION_PAD = 45
const IDEAL_DIST_BASE = 280
const IDEAL_DIST_SPREAD = 160
const SPRING = 0.012
const CENTER_PULL = 0.00015

/** Full settling physics — ported from SynthesisDemo / KnowledgeGraph. */
export function simulateGraph(nodes: HNode[], edges: HEdge[], nodeMap: Map<string, HNode>, pin: Pin) {
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]
      const b = nodes[j]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const dist = Math.sqrt(dx * dx + dy * dy) || 1
      if (dist < REPULSE_RANGE) {
        const force = -REPULSE_FORCE / (dist * dist)
        a.vx += force * (dx / dist)
        a.vy += force * (dy / dist)
        b.vx -= force * (dx / dist)
        b.vy -= force * (dy / dist)
      }
      const outerMin = a.radius + b.radius + SEPARATION_PAD
      const innerMin = a.radius + b.radius + 10
      if (dist < outerMin) {
        const nx = dx / dist
        const ny = dy / dist
        const relVelN = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny
        const push = (outerMin - dist) * 0.06
        a.vx -= push * nx
        a.vy -= push * ny
        b.vx += push * nx
        b.vy += push * ny
        if (dist < innerMin) {
          const overlap = (innerMin - dist) * 0.5
          a.x -= nx * overlap
          a.y -= ny * overlap
          b.x += nx * overlap
          b.y += ny * overlap
        }
        if (relVelN < 0) {
          const impulse = -(1 + 0.45) * relVelN * 0.5
          a.vx -= impulse * nx
          a.vy -= impulse * ny
          b.vx += impulse * nx
          b.vy += impulse * ny
        }
      }
    }
  }
  for (const e of edges) {
    const a = nodeMap.get(e.source)
    const b = nodeMap.get(e.target)
    if (!a || !b) continue
    const dx = b.x - a.x
    const dy = b.y - a.y
    const dist = Math.sqrt(dx * dx + dy * dy) || 1
    const idealDist = IDEAL_DIST_BASE + (1 - e.strength) * IDEAL_DIST_SPREAD
    const force = (dist - idealDist) * SPRING
    a.vx += force * (dx / dist)
    a.vy += force * (dy / dist)
    b.vx -= force * (dx / dist)
    b.vy -= force * (dy / dist)
  }
  for (const n of nodes) {
    if (pin.nodeId && pin.nodeId === n.id) continue
    n.vx += (0 - n.x) * CENTER_PULL
    n.vy += (0 - n.y) * CENTER_PULL
    n.vx = Math.max(-10, Math.min(10, n.vx))
    n.vy = Math.max(-10, Math.min(10, n.vy))
    n.vx *= 0.9
    n.vy *= 0.9
    n.x += n.vx
    n.y += n.vy
  }
}

/** Ambient drift after initial settle. */
export function simulateGraphAmbient(nodes: HNode[], pin: Pin) {
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i]
      const b = nodes[j]
      const dx = b.x - a.x
      const dy = b.y - a.y
      const dist = Math.sqrt(dx * dx + dy * dy) || 1
      const outerMin = a.radius + b.radius + SEPARATION_PAD
      const innerMin = a.radius + b.radius + 10
      if (dist < outerMin) {
        const nx = dx / dist
        const ny = dy / dist
        const relVelN = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny
        const push = (outerMin - dist) * 0.04
        a.vx -= push * nx
        a.vy -= push * ny
        b.vx += push * nx
        b.vy += push * ny
        if (dist < innerMin) {
          const overlap = (innerMin - dist) * 0.5
          a.x -= nx * overlap
          a.y -= ny * overlap
          b.x += nx * overlap
          b.y += ny * overlap
        }
        if (relVelN < 0) {
          const impulse = -(1 + 0.45) * relVelN * 0.5
          a.vx -= impulse * nx
          a.vy -= impulse * ny
          b.vx += impulse * nx
          b.vy += impulse * ny
        }
      }
    }
  }
  for (const n of nodes) {
    if (pin.nodeId && pin.nodeId === n.id) continue
    n.vx += (Math.random() - 0.5) * 0.012
    n.vy += (Math.random() - 0.5) * 0.012
    n.vx += (0 - n.x) * 0.000015
    n.vy += (0 - n.y) * 0.000015
    n.vx *= 0.96
    n.vy *= 0.96
    n.vx = Math.max(-0.8, Math.min(0.8, n.vx))
    n.vy = Math.max(-0.8, Math.min(0.8, n.vy))
    n.x += n.vx
    n.y += n.vy
  }
}
