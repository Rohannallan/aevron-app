import type React from 'react'
import { isFamilyRelationship } from './graph-edge-style'
import type {
  GraphRuntime,
  KnowledgeGraphGraph,
  RenderEdge,
} from './graph-types'

/**
 * Parent/child cluster drill-down state machine — a verbatim port of the old
 * collapsed/collapsing logic with the exact same constants and timings:
 * - orbit expand at parent.radius + 120, children evenly spaced by angle
 * - 600ms easeInOutCubic expand / 500ms easeInOutCubic collapse
 * - 520ms collapse-cleanup timeout keeping collapsingClusters visible
 *   mid-animation
 * - post-expand random velocity kick (Math.random() - 0.5) * 0.5 per axis
 * - edge rerouting from collapsed children to their parent, with family
 *   edges (parent-child / child-parent / sibling) excluded from rerouting
 */

export function easeInOutCubic(t: number): number {
  return t < 0.5
    ? 4 * t * t * t
    : 1 - Math.pow(-2 * t + 2, 3) / 2
}

/** Port of the old `visibleNodes` memo predicate. */
export function computeVisibleNodeIds(
  graph: KnowledgeGraphGraph,
  collapsedClusters: Set<string>,
  collapsingClusters: Set<string>
): Set<string> {
  const visible = new Set<string>()
  graph.forEachNode((id, attrs) => {
    if (!attrs.is_child) {
      visible.add(id)
      return
    }
    if (!attrs.parent_idea_id) {
      visible.add(id)
      return
    }
    if (collapsingClusters.has(attrs.parent_idea_id)) {
      visible.add(id)
      return
    }
    if (!collapsedClusters.has(attrs.parent_idea_id)) {
      visible.add(id)
    }
  })
  return visible
}

/**
 * Port of the old `visibleEdges` memo: reroutes non-family edges touching a
 * collapsed child so they originate/terminate at the parent instead, drops
 * family edges touching collapsed children, then dedupes keeping the
 * strongest edge per (pair, relationship_type, contradiction) key.
 */
export function computeVisibleEdges(
  graph: KnowledgeGraphGraph,
  collapsedClusters: Set<string>,
  visibleNodeIds: Set<string>
): RenderEdge[] {
  type OriginalEdge = {
    id: string
    source: string
    target: string
    strength_score: number
    contradiction: boolean
    relationship_type: string | null
    curvature: number
    originalIndex: number
    strengthTier: RenderEdge['strengthTier']
  }

  const originals: OriginalEdge[] = []
  graph.forEachEdge((key, attrs, source, target) => {
    if (attrs.virtual) return
    originals.push({
      id: key,
      source,
      target,
      strength_score: attrs.strength_score,
      contradiction: attrs.contradiction,
      relationship_type: attrs.relationship_type,
      curvature: attrs.curvature,
      originalIndex: attrs.originalIndex,
      strengthTier: attrs.strengthTier,
    })
  })
  originals.sort((a, b) => a.originalIndex - b.originalIndex)

  const rerouted: RenderEdge[] = []
  for (const e of originals) {
    const isFamilyEdge = isFamilyRelationship(e.relationship_type)
    const sourceAttrs = graph.hasNode(e.source) ? graph.getNodeAttributes(e.source) : undefined
    const targetAttrs = graph.hasNode(e.target) ? graph.getNodeAttributes(e.target) : undefined

    if (isFamilyEdge) {
      const sourceCollapsed =
        !!sourceAttrs?.is_child &&
        !!sourceAttrs.parent_idea_id &&
        collapsedClusters.has(sourceAttrs.parent_idea_id)
      const targetCollapsed =
        !!targetAttrs?.is_child &&
        !!targetAttrs.parent_idea_id &&
        collapsedClusters.has(targetAttrs.parent_idea_id)
      if (sourceCollapsed || targetCollapsed) continue
      if (!visibleNodeIds.has(e.source) || !visibleNodeIds.has(e.target)) continue
      rerouted.push({
        key: e.id,
        originalId: e.id,
        source: e.source,
        target: e.target,
        strength_score: e.strength_score,
        contradiction: e.contradiction,
        relationship_type: e.relationship_type,
        curvature: e.curvature,
        rerouted: false,
        strengthTier: e.strengthTier,
        source_thread_id: sourceAttrs?.thread_id ?? null,
        target_thread_id: targetAttrs?.thread_id ?? null,
      })
      continue
    }

    let source = e.source
    let target = e.target

    if (
      sourceAttrs?.is_child &&
      sourceAttrs.parent_idea_id &&
      collapsedClusters.has(sourceAttrs.parent_idea_id)
    ) {
      source = sourceAttrs.parent_idea_id
    }
    if (
      targetAttrs?.is_child &&
      targetAttrs.parent_idea_id &&
      collapsedClusters.has(targetAttrs.parent_idea_id)
    ) {
      target = targetAttrs.parent_idea_id
    }

    if (!visibleNodeIds.has(source) || !visibleNodeIds.has(target)) continue
    if (source === target) continue

    const visSource = graph.hasNode(source) ? graph.getNodeAttributes(source) : undefined
    const visTarget = graph.hasNode(target) ? graph.getNodeAttributes(target) : undefined
    rerouted.push({
      key: e.id,
      originalId: e.id,
      source,
      target,
      strength_score: e.strength_score,
      contradiction: e.contradiction,
      relationship_type: e.relationship_type,
      curvature: e.curvature,
      rerouted: source !== e.source || target !== e.target,
      strengthTier: e.strengthTier,
      source_thread_id: visSource?.thread_id ?? null,
      target_thread_id: visTarget?.thread_id ?? null,
    })
  }

  const deduped = new Map<string, RenderEdge>()
  for (const e of rerouted) {
    const a = e.source < e.target ? e.source : e.target
    const b = e.source < e.target ? e.target : e.source
    const key = `${a}::${b}::${e.relationship_type ?? ''}::${e.contradiction ? '1' : '0'}`
    const prev = deduped.get(key)
    if (!prev || (e.strength_score ?? 0) > (prev.strength_score ?? 0)) {
      deduped.set(key, e)
    }
  }
  return [...deduped.values()]
}

