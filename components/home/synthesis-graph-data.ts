import { THOUGHTS, THEME_COLORS } from './constants'

export const SYNTH_GRAPH_SEED = 92
export const FILLER_COUNT = 22
/** Shallow Z spread for the 3D synthesis view (Option A). */
export const SYNTH_Z_SPREAD = 32
/** Initial scatter half-extents — same field as KnowledgeGraph (±300). */
export const SYNTH_GRAPH_SPREAD_X = 300
export const SYNTH_GRAPH_SPREAD_Y = 300

/** Camera scale from layout constants — decoupled from live physics. */
export function homeGraphViewportScale(
  width: number,
  height: number,
  maxNodeRadius: number,
) {
  const labelPad = 30
  const settleSlack = 1.12
  const gw = (SYNTH_GRAPH_SPREAD_X * settleSlack + maxNodeRadius + 8) * 2
  const gh = (SYNTH_GRAPH_SPREAD_Y * settleSlack + maxNodeRadius + labelPad + 8) * 2
  const margin = 52
  const fitScale = Math.min((width - margin * 2) / gw, (height - margin * 2) / gh)
  return Math.max(0.45, Math.min(1.15, fitScale))
}
/** Scales rendered node size in the WebGL synthesis graph (2D canvas unchanged). */
export const SYNTH_NODE_VISUAL_SCALE = 0.72

export function nodeVisualRadius(radius: number) {
  return radius * SYNTH_NODE_VISUAL_SCALE
}

export type HNode = {
  id: string
  label: string
  theme: string
  color: string
  cluster: boolean
  isFiller: boolean
  radius: number
  x: number
  y: number
  z: number
  vx: number
  vy: number
  connectionCount: number
  spawnTime: number | null
}

export type HEdge = {
  source: string
  target: string
  strength: number
  kind: 'ambient' | 'cluster' | 'captured'
}

const PALETTE_THEMES = ['metrics', 'learning', 'research', 'product', 'competition', 'meta'] as const

