import { recomputeVisible } from './graph-cluster-controller'
import { onSelectionChanged } from './graph-discovery-controller'
import type { EvidenceFilter, GraphRuntime } from './graph-types'

/**
 * The runtime is shared mutable state read by the physics loop, the sigma
 * reducers and the overlay canvas — not React state. Every write the component
 * makes goes through one of these, so KnowledgeGraph never assigns to a runtime
 * field itself and each write carries the dependent recompute with it.
 */

export function setRuntimeFilters(
  runtime: GraphRuntime,
  filters: { search: string; contraFilter: boolean; evidenceFilter: EvidenceFilter }
): void {
  runtime.search = filters.search
  runtime.contraFilter = filters.contraFilter
  runtime.evidenceFilter = filters.evidenceFilter
}

export function setRuntimeClusters(
  runtime: GraphRuntime,
  collapsed: Set<string>,
  collapsing: Set<string>
): void {
  runtime.collapsedClusters = collapsed
  runtime.collapsingClusters = collapsing
  recomputeVisible(runtime)
  // A collapse-triggered reroute can change which edges represent the selected
  // node's connections (rerouted to/from a parent), so keep the discovery-moment
  // neighbor/bridge data in sync.
  onSelectionChanged(runtime, runtime.selectedNodeId)
}

export function setRuntimeHighlights(
  runtime: GraphRuntime,
  next: Set<string>,
  now: number
): void {
  const prev = runtime.highlightedIds
  runtime.highlightedIds = next
  if (next.size > 0 && (prev.size === 0 || [...next].some((id) => !prev.has(id)))) {
    runtime.highlightStartTime = now
  }
}

export function setRuntimeSelection(runtime: GraphRuntime, nodeId: string | null): void {
  runtime.selectedNodeId = nodeId
  onSelectionChanged(runtime, nodeId)
}

/** Returns true when an in-flight drag was cancelled and Escape is consumed. */
export function cancelRuntimeDrags(runtime: GraphRuntime): boolean {
  if (!runtime.linkDrag && !runtime.edgeRewire) return false
  runtime.linkDrag = null
  runtime.edgeRewire = null
  return true
}
