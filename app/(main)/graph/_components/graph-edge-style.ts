import { evidenceKind, type EvidenceFilter } from '@/lib/claims'
import { rgba } from './graph-data-adapter'
import { isCrossThreadContradiction, isInThreadContradiction } from './graph-thread'
import type { GraphRuntime, RenderEdge, StrengthTier } from './graph-types'

/**
 * Single source of truth for edge color/alpha/width/dash.
 *
 * Alpha is composed tier-first: `edgeStrengthGlobalAlpha(tier)` (weak/medium/
 * strong, percentile-calibrated per graph in graph-stats.ts/graph-data-adapter.ts)
 * is the FINAL alpha for the vast majority of edges. Category (same-domain /
 * cross-domain / contradiction) only applies a mild multiplier on top
 * (`sdMul`/`xdMul`/`contraMul`, ~0.85-1.1 in the normal state) so that a
 * `strong` edge actually reads at ~60%+ opacity as designed — the old model
 * multiplied a tier alpha by a *dominant* category opacity (same-domain
 * 0.325, cross-domain 0.55, ...), which mathematically could never clear
 * ~20% even for the strongest tier (0.65 × 0.325 ≈ 0.21). The contradiction
 * filter (`contraFilter`) still dramatically dims non-contradiction edges and
 * boosts contradiction edges — that behavior is preserved via the `cf`
 * branches of each multiplier, just recalibrated so the *unfiltered* state
 * sits in the mild ~0.85-1.1 band instead of dominating.
 *
 * The old renderer combined `ctx.globalAlpha` with the alpha baked into
 * `strokeStyle`; for a single stroke those multiply, so here the returned
 * `color` already carries the combined alpha. Edges marked `dashed: true` are
 * hidden from the WebGL layer and drawn on the overlay canvas instead.
 * Family edges stay dashed; tagger `similar` / untyped proximity is dashed
 * as implied. Typed semantic edges stay solid.
 *
 * `getEdgeStyle` is composed, not forked: `computeBaseEdgeStyle` (tier/
 * family/contradiction/cross/same-domain + highlight logic, always computed)
 * then, only when a node is selected, `applySelectionFocus` wraps that base
 * style with the discovery-moment fade/reveal/bridge-pulse treatment. Every
 * edge kind (family, contradiction, cross-domain, plain) gets the selection
 * treatment automatically since it wraps whatever base style came out, with
 * no duplicated decision tree. Note this module intentionally does not
 * import from graph-cluster-controller.ts or graph-discovery-controller.ts
 * (which both depend on this module for `isFamilyRelationship`) — the
 * discovery timing math (`discoveryT`/`bridgePulse`/per-edge reveal
 * progress/`focusedNodeIds`) is computed by graph-discovery-controller.ts and
 * threaded in as plain data via `DiscoveryStyleInputs`, keeping the module
 * graph a DAG.
 */

export type DiscoveryStyleInputs = {
  /** Eased 0..1 progress of the ~350ms selection fade/brighten (1 when settled or no selection). */
  discoveryT: number
  /** Eased 0..1 pulse envelope for the bridge edge (0 outside its ~700-1200ms window). */
  bridgePulse: number
  /** Key of the strongest cross-cluster edge from the selected node, or null. */
  bridgeEdgeKey: string | null
  /** Per-edge staggered reveal progress (0..1, eased), keyed by RenderEdge.key. */
  edgeRevealT: (edgeKey: string) => number
  /** Selected node id + its immediate visible neighbors (empty when nothing selected). */
  focusedNodeIds: Set<string>
}

export type EdgeStyleContext = DiscoveryStyleInputs & {
  selectedNodeId: string | null
  /** Color of the selected node, or null when the selected node is not visible. */
  selectedNodeColor: string | null
  /** Endpoints of visible contradiction edges, used to surface contradiction mode. */
  contradictionNodeIds: Set<string>
  contraFilter: boolean
  evidenceFilter: EvidenceFilter
  evidenceNodeIds: Set<string>
  hoveredEdgeKey: string | null
  hasHighlight: boolean
  /** Linear 0..1 progress of the 600ms highlight fade (old hlT). */
  highlightT: number
  highlightedIds: Set<string>
}

export type EdgeStyle = {
  color: string
  width: number
  dashed: boolean
  dash: number[]
  /** True when the edge should not be drawn at all. */
  hidden: boolean
}

