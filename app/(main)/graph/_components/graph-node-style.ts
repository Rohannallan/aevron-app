import type { EdgeStyleContext } from './graph-edge-style'
import type { GraphRuntime, NodeAttributes } from './graph-types'

/**
 * Single source of truth for per-node alpha/size composition, replacing the
 * two near-identical hand-copied formulas that used to live in
 * `GraphSigmaCanvas.tsx`'s `nodeReducer` and `GraphOverlayCanvas.tsx`'s
 * decoration loop (both computed `nodeAlpha`/`drawRadius` from the highlight
 * fade independently).
 *
 * Alpha is composed as depth × highlight × selection:
 * - depth: a subtle static cue purely a function of the node's already
 *   percentile-normalized radius (small nodes recede slightly, large nodes
 *   read at full color) — see `depthAlphaFor`.
 * - highlight: the existing 600ms search/highlight fade (dims everything
 *   that isn't in `highlightedIds` down toward ~10%).
 * - selection: 1 with no selection; once a node is selected, the selected
 *   node and its immediate neighbors (`focusedNodeIds`, computed by
 *   graph-discovery-controller.ts) stay at 1 while everything else fades
 *   toward 0.15 over the same ~350ms eased `discoveryT` progress the edge
 *   styling uses.
 *
 * The ctx shape is a `Pick` of `graph-edge-style.ts`'s `EdgeStyleContext`
 * (the same per-frame object built once by `buildEdgeStyleContext` and
 * reused for edge styling) rather than a duplicated type, since both node and
 * edge styling consume the same highlight/selection/discovery inputs.
 */

// Depth-based dimming was tried and rejected — nodes must render fully
// opaque regardless of size. Kept as a no-op (rather than removed) so the
// depth × highlight × selection composition below doesn't need reshaping.
export function depthAlphaFor(radius: number): number {
  void radius
  return 1
}

export type NodeVisualStyle = {
  /** Final composed 0..1 alpha multiplier (depth × highlight × selection). */
  alpha: number
  /** Radius to actually draw at (radius, or 1.2x when highlighted). */
  drawRadius: number
}

export type NodeStyleContext = Pick<
  EdgeStyleContext,
  | 'hasHighlight'
  | 'highlightT'
  | 'highlightedIds'
  | 'selectedNodeId'
  | 'focusedNodeIds'
  | 'discoveryT'
  | 'contraFilter'
  | 'contradictionNodeIds'
  | 'evidenceFilter'
  | 'evidenceNodeIds'
>

export function getNodeVisualStyle(
  runtime: GraphRuntime,
  nodeId: string,
  attrs: Pick<NodeAttributes, 'radius'>,
  ctx: NodeStyleContext
): NodeVisualStyle {
  const isHL = ctx.hasHighlight && ctx.highlightedIds.has(nodeId)
  const depthAlpha = depthAlphaFor(attrs.radius)
  const highlightAlpha =
    ctx.hasHighlight && !isHL ? 1.0 - ctx.highlightT * (1.0 - 0.1) : 1.0

  let selectionAlpha = 1
  if (ctx.selectedNodeId) {
    const isFocused = nodeId === ctx.selectedNodeId || ctx.focusedNodeIds.has(nodeId)
    selectionAlpha = isFocused ? 1 : 1 - ctx.discoveryT * (1 - 0.06)
  }

  let contradictionAlpha = 1
  if (ctx.contraFilter) {
    contradictionAlpha = ctx.contradictionNodeIds.has(nodeId) ? 1 : 0.06
  }

  let evidenceAlpha = 1
  if (ctx.evidenceFilter !== 'all') {
    evidenceAlpha = ctx.evidenceNodeIds.has(nodeId) ? 1 : 0.06
  }

  const alpha = depthAlpha * highlightAlpha * selectionAlpha * contradictionAlpha * evidenceAlpha
  const drawRadius = isHL ? attrs.radius * 1.2 : attrs.radius
  return { alpha, drawRadius }
}
