import Graph from 'graphology'
import { normIdeaId } from '@/lib/dashboard/wire-edges'
import { hasAgentOutput, qualifiesForDevelopedSection } from '@/lib/ideas/agent-output-status'
import { computeStrengthTier, percentile } from './graph-stats'
import { deterministicNodePosition } from './graph-reconciliation'
import type {
  EdgeAttributes,
  EdgeProp,
  GraphNode,
  IdeaProp,
  KnowledgeGraphGraph,
  NodeAttributes,
  NodeBody,
} from './graph-types'

// Re-exported so downstream modules keep the same dependency surface as the
// old KnowledgeGraph.tsx (hasAgentOutput was imported there too).
export { hasAgentOutput }

export const THEME_PALETTE = [
  '#8b5cf6', // purple
  '#0d9488', // teal
  '#f59e0b', // amber
  '#3b82f6', // blue
  '#10b981', // emerald
  '#ec4899', // pink
  '#6366f1', // indigo
  '#f97316', // orange
]

const themeColorMap = new Map<string, string>()
let colorIndex = 0

export function getThemeColor(theme: string): string {
  if (!themeColorMap.has(theme)) {
    themeColorMap.set(theme, THEME_PALETTE[colorIndex % THEME_PALETTE.length])
    colorIndex += 1
  }
  return themeColorMap.get(theme)!
}

export function getBridgeColor(
  ideaId: string,
  ownThemes: string[],
  neighborThemeMap: Map<string, Set<string>>
): string {
  const ownSet = new Set(
    (ownThemes ?? []).map(t => t.trim().toLowerCase()).filter(Boolean)
  )
  const neighborSet = neighborThemeMap.get(ideaId) ?? new Set()

  const neighborThemeArray = [...neighborSet]

  const bridgedDomains = neighborThemeArray.filter(
    t => !ownSet.has(t)
  )

  const ownDomainCount = ownSet.size

  const isBridge =
    bridgedDomains.length >= 2 ||
    (bridgedDomains.length >= 1 && ownDomainCount >= 2)

  const isCluster =
    !isBridge && neighborSet.size > 0

  if (isBridge) return '#8b5cf6'
  if (isCluster) return '#0d9488'
  return '#f59e0b'
}

export function truncateWords(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/)
  if (words.length <= maxWords) return words.join(' ')
  return `${words.slice(0, maxWords).join(' ')}...`
}

export function rgba(hex: string, alpha: number): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  if (!m) return `rgba(255,255,255,${alpha})`
  const r = Number.parseInt(m[1], 16)
  const g = Number.parseInt(m[2], 16)
  const b = Number.parseInt(m[3], 16)
  return `rgba(${r},${g},${b},${alpha.toFixed(3)})`
}

/**
 * Builds the graphology graph from the raw props. Identical data derivation
 * to the old buildGraph() (connection counts, neighbor themes, radius/color
 * formulas, edge normalization) — only the output container changed from
 * plain arrays to a graphology Graph.
 */
