import type Graph from 'graphology'
import type { EvidenceFilter } from '@/lib/claims'
import type { StrengthTier } from './graph-stats'

export type { EvidenceFilter, StrengthTier }

export type Cluster = string

export type IdeaProp = {
  id: string
  raw_content: string
  status: string | null
  themes: string[] | null
  contradiction_flag: boolean | null
  idea_intent?: 'generative' | 'reflective' | 'observational' | null
  posture?: 'open' | 'closed' | 'seeking' | null
  created_at: string
  last_agent_run: string | null
  user_id: string
  connection_count?: number
  is_parent?: boolean
  is_child?: boolean
  parent_idea_id?: string | null
  project_name?: string | null
  developer_status?: string | null
  validator_status?: string | null
  advisor_status?: string | null
  analyst_status?: string | null
  executor_status?: string | null
  explainer_status?: string | null
  /** From thread_memberships; null/omitted when the idea is not yet on a thread. */
  thread_id?: string | null
}

export type EdgeProp = {
  id: string
  source_idea_id: string
  target_idea_id: string
  strength_score: number
  contradiction: boolean | null
  contradiction_reason?: string | null
  insight: string | null
  insight_score: number | null
  feedback: 'helpful' | 'not_helpful' | null
  relationship_type?: string | null
  user_pinned?: boolean | null
  origin?: string | null
}

export type GraphNode = {
  id: string
  label: string
  cluster: Cluster
  color: string
  radius: number
  x: number
  y: number
  vx: number
  vy: number
  connectionCount: number
  contradiction_flag: boolean
  created_at: string
  last_agent_run: string | null
  status: string
  themes: string[]
  is_parent: boolean
  is_child: boolean
  parent_idea_id: string | null
  project_name: string | null
  has_agent_output: boolean
  thread_id: string | null
}

export type GraphEdge = {
  id: string
  source: string
  target: string
  strength_score: number
  contradiction: boolean
  contradiction_reason?: string | null
  insight: string | null
  insight_score: number | null
  feedback: 'helpful' | 'not_helpful' | null
  relationship_type: string | null
  user_pinned?: boolean
  origin?: string | null
}

/**
 * Node attributes stored on the graphology graph. `x`, `y`, `size`, `color`
 * and `label` are the sigma-required rendering fields; everything else is the
 * same data the old renderer kept on its GraphNode objects.
 */
export type NodeAttributes = {
  x: number
  y: number
  size: number
  color: string
  label: string
  cluster: Cluster
  radius: number
  connectionCount: number
  contradiction_flag: boolean
  created_at: string
  last_agent_run: string | null
  status: string
  themes: string[]
  is_parent: boolean
  is_child: boolean
  parent_idea_id: string | null
  project_name: string | null
  has_agent_output: boolean
  thread_id: string | null
}

/**
 * Edge attributes stored on the graphology graph. `curvature` feeds
 * @sigma/edge-curve's EdgeCurveProgram (±0.15 alternating by original array
 * index parity, exactly like the old edgePath()). `virtual` marks edges
 * synthesized by the cluster controller to represent reroutes from collapsed
 * children to their parent — they are excluded from all side-panel data.
 */
export type EdgeAttributes = {
  strength_score: number
  contradiction: boolean
  contradiction_reason: string | null
  insight: string | null
  insight_score: number | null
  feedback: 'helpful' | 'not_helpful' | null
  relationship_type: string | null
  user_pinned: boolean
  origin: string | null
  /** knowledge_graph_edges.id for agency APIs */
  db_edge_id: string
  curvature: number
  originalIndex: number
  virtual: boolean
  /** Percentile-rank tier (within the loaded graph) baked at buildGraph() time. */
  strengthTier: StrengthTier
  /** Original endpoints' thread membership at buildGraph() time. */
  source_thread_id: string | null
  target_thread_id: string | null
}

export type KnowledgeGraphGraph = Graph<NodeAttributes, EdgeAttributes>

