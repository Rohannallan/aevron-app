import type { GraphRuntime, KnowledgeGraphGraph } from './graph-types'

export function deterministicNodePosition(id: string): { x: number; y: number } {
  let hash = 2166136261
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  const seed = hash >>> 0
  const angle = (seed % 65536) / 65536 * Math.PI * 2
  const radius = 80 + ((seed >>> 16) % 320)
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius }
}

/** Reconcile data while retaining the graph object, bodies, and camera frame. */
export function reconcileGraphData(runtime: GraphRuntime, incoming: KnowledgeGraphGraph): void {
  const graph = runtime.graph
  for (const id of graph.nodes()) {
    if (incoming.hasNode(id)) continue
    graph.dropNode(id)
    runtime.bodies.delete(id)
    runtime.expanding.delete(id)
    runtime.collapsing.delete(id)
    runtime.collapsedClusters.delete(id)
    runtime.collapsingClusters.delete(id)
    if (runtime.dragNodeId === id) runtime.dragNodeId = null
    if (runtime.selectedNodeId === id) runtime.selectedNodeId = null
    if (runtime.hoveredNodeId === id) runtime.hoveredNodeId = null
  }
  const previousBodies = new Map(runtime.bodies)
  incoming.forEachNode((id, attributes) => {
    const existing = runtime.bodies.get(id)
    let position = existing ?? deterministicNodePosition(id)
    if (!existing) {
      const neighbors = incoming.neighbors(id).map((neighbor) => previousBodies.get(neighbor)).filter((body) => body != null)
      if (neighbors.length > 0) {
        const offset = deterministicNodePosition(id)
        position = {
          x: neighbors.reduce((sum, body) => sum + body.x, 0) / neighbors.length + offset.x,
          y: neighbors.reduce((sum, body) => sum + body.y, 0) / neighbors.length + offset.y,
        }
      }
    }
    const nextAttributes = { ...attributes, x: position.x, y: position.y }
    if (graph.hasNode(id)) graph.replaceNodeAttributes(id, nextAttributes)
    else graph.addNode(id, nextAttributes)
    runtime.bodies.set(id, { id, x: position.x, y: position.y,
      vx: existing?.vx ?? 0, vy: existing?.vy ?? 0, radius: attributes.radius })
  })
  for (const key of graph.edges()) {
    if (!incoming.hasEdge(key) || graph.source(key) !== incoming.source(key) || graph.target(key) !== incoming.target(key)) {
      graph.dropEdge(key)
    }
  }
  incoming.forEachEdge((key, attributes, source, target) => {
    if (graph.hasEdge(key)) graph.replaceEdgeAttributes(key, attributes)
    else graph.addEdgeWithKey(key, source, target, attributes)
  })
}