/**
 * Makes the graphology graph contain a real edge for every rerouted render
 * edge (WebGL can only draw edges that exist in the graph). Virtual edges are
 * only added/dropped here — when collapsedClusters changes — never per frame.
 * Mutates each rerouted RenderEdge's `key` to point at its virtual edge.
 */
export function reconcileVirtualEdges(
  graph: KnowledgeGraphGraph,
  visibleEdges: RenderEdge[]
) {
  const staleVirtualKeys: string[] = []
  graph.forEachEdge((key, attrs) => {
    if (attrs.virtual) staleVirtualKeys.push(key)
  })
  for (const key of staleVirtualKeys) graph.dropEdge(key)

  for (const re of visibleEdges) {
    if (!re.rerouted) {
      re.key = re.originalId
      continue
    }
    const key = `virtual:${re.originalId}`
    const attrs = graph.getEdgeAttributes(re.originalId)
    graph.addEdgeWithKey(key, re.source, re.target, {
      ...attrs,
      virtual: true,
    })
    re.key = key
  }
}

/** Recomputes visibility + reroutes and syncs the virtual edges. */
export function recomputeVisible(runtime: GraphRuntime) {
  runtime.visibleNodeIds = computeVisibleNodeIds(
    runtime.graph,
    runtime.collapsedClusters,
    runtime.collapsingClusters
  )
  runtime.visibleEdges = computeVisibleEdges(
    runtime.graph,
    runtime.collapsedClusters,
    runtime.visibleNodeIds
  )
  reconcileVirtualEdges(runtime.graph, runtime.visibleEdges)
  runtime.visibleEdgeByKey = new Map(runtime.visibleEdges.map(e => [e.key, e]))
}

function childIdsOf(graph: KnowledgeGraphGraph, parentId: string): string[] {
  const children: string[] = []
  graph.forEachNode((id, attrs) => {
    if (attrs.parent_idea_id === parentId) children.push(id)
  })
  return children
}

/**
 * Double-click-parent handler — a verbatim port of the old onDblClick cluster
 * branch, including the 520ms cleanup timeout and the animation records.
 */