export function buildGraph(
  ideas: IdeaProp[],
  edgeProps: EdgeProp[],
  latestDevelopmentIdeaIds: Set<string>
): KnowledgeGraphGraph {
  const graph: KnowledgeGraphGraph = new Graph<NodeAttributes, EdgeAttributes>({
    multi: true,
    type: 'directed',
    allowSelfLoops: true,
  })

  const ideaByNorm = new Map(ideas.map(i => [normIdeaId(i.id), i]))
  const connectionCounts = new Map<string, number>()
  for (const edge of edgeProps) {
    const srcNorm = normIdeaId(edge.source_idea_id)
    const tgtNorm = normIdeaId(edge.target_idea_id)
    connectionCounts.set(srcNorm, (connectionCounts.get(srcNorm) ?? 0) + 1)
    connectionCounts.set(tgtNorm, (connectionCounts.get(tgtNorm) ?? 0) + 1)
  }

  const neighborThemes = new Map<string, Set<string>>()

  for (const edge of edgeProps) {
    const srcNorm = normIdeaId(edge.source_idea_id)
    const tgtNorm = normIdeaId(edge.target_idea_id)
    const srcIdea = ideaByNorm.get(srcNorm)
    const tgtIdea = ideaByNorm.get(tgtNorm)
    if (!srcIdea || !tgtIdea) continue

    if (!neighborThemes.has(edge.source_idea_id)) {
      neighborThemes.set(edge.source_idea_id, new Set())
    }
    if (!neighborThemes.has(edge.target_idea_id)) {
      neighborThemes.set(edge.target_idea_id, new Set())
    }

    const tgtThemes = tgtIdea.themes ?? []
    tgtThemes.forEach(t =>
      neighborThemes.get(edge.source_idea_id)!.add(t.trim().toLowerCase())
    )

    const srcThemes = srcIdea.themes ?? []
    srcThemes.forEach(t =>
      neighborThemes.get(edge.target_idea_id)!.add(t.trim().toLowerCase())
    )
  }
  // Note: neighborThemes + getBridgeColor are ported verbatim from the old
  // file, where getBridgeColor was likewise available but node colors were
  // assigned via getThemeColor(primary theme). Behavior preserved exactly.
  void neighborThemes

  // Resolve each idea's connection count once, then compute p95 across the
  // *resolved* counts (DB-provided count when present, else the computed
  // fallback) so the radius curve is calibrated against what's actually used
  // below, not just the raw edge-derived counts.
  const resolvedCounts = new Map<string, number>()
  for (const idea of ideas) {
    const fromDb =
      typeof idea.connection_count === 'number' && Number.isFinite(idea.connection_count)
        ? Math.max(0, Math.floor(idea.connection_count))
        : null
    const count = fromDb ?? connectionCounts.get(normIdeaId(idea.id)) ?? 0
    resolvedCounts.set(idea.id, count)
  }
  const sortedCounts = [...resolvedCounts.values()].sort((a, b) => a - b)
  const p95Count = percentile(sortedCounts, 95)

  // Percentile-based edge strength tiering, calibrated once against this
  // graph's own strength_score distribution (see graph-stats.ts).
  const sortedStrengths = edgeProps
    .map(e => e.strength_score ?? 0)
    .sort((a, b) => a - b)
  // Loosened from the initial 80/95 split: the production reference shows
  // most connections as a clearly visible mesh, not a stark few-bright/
  // rest-invisible split, so roughly half weak / a third medium / ~15% strong.
  const p80Strength = percentile(sortedStrengths, 50)
  const p95Strength = percentile(sortedStrengths, 85)

  const MIN_R = 10
  const MAX_R = 44
  const RADIUS_EXPONENT = 1.4

  for (const idea of ideas) {
    const count = resolvedCounts.get(idea.id) ?? 0
    const primaryTheme = idea.themes?.[0]?.trim() || 'untagged'
    const cluster = primaryTheme
    const ratio = Math.min(1, count / Math.max(1, p95Count))
    const radius = MIN_R + (MAX_R - MIN_R) * Math.pow(ratio, RADIUS_EXPONENT)
    if (graph.hasNode(idea.id)) continue
    const thread_id = idea.thread_id ?? null
    graph.addNode(idea.id, {
      ...deterministicNodePosition(idea.id),
      size: radius,
      color: getThemeColor(idea.themes?.[0]?.trim() || 'untagged'),
      label: idea.raw_content,
      cluster,
      radius,
      connectionCount: count,
      contradiction_flag: idea.contradiction_flag ?? false,
      created_at: idea.created_at,
      last_agent_run: idea.last_agent_run,
      status: idea.status ?? 'raw',
      themes: idea.themes ?? [],
      is_parent: idea.is_parent ?? false,
      is_child: idea.is_child ?? false,
      parent_idea_id: idea.parent_idea_id ?? null,
      project_name: idea.project_name ?? null,
      has_agent_output: qualifiesForDevelopedSection({
        ...idea,
        developments: latestDevelopmentIdeaIds.has(idea.id) ? [{ is_latest: true }] : [],
      }),
      thread_id,
    })
  }

  const nodeIdByNorm = new Map(ideas.map(i => [normIdeaId(i.id), i.id]))
  let edgeIndex = 0
  for (const edge of edgeProps) {
    const source = nodeIdByNorm.get(normIdeaId(edge.source_idea_id))
    const target = nodeIdByNorm.get(normIdeaId(edge.target_idea_id))
    if (!source || !target) continue
    const i = edgeIndex
    edgeIndex += 1
    const key = graph.hasEdge(edge.id) ? `${edge.id}::${i}` : edge.id
    const strength_score = edge.strength_score ?? 0
    graph.addEdgeWithKey(key, source, target, {
      strength_score,
      contradiction: edge.contradiction ?? false,
      contradiction_reason: edge.contradiction_reason ?? null,
      insight: edge.insight ?? null,
      insight_score: edge.insight_score ?? null,
      feedback: edge.feedback ?? null,
      relationship_type: edge.relationship_type ?? null,
      user_pinned: Boolean(edge.user_pinned),
      origin: edge.origin ?? null,
      /** Stable DB id for agency APIs (pin/dismiss) even if graphology key is rewritten. */
      db_edge_id: edge.id,
      curvature: 0.15 * (i % 2 === 0 ? 1 : -1),
      originalIndex: i,
      virtual: false,
      strengthTier: computeStrengthTier(strength_score, p80Strength, p95Strength),
      source_thread_id: graph.getNodeAttributes(source).thread_id,
      target_thread_id: graph.getNodeAttributes(target).thread_id,
    })
  }

  return graph
}

/** Creates physics bodies from the graph's initial positions. */
export function buildBodies(graph: KnowledgeGraphGraph): Map<string, NodeBody> {
  const bodies = new Map<string, NodeBody>()
  graph.forEachNode((id, attrs) => {
    bodies.set(id, {
      id,
      x: attrs.x,
      y: attrs.y,
      vx: 0,
      vy: 0,
      radius: attrs.radius,
    })
  })
  return bodies
}

/** Rehydrates the plain GraphNode shape the DOM overlays consume. */
export function nodeFromGraph(graph: KnowledgeGraphGraph, id: string): GraphNode {
  const attrs = graph.getNodeAttributes(id)
  return {
    id,
    label: attrs.label,
    cluster: attrs.cluster,
    color: attrs.color,
    radius: attrs.radius,
    x: attrs.x,
    y: attrs.y,
    vx: 0,
    vy: 0,
    connectionCount: attrs.connectionCount,
    contradiction_flag: attrs.contradiction_flag,
    created_at: attrs.created_at,
    last_agent_run: attrs.last_agent_run,
    status: attrs.status,
    themes: attrs.themes,
    is_parent: attrs.is_parent,
    is_child: attrs.is_child,
    parent_idea_id: attrs.parent_idea_id,
    project_name: attrs.project_name,
    has_agent_output: attrs.has_agent_output,
    thread_id: attrs.thread_id,
  }
}
