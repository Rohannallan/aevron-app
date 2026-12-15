import type { GraphRuntime } from './graph-types'
import type { GraphLayoutSync } from '@/lib/graph/layout-sync'

export function applySavedPositions(runtime: GraphRuntime, layout: GraphLayoutSync) {
  for (const item of layout.snapshot?.items ?? []) {
    if (item.key === 'camera' || layout.hasPending(item.key) || runtime.dragNodeId === item.key) continue
    const body = runtime.bodies.get(item.key)
    if (body) { body.x = item.x; body.y = item.y; body.vx = 0; body.vy = 0 }
  }
  layout.forEachPendingPosition((key, position) => {
    const body = runtime.bodies.get(key)
    if (body && runtime.dragNodeId !== key) { body.x = position.x; body.y = position.y; body.vx = 0; body.vy = 0 }
  })
}

/** Rendering settings are commands to an imperative renderer, not React prop writes. */
export function configureGraphRuntime(runtime: GraphRuntime, patch: Partial<Pick<GraphRuntime,
  'selectedNodeId' | 'contraFilter' | 'evidenceFilter'>>) {
  Object.assign(runtime, patch)
}