export function edgeStrengthGlobalAlpha(tier: StrengthTier): number {
  if (tier === 'strong') return 0.65
  if (tier === 'medium') return 0.28
  return 0.14
}

export function edgeStrengthLineWidth(tier: StrengthTier): number {
  if (tier === 'strong') return 2.0
  if (tier === 'medium') return 1.0
  return 0.7
}

export function isFamilyRelationship(relationshipType: string | null): boolean {
  return (
    relationshipType === 'parent-child' ||
    relationshipType === 'child-parent' ||
    relationshipType === 'sibling'
  )
}

/** Same-domain category multiplier applied on top of tier alpha. */
function sdMul(cf: boolean): number {
  return cf ? 0.15 : 1.0
}

/** Cross-domain category multiplier applied on top of tier alpha. */
function xdMul(cf: boolean): number {
  return cf ? 0.12 : 1.05
}

/** Contradiction category multiplier applied on top of tier alpha. */
function contraMul(cf: boolean): number {
  return cf ? 1.2 : 0.9
}

const HIDDEN_STYLE: EdgeStyle = {
  color: 'rgba(0,0,0,0)',
  width: 0,
  dashed: false,
  dash: [],
  hidden: true,
}

type ParsedColor = { r: number; g: number; b: number; a: number }

/** Parses an `rgba(r,g,b,a)` / `rgb(r,g,b)` string produced by `rgba()` or a literal above. */
function parseColor(color: string): ParsedColor {
  const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)/.exec(color)
  if (!m) return { r: 255, g: 255, b: 255, a: 1 }
  return {
    r: Number(m[1]),
    g: Number(m[2]),
    b: Number(m[3]),
    a: m[4] !== undefined ? Number(m[4]) : 1,
  }
}

function formatColor(c: ParsedColor): string {
  return `rgba(${c.r},${c.g},${c.b},${c.a.toFixed(3)})`
}

function lerpColor(a: ParsedColor, b: ParsedColor, t: number): ParsedColor {
  return {
    r: Math.round(a.r + (b.r - a.r) * t),
    g: Math.round(a.g + (b.g - a.g) * t),
    b: Math.round(a.b + (b.b - a.b) * t),
    a: a.a + (b.a - a.a) * t,
  }
}

/**
 * Very lightly darkens a color's RGB channels, alpha untouched.
 *
 * History: the tier/percentile alpha tuning (graph-stats.ts p50/p85 cutoffs +
 * the weak/medium/strong alpha values below) was confirmed against the
 * production reference as a close match — a dense, clearly-visible mesh.
 * A later "make the lines a bit darker" request pushed this factor down
 * (0.6 → 0.35 → a dark-navy floor blend), and each step traded away
 * visibility the reference clearly has. Shown the reference a second time,
 * it's clear evidence/visibility wins over darkness — this factor is now
 * just a light touch (barely perceptible) rather than a real darkening
 * pass. Still blends toward a floor brighter than the background
 * (~13,13,26), not pure black, so contrast can never crush even if this
 * gets tuned down again later.
 */
function darken(color: string, factor = 0.88): string {
  const c = parseColor(color)
  const floor = { r: 26, g: 26, b: 36 }
  return formatColor({
    r: Math.round(floor.r + (c.r - floor.r) * factor),
    g: Math.round(floor.g + (c.g - floor.g) * factor),
    b: Math.round(floor.b + (c.b - floor.b) * factor),
    a: c.a,
  })
}

/**
 * Builds the shared style context consumed by both the WebGL edge reducer and
 * the overlay canvas — the equivalent of the per-frame locals the old draw()
 * computed (selected node lookup, highlight fade progress, filters), plus
 * the discovery-moment inputs computed by the caller via
 * graph-discovery-controller.ts's `buildDiscoveryStyleInputs` (kept as a
 * plain-data parameter rather than an import here to avoid a module cycle:
 * graph-discovery-controller.ts itself depends on this module's
 * `isFamilyRelationship`-consuming sibling, graph-cluster-controller.ts).
 */