/** Mutable physics body — the single source of truth for node positions. */
export type NodeBody = {
  id: string
  x: number
  y: number
  vx: number
  vy: number
  radius: number
}

export type ExpandAnim = {
  startX: number
  startY: number
  targetX: number
  targetY: number
  startTime: number
  duration: number
}

export type CollapseAnim = ExpandAnim & { parentId: string }

/**
 * One entry of the current render/spring edge list — the exact equivalent of
 * the old `visibleEdges` memo output (rerouted to collapsed parents where
 * applicable, then deduped keeping the strongest edge per
 * (pair, relationship_type, contradiction) key).
 */
export type RenderEdge = {
  /** Graph edge key currently representing this edge (original id, or `virtual:<id>` when rerouted). */
  key: string
  /** The original edge id (always present in the graph, used by the side panel). */
  originalId: string
  source: string
  target: string
  strength_score: number
  contradiction: boolean
  relationship_type: string | null
  curvature: number
  /** True when source/target differ from the original edge's endpoints. */
  rerouted: boolean
  /** Percentile-rank tier baked at buildGraph() time (see graph-stats.ts). */
  strengthTier: StrengthTier
  /** Visible endpoints' thread ids (after cluster reroute). */
  source_thread_id: string | null
  target_thread_id: string | null
}

export type RippleState = {
  active: boolean
  x: number
  y: number
  startTime: number
}

/**
 * One theme (`attrs.cluster`) halo — a soft radial-gradient cloud drawn
 * behind a theme's member nodes. `x`/`y`/`radius` are the currently-drawn
 * values, lerped every frame toward `target*` (graph-theme-halos.ts recomputes
 * targets only every 500ms, but lerps the drawn halo every frame so there's
 * no visible jump). Named *theme*-halos deliberately: `attrs.cluster` (theme)
 * and the collapse/expand "cluster" concept (`collapsedClusters`,
 * `is_parent`) are unrelated meanings of "cluster" in this codebase.
 */
export type ThemeHalo = {
  cluster: Cluster
  color: string
  x: number
  y: number
  radius: number
  targetX: number
  targetY: number
  targetRadius: number
}

/**
 * Shared mutable runtime, the successor of the old component's pile of refs.
 * Created once by KnowledgeGraph and read/mutated by the physics loop, the
 * sigma reducers, the cluster controller and the overlay canvas.
 */
export type GraphRuntime = {
  graph: KnowledgeGraphGraph
  bodies: Map<string, NodeBody>
  frameCount: number
  visibleNodeIds: Set<string>
  visibleEdges: RenderEdge[]
  visibleEdgeByKey: Map<string, RenderEdge>
  dragNodeId: string | null
  /** Shift+drag idea→idea rubber-band connect */
  linkDrag: null | {
    sourceId: string
    x: number
    y: number
    targetId: string | null
    mode: 'semantic' | 'reparent'
  }
  /** Drag an edge endpoint onto another idea to rewire / reparent */
  edgeRewire: null | {
    edgeId: string
    endpoint: 'source' | 'target'
    x: number
    y: number
    targetId: string | null
  }
  expanding: Map<string, ExpandAnim>
  collapsing: Map<string, CollapseAnim>
  collapsedClusters: Set<string>
  collapsingClusters: Set<string>
  ripple: RippleState
  search: string
  contraFilter: boolean
  evidenceFilter: EvidenceFilter
  selectedNodeId: string | null
  hoveredNodeId: string | null
  hoveredEdgeKey: string | null
  highlightedIds: Set<string>
  highlightStartTime: number
  /** Discovery-moment state (graph-discovery-controller.ts), set once per selection change. */
  selectionStartTime: number
  discoveryEdgeDelays: Map<string, number>
  bridgeEdgeKey: string | null
  /** Cluster (theme) halo state (graph-theme-halos.ts). */
  themeHalos: ThemeHalo[]
  themeHaloNextRecomputeAt: number
}
