/**
 * Canvas paint values ported from app/(main)/graph/_components/KnowledgeGraph.tsx.
 * Home synthesis graph (2D + 3D) should stay in lockstep with the product graph.
 */

import {
  edgeStrengthGlobalAlpha,
  edgeStrengthLineWidth,
  rgba,
  type HEdge,
  type HNode,
} from './synthesis-graph-data'

/** Same-theme edge opacity in the product graph (KnowledgeGraph draw loop). */
export const KG_EDGE_SAME_THEME_OPACITY = 0.38
/** Cross-domain (amber) edge opacity in the product graph. */
export const KG_EDGE_CROSS_DOMAIN_OPACITY = 0.58

/**
 * During synthesis insight, non-cluster nodes/edges recede for depth — but every
 * node and edge stays visible without hover.
 */
export const KG_SYNTHESIS_DIM_EDGE = 0.82
export const KG_SYNTHESIS_DIM_NODE = 0.52
export const KG_SYNTHESIS_DIM_LABEL = 0.68

/** Floor so weak dashed edges never disappear. */
const MIN_EDGE_ALPHA = 0.32

export const KG_CLUSTER_EDGE_COLOR = '#8b5cf6'
export const KG_CAPTURED_EDGE_COLOR = '#a78bfa'
export const KG_CROSS_DOMAIN_COLOR = '#fbbf24'

export function synthesisDimFactor(dim: boolean, touchesCluster: boolean): number {
  if (!dim || touchesCluster) return 1
  return KG_SYNTHESIS_DIM_EDGE
}

export function synthesisNodeOpacity(dimNode: boolean): number {
  return dimNode ? KG_SYNTHESIS_DIM_NODE : 1
}

type EdgeNode = Pick<HNode, 'color' | 'theme' | 'cluster'>

/** Ambient edge paint — always on screen; synthesis cluster edges/nodes stay forward. */
export function synthesisAmbientEdgePaint(
  source: EdgeNode,
  target: EdgeNode,
  strength: number,
  dimFactor: number
): { stroke: string; globalAlpha: number; lineWidth: number; dashed: boolean } {
  const isCrossDomain = source.theme !== target.theme
  const globalAlpha = Math.max(MIN_EDGE_ALPHA, edgeStrengthGlobalAlpha(strength) * dimFactor)
  const lineWidth = edgeStrengthLineWidth(strength)
  const dashed = strength < 0.5

  if (isCrossDomain) {
    return {
      stroke: rgba(KG_CROSS_DOMAIN_COLOR, KG_EDGE_CROSS_DOMAIN_OPACITY * dimFactor),
      globalAlpha,
      lineWidth,
      dashed,
    }
  }

  return {
    stroke: rgba(source.color, KG_EDGE_SAME_THEME_OPACITY),
    globalAlpha,
    lineWidth,
    dashed,
  }
}

export function synthesisClusterEdgePaint(): {
  stroke: string
  globalAlpha: number
  lineWidth: number
  dashed: boolean
} {
  return {
    stroke: rgba(KG_CLUSTER_EDGE_COLOR, 0.88),
    globalAlpha: 1,
    lineWidth: 1.8,
    dashed: false,
  }
}

export function synthesisCapturedEdgePaint(): {
  stroke: string
  globalAlpha: number
  lineWidth: number
  dashed: boolean
} {
  return {
    stroke: rgba(KG_CAPTURED_EDGE_COLOR, 0.95),
    globalAlpha: 1,
    lineWidth: 1.8,
    dashed: false,
  }
}

/** Resolve full edge paint for the home synthesis graph. */
export function synthesisEdgePaint(
  e: HEdge,
  source: HNode,
  target: HNode,
  dim: boolean
): { stroke: string; globalAlpha: number; lineWidth: number; dashed: boolean } {
  if (e.kind === 'cluster') return synthesisClusterEdgePaint()
  if (e.kind === 'captured') return synthesisCapturedEdgePaint()

  const touchesCluster = source.cluster || target.cluster
  const dimFactor = synthesisDimFactor(dim, touchesCluster)
  return synthesisAmbientEdgePaint(source, target, e.strength, dimFactor)
}