export function buildEdgeStyleContext(
  runtime: GraphRuntime,
  discovery: DiscoveryStyleInputs
): EdgeStyleContext {
  const now = performance.now()
  const hasHighlight = runtime.highlightedIds.size > 0
  const hlElapsed = hasHighlight
    ? Math.min(600, now - runtime.highlightStartTime)
    : 0
  const hlT = hlElapsed / 600

  let selectedNodeColor: string | null = null
  const sel = runtime.selectedNodeId
  if (sel && runtime.visibleNodeIds.has(sel) && runtime.graph.hasNode(sel)) {
    selectedNodeColor = runtime.graph.getNodeAttributes(sel).color
  }

  const contradictionNodeIds = new Set<string>()
  if (runtime.contraFilter) {
    for (const edge of runtime.visibleEdges) {
      if (!edge.contradiction) continue
      contradictionNodeIds.add(edge.source)
      contradictionNodeIds.add(edge.target)
    }
  }

  const evidenceFilter = runtime.evidenceFilter
  const evidenceNodeIds = new Set<string>()
  if (evidenceFilter !== 'all') {
    for (const edge of runtime.visibleEdges) {
      if (evidenceKind(edge) !== evidenceFilter) continue
      evidenceNodeIds.add(edge.source)
      evidenceNodeIds.add(edge.target)
    }
  }

  return {
    selectedNodeId: sel,
    selectedNodeColor,
    contradictionNodeIds,
    contraFilter: runtime.contraFilter,
    evidenceFilter,
    evidenceNodeIds,
    hoveredEdgeKey: runtime.hoveredEdgeKey,
    hasHighlight,
    highlightT: hlT,
    highlightedIds: runtime.highlightedIds,
    ...discovery,
  }
}

/**
 * Today's tier/family/contradiction/cross/same-domain + highlight logic,
 * always computed regardless of selection state.
 */
export function computeBaseEdgeStyle(
  edge: RenderEdge,
  sourceColor: string | undefined,
  isCrossDomain: boolean,
  ctx: EdgeStyleContext
): EdgeStyle {
  const tier = edge.strengthTier
  const baseAlpha = edgeStrengthGlobalAlpha(tier)
  const baseWidth = edgeStrengthLineWidth(tier)
  const cf = ctx.contraFilter
  const hasHighlight = ctx.hasHighlight
  const hlT = ctx.highlightT

  // --- Family edges: always dashed [2,4], source color at low alpha ---
  if (isFamilyRelationship(edge.relationship_type)) {
    const filterTarget = cf && !edge.contradiction ? 0.01 : baseAlpha
    const fgAlpha = hasHighlight ? filterTarget + (0.04 - filterTarget) * hlT : filterTarget
    return {
      color: darken(rgba(sourceColor ?? '#8b5cf6', 0.15 * fgAlpha)),
      width: 0.8,
      dashed: true,
      dash: [2, 4],
      hidden: false,
    }
  }

  const aIsHL = hasHighlight && ctx.highlightedIds.has(edge.source)
  const bIsHL = hasHighlight && ctx.highlightedIds.has(edge.target)
  let edgeAlpha = baseAlpha
  let edgeWidth = baseWidth
  if (hasHighlight) {
    if (aIsHL && bIsHL) {
      edgeWidth = baseWidth + 1
    } else if (!aIsHL && !bIsHL) {
      edgeAlpha = baseAlpha + (0.04 - baseAlpha) * hlT
    } else {
      edgeAlpha = baseAlpha + (0.15 - baseAlpha) * hlT
    }
  }

  let color: string
  let dashed = false
  let dash: number[] = []
  if (isInThreadContradiction(edge)) {
    color = `rgba(239,68,68,${(edgeAlpha * contraMul(cf)).toFixed(3)})`
  } else if (isCrossThreadContradiction(edge)) {
    color = `rgba(251,113,133,${(edgeAlpha * contraMul(cf)).toFixed(3)})`
    dashed = true
    dash = [5, 3]
  } else if (isCrossDomain) {
    color = `rgba(251, 191, 36, ${(edgeAlpha * xdMul(cf)).toFixed(3)})`
  } else {
    const edgeColor = sourceColor ?? '#ffffff'
    color = rgba(edgeColor, edgeAlpha * sdMul(cf))
  }

  if (evidenceKind(edge) === 'implied') {
    dashed = true
    dash = [4, 3]
  }
  color = darken(color)

  return {
    color,
    width: edgeWidth,
    dashed,
    dash,
    hidden: false,
  }
}

