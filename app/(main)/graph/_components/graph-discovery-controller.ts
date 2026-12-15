import { easeInOutCubic } from './graph-cluster-controller'
import type { DiscoveryStyleInputs } from './graph-edge-style'
import type { GraphRuntime } from './graph-types'

/**
 * Click "discovery moment" state machine — mirrors `graph-cluster-controller.ts`'s
 * shape (pure functions over `GraphRuntime`). `onSelectionChanged` runs once
 * per selection change (not per frame): it stamps `selectionStartTime`, sorts
 * the selected node's visible edges by strength descending to assign each a
 * staggered reveal delay, and finds the "hidden bridge" — the strongest
 * cross-cluster edge touching the selected node.
 *
 * The per-frame eased progress helpers (`computeDiscoveryT`/
 * `computeBridgePulse`/`computeEdgeRevealT`) and `computeFocusedNodeIds` are
 * consumed by `graph-edge-style.ts`'s `applySelectionFocus` and
 * `graph-node-style.ts`'s selection factor — but only via plain data threaded
 * in as `DiscoveryStyleInputs` (see `buildDiscoveryStyleInputs` below), never
 * via a direct import from this module into `graph-edge-style.ts`. That's
 * deliberate: this module imports `easeInOutCubic` from
 * `graph-cluster-controller.ts`, which itself imports `isFamilyRelationship`
 * from `graph-edge-style.ts` — if `graph-edge-style.ts` imported back from
 * here the module graph would cycle.
 */

const FADE_DURATION_MS = 350
const STAGGER_MS_PER_RANK = 20
const STAGGER_CAP_MS = 180
const EDGE_REVEAL_DURATION_MS = 250
const BRIDGE_PULSE_START_MS = 700
const BRIDGE_PULSE_END_MS = 1200

/**
 * Recomputes discovery state for a new selection (or clears it when
 * deselecting). Called once per selection change from KnowledgeGraph.tsx's
 * existing selection-sync effect, and again after `recomputeVisible(runtime)`
 * in the cluster-collapse effect so a collapse-triggered reroute keeps
 * neighbor/bridge data in sync.
 */
export function onSelectionChanged(runtime: GraphRuntime, selectedNodeId: string | null) {
  runtime.selectionStartTime = performance.now()
  runtime.discoveryEdgeDelays = new Map()
  runtime.bridgeEdgeKey = null

  if (!selectedNodeId) return

  const connected = runtime.visibleEdges.filter(
    e => e.source === selectedNodeId || e.target === selectedNodeId
  )

  const sorted = [...connected].sort(
    (a, b) => (b.strength_score ?? 0) - (a.strength_score ?? 0)
  )
  sorted.forEach((edge, rank) => {
    runtime.discoveryEdgeDelays.set(
      edge.key,
      Math.min(STAGGER_CAP_MS, rank * STAGGER_MS_PER_RANK)
    )
  })

  let bestBridgeKey: string | null = null
  let bestBridgeStrength = -Infinity
  for (const edge of connected) {
    if (!runtime.graph.hasNode(edge.source) || !runtime.graph.hasNode(edge.target)) continue
    const sourceCluster = runtime.graph.getNodeAttributes(edge.source).cluster
    const targetCluster = runtime.graph.getNodeAttributes(edge.target).cluster
    if (sourceCluster === targetCluster) continue
    const strength = edge.strength_score ?? 0
    if (strength > bestBridgeStrength) {
      bestBridgeStrength = strength
      bestBridgeKey = edge.key
    }
  }
  runtime.bridgeEdgeKey = bestBridgeKey
}

/** Eased 0..1 progress of the ~350ms selection fade/brighten (1 when settled or no selection). */
export function computeDiscoveryT(runtime: GraphRuntime, nowMs: number): number {
  if (!runtime.selectedNodeId) return 1
  const elapsed = nowMs - runtime.selectionStartTime
  const t = Math.max(0, Math.min(1, elapsed / FADE_DURATION_MS))
  return easeInOutCubic(t)
}

/** Eased 0..1 pulse envelope for the bridge edge, active ~700-1200ms after selection. */
export function computeBridgePulse(runtime: GraphRuntime, nowMs: number): number {
  if (!runtime.selectedNodeId || !runtime.bridgeEdgeKey) return 0
  const elapsed = nowMs - runtime.selectionStartTime
  if (elapsed < BRIDGE_PULSE_START_MS || elapsed > BRIDGE_PULSE_END_MS) return 0
  const span = BRIDGE_PULSE_END_MS - BRIDGE_PULSE_START_MS
  const t = (elapsed - BRIDGE_PULSE_START_MS) / span
  const triangle = t < 0.5 ? t * 2 : (1 - t) * 2
  return easeInOutCubic(triangle)
}

/** Per-edge staggered reveal progress (0..1, eased), honoring each edge's stagger delay. */
export function computeEdgeRevealT(
  runtime: GraphRuntime,
  edgeKey: string,
  nowMs: number
): number {
  const elapsed = nowMs - runtime.selectionStartTime
  const delay = runtime.discoveryEdgeDelays.get(edgeKey) ?? 0
  const t = Math.max(0, Math.min(1, (elapsed - delay) / EDGE_REVEAL_DURATION_MS))
  return easeInOutCubic(t)
}

/** Selected node id + its immediate visible neighbors (empty when nothing selected). */
export function computeFocusedNodeIds(runtime: GraphRuntime): Set<string> {
  const ids = new Set<string>()
  const sel = runtime.selectedNodeId
  if (!sel) return ids
  ids.add(sel)
  for (const key of runtime.discoveryEdgeDelays.keys()) {
    const re = runtime.visibleEdgeByKey.get(key)
    if (!re) continue
    ids.add(re.source)
    ids.add(re.target)
  }
  return ids
}

/**
 * Bundles the per-frame discovery inputs `graph-edge-style.ts`'s
 * `buildEdgeStyleContext` needs, as plain data (see the module-cycle note in
 * this file's header comment for why it isn't imported there directly).
 */
export function buildDiscoveryStyleInputs(
  runtime: GraphRuntime,
  nowMs: number
): DiscoveryStyleInputs {
  return {
    discoveryT: computeDiscoveryT(runtime, nowMs),
    bridgePulse: computeBridgePulse(runtime, nowMs),
    bridgeEdgeKey: runtime.bridgeEdgeKey,
    edgeRevealT: (edgeKey: string) => computeEdgeRevealT(runtime, edgeKey, nowMs),
    focusedNodeIds: computeFocusedNodeIds(runtime),
  }
}