export function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function rgba(hex: string, alpha: number): string {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  if (!m) return `rgba(255,255,255,${alpha})`
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${alpha.toFixed(3)})`
}

export function edgeStrengthGlobalAlpha(s: number) {
  return s >= 0.5 ? 1 : s >= 0.3 ? 0.4 : 0.2
}

export function edgeStrengthLineWidth(s: number) {
  return s >= 0.5 ? 1.5 : s >= 0.3 ? 0.8 : 0.5
}

export function truncateWords(text: string, maxWords: number) {
  const words = text.trim().split(/\s+/)
  return words.length <= maxWords ? words.join(' ') : `${words.slice(0, maxWords).join(' ')}...`
}

/** Builds the home node + edge set deterministically (matches product structure). */
export function buildHomeGraph(seed: number = SYNTH_GRAPH_SEED): { nodes: HNode[]; edges: HEdge[] } {
  const rng = mulberry32(seed)
  const nodes: HNode[] = []

  THOUGHTS.forEach((t, i) => {
    nodes.push({
      id: `t${i}`,
      label: t.text,
      theme: t.theme,
      color: THEME_COLORS[t.theme],
      cluster: !!t.cluster,
      isFiller: false,
      radius: 6,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      connectionCount: 0,
      spawnTime: null,
    })
  })

  for (let i = 0; i < FILLER_COUNT; i++) {
    const theme = PALETTE_THEMES[Math.floor(rng() * PALETTE_THEMES.length)]
    nodes.push({
      id: `f${i}`,
      label: '',
      theme,
      color: THEME_COLORS[theme],
      cluster: false,
      isFiller: true,
      radius: 6,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      connectionCount: 0,
      spawnTime: null,
    })
  }

  const edges: HEdge[] = []
  const clusterIds = nodes.filter((n) => n.cluster).map((n) => n.id)

  for (let i = 0; i < clusterIds.length; i++) {
    for (let j = i + 1; j < clusterIds.length; j++) {
      edges.push({ source: clusterIds[i], target: clusterIds[j], strength: 0.72, kind: 'cluster' })
    }
  }

  const labeled = nodes.filter((n) => !n.isFiller)
  const byTheme = new Map<string, HNode[]>()
  for (const n of labeled) {
    if (!byTheme.has(n.theme)) byTheme.set(n.theme, [])
    byTheme.get(n.theme)!.push(n)
  }
  for (const [theme, group] of byTheme) {
    if (theme === 'avoidance') continue
    for (let i = 1; i < group.length; i++) {
      edges.push({ source: group[0].id, target: group[i].id, strength: 0.45 + rng() * 0.25, kind: 'ambient' })
    }
  }

  const nonClusterLabeled = labeled.filter((n) => !n.cluster)
  for (let k = 0; k < 6; k++) {
    const a = nonClusterLabeled[Math.floor(rng() * nonClusterLabeled.length)]
    const b = nonClusterLabeled[Math.floor(rng() * nonClusterLabeled.length)]
    if (a && b && a.theme !== b.theme && a.id !== b.id) {
      edges.push({ source: a.id, target: b.id, strength: 0.25 + rng() * 0.17, kind: 'ambient' })
    }
  }

  for (const f of nodes.filter((n) => n.isFiller)) {
    const sameTheme = labeled.filter((n) => n.theme === f.theme)
    const pool = sameTheme.length ? sameTheme : labeled
    const target = pool[Math.floor(rng() * pool.length)]
    edges.push({ source: f.id, target: target.id, strength: 0.2 + rng() * 0.2, kind: 'ambient' })
    if (rng() < 0.4) {
      const other = labeled[Math.floor(rng() * labeled.length)]
      if (other.id !== target.id) edges.push({ source: f.id, target: other.id, strength: 0.2 + rng() * 0.15, kind: 'ambient' })
    }
  }

  const degree = new Map<string, number>()
  for (const e of edges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1)
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1)
  }
  for (const n of nodes) {
    const count = degree.get(n.id) ?? 0
    n.connectionCount = count
    n.radius = Math.max(6, Math.min(40, 6 + count * 3.5))
  }

  for (const n of nodes) {
    n.x = rng() * SYNTH_GRAPH_SPREAD_X * 2 - SYNTH_GRAPH_SPREAD_X
    n.y = rng() * SYNTH_GRAPH_SPREAD_Y * 2 - SYNTH_GRAPH_SPREAD_Y
    n.z = (rng() - 0.5) * SYNTH_Z_SPREAD
  }

  return { nodes, edges }
}

export function cloneHomeGraph(graph: { nodes: HNode[]; edges: HEdge[] }) {
  return {
    nodes: graph.nodes.map((n) => ({ ...n })),
    edges: graph.edges.map((e) => ({ ...e })),
  }
}

/** Quadratic-bezier control point — matches SynthesisDemo / KnowledgeGraph edges. */
export function quadControl(a: Pick<HNode, 'x' | 'y'>, b: Pick<HNode, 'x' | 'y'>, index: number) {
  const midX = (a.x + b.x) / 2
  const midY = (a.y + b.y) / 2
  const perpX = -(b.y - a.y)
  const perpY = b.x - a.x
  const perpLen = Math.sqrt(perpX * perpX + perpY * perpY) || 1
  const curvature = 0.15 * (index % 2 === 0 ? 1 : -1)
  const dist = Math.sqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2)
  return { cpX: midX + (perpX / perpLen) * dist * curvature, cpY: midY + (perpY / perpLen) * dist * curvature }
}

const BEZIER_STEPS = 16

export function sampleQuadEdge(
  a: Pick<HNode, 'x' | 'y' | 'z'>,
  b: Pick<HNode, 'x' | 'y' | 'z'>,
  index: number
): { x: number; y: number; z: number }[] {
  const { cpX, cpY } = quadControl(a, b, index)
  const points: { x: number; y: number; z: number }[] = []
  for (let s = 0; s <= BEZIER_STEPS; s++) {
    const t = s / BEZIER_STEPS
    const it = 1 - t
    points.push({
      x: it * it * a.x + 2 * it * t * cpX + t * t * b.x,
      y: it * it * a.y + 2 * it * t * cpY + t * t * b.y,
      z: a.z + (b.z - a.z) * t,
    })
  }
  return points
}

export const GRAPH_NODE_DARK = '#0d0d1a'