function applyContradictionFocus(edge: RenderEdge, base: EdgeStyle): EdgeStyle {
  if (base.hidden) return base

  if (!edge.contradiction) {
    const from = parseColor(base.color)
    return {
      color: formatColor({ ...from, a: Math.min(from.a, 0.012) }),
      width: Math.min(base.width, 0.25),
      dashed: false,
      dash: [],
      hidden: false,
    }
  }

  if (isInThreadContradiction(edge)) {
    return {
      color: 'rgba(248,113,113,0.900)',
      width: Math.max(base.width + 1.2, 2.4),
      dashed: false,
      dash: [],
      hidden: false,
    }
  }

  return {
    color: 'rgba(251,113,133,0.920)',
    width: Math.max(base.width + 1.2, 2.4),
    dashed: true,
    dash: [5, 3],
    hidden: false,
  }
}

/**
 * The discovery-moment treatment, applied only when a node is selected.
 * Non-connected edges lerp alpha/width down toward the old flat dim style
 * over `discoveryT` (smooth, not an instant snap); connected edges lerp
 * toward the solid-at-selected-color target using their individual stagger
 * delay (`ctx.edgeRevealT`); the bridge edge layers a brighten/widen pulse
 * on top once `ctx.bridgePulse` is active (~700-1200ms after selection).
 */
export function applySelectionFocus(
  edge: RenderEdge,
  base: EdgeStyle,
  ctx: EdgeStyleContext
): EdgeStyle {
  if (!ctx.selectedNodeId || base.hidden) return base

  const isConnected =
    edge.source === ctx.selectedNodeId || edge.target === ctx.selectedNodeId

  if (!isConnected) {
    const from = parseColor(base.color)
    const alpha = from.a + (0.008 - from.a) * ctx.discoveryT
    const width = base.width + (0.15 - base.width) * ctx.discoveryT
    return {
      color: formatColor({ ...from, a: alpha }),
      width,
      dashed: base.dashed,
      dash: base.dash,
      hidden: false,
    }
  }

  // Old code only drew connected edges when the selected node was present
  // in the visible node map.
  if (!ctx.selectedNodeColor) return HIDDEN_STYLE

  const revealT = ctx.edgeRevealT(edge.key)
  const from = parseColor(base.color)
  const to = parseColor(rgba(ctx.selectedNodeColor, 0.7))
  let color = lerpColor(from, to, revealT)
  const targetWidth = 1.5 + edge.strength_score * 2.5
  let width = base.width + (targetWidth - base.width) * revealT

  if (ctx.bridgeEdgeKey && edge.key === ctx.bridgeEdgeKey && ctx.bridgePulse > 0) {
    color = { ...color, a: Math.min(1, color.a + 0.3 * ctx.bridgePulse) }
    width += 2 * ctx.bridgePulse
  }

  return {
    color: formatColor(color),
    width,
    dashed: base.dashed,
    dash: base.dash,
    hidden: false,
  }
}

function applyEvidenceFocus(
  edge: RenderEdge,
  base: EdgeStyle,
  filter: EvidenceFilter
): EdgeStyle {
  if (base.hidden || filter === 'all') return base
  if (evidenceKind(edge) === filter) return base
  const from = parseColor(base.color)
  return {
    color: formatColor({ ...from, a: Math.min(from.a, 0.012) }),
    width: Math.min(base.width, 0.25),
    dashed: base.dashed,
    dash: base.dash,
    hidden: false,
  }
}

function applyHoverFocus(edge: RenderEdge, base: EdgeStyle, ctx: EdgeStyleContext): EdgeStyle {
  if (base.hidden || !ctx.hoveredEdgeKey || edge.key !== ctx.hoveredEdgeKey) return base
  const from = parseColor(base.color)
  return {
    color: formatColor({ ...from, a: Math.min(1, from.a + 0.28) }),
    width: Math.max(base.width + 0.9, 1.8),
    dashed: base.dashed,
    dash: base.dash,
    hidden: false,
  }
}

export function getEdgeStyle(
  edge: RenderEdge,
  sourceColor: string | undefined,
  isCrossDomain: boolean,
  ctx: EdgeStyleContext
): EdgeStyle {
  const base = computeBaseEdgeStyle(edge, sourceColor, isCrossDomain, ctx)
  const filteredBase = ctx.contraFilter ? applyContradictionFocus(edge, base) : base
  const evidenceBase = applyEvidenceFocus(edge, filteredBase, ctx.evidenceFilter)
  const hovered = applyHoverFocus(edge, evidenceBase, ctx)
  if (!ctx.selectedNodeId) return hovered
  return applySelectionFocus(edge, hovered, ctx)
}