export function toggleParentCluster(
  runtime: GraphRuntime,
  nodeId: string,
  setCollapsedClusters: React.Dispatch<React.SetStateAction<Set<string>>>,
  setCollapsingClusters: React.Dispatch<React.SetStateAction<Set<string>>>
) {
  setCollapsedClusters(prev => {
    const next = new Set(prev)
    if (next.has(nodeId)) {
      const parentBody = runtime.bodies.get(nodeId)
      if (parentBody) {
        const children = childIdsOf(runtime.graph, nodeId)
        const angleStep = (Math.PI * 2) / children.length
        children.forEach((childId, i) => {
          const child = runtime.bodies.get(childId)
          if (!child) return
          const angle = i * angleStep
          const orbitRadius = parentBody.radius + 120
          const targetX = parentBody.x + Math.cos(angle) * orbitRadius
          const targetY = parentBody.y + Math.sin(angle) * orbitRadius
          child.x = parentBody.x
          child.y = parentBody.y
          child.vx = 0
          child.vy = 0
          runtime.expanding.set(childId, {
            startX: parentBody.x,
            startY: parentBody.y,
            targetX,
            targetY,
            startTime: performance.now(),
            duration: 600,
          })
        })
      }
      next.delete(nodeId)
    } else {
      setCollapsingClusters(prevCollapse => {
        const nextCollapse = new Set(prevCollapse)
        nextCollapse.add(nodeId)
        return nextCollapse
      })
      const parentBody = runtime.bodies.get(nodeId)
      if (parentBody) {
        const children = childIdsOf(runtime.graph, nodeId)
        children.forEach(childId => {
          const child = runtime.bodies.get(childId)
          if (!child) return
          runtime.collapsing.set(childId, {
            startX: child.x,
            startY: child.y,
            targetX: parentBody.x,
            targetY: parentBody.y,
            startTime: performance.now(),
            duration: 500,
            parentId: nodeId,
          })
          child.vx = 0
          child.vy = 0
        })
      }
      setTimeout(() => {
        setCollapsedClusters(prevCollapsed => {
          const nextCollapsed = new Set(prevCollapsed)
          nextCollapsed.add(nodeId)
          return nextCollapsed
        })
        setCollapsingClusters(prevCollapse => {
          const nextCollapse = new Set(prevCollapse)
          nextCollapse.delete(nodeId)
          return nextCollapse
        })
        runtime.collapsing.forEach((anim, childId) => {
          if (anim.parentId === nodeId) {
            runtime.collapsing.delete(childId)
          }
        })
      }, 520)
      return next
    }
    return next
  })
}

/**
 * Advances expand/collapse animations one frame (old draw()-time easing):
 * positions follow easeInOutCubic; finished expansions get the random
 * velocity kick; collapsing entries are cleaned up by the 520ms timeout.
 */
export function stepClusterAnimations(runtime: GraphRuntime, nowMs: number) {
  for (const [nodeId, anim] of runtime.expanding) {
    const body = runtime.bodies.get(nodeId)
    if (!body) {
      runtime.expanding.delete(nodeId)
      continue
    }
    const elapsed = nowMs - anim.startTime
    const t = Math.min(1, elapsed / anim.duration)
    const eased = easeInOutCubic(t)
    body.x = anim.startX + (anim.targetX - anim.startX) * eased
    body.y = anim.startY + (anim.targetY - anim.startY) * eased
    if (t >= 1) {
      runtime.expanding.delete(nodeId)
      body.vx = (Math.random() - 0.5) * 0.5
      body.vy = (Math.random() - 0.5) * 0.5
    }
  }

  for (const [nodeId, anim] of runtime.collapsing) {
    const body = runtime.bodies.get(nodeId)
    if (!body) {
      runtime.collapsing.delete(nodeId)
      continue
    }
    const elapsed = nowMs - anim.startTime
    const t = Math.min(1, elapsed / anim.duration)
    const eased = easeInOutCubic(t)
    body.x = anim.startX + (anim.targetX - anim.startX) * eased
    body.y = anim.startY + (anim.targetY - anim.startY) * eased
  }
}
