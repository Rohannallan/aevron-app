import type { DashboardActiveIdeaRow, DashboardEdgeRow } from '@/lib/data/bootstrap-dashboard-core'

/** Normalize UUIDs for Set lookups (case/whitespace). */
export function normIdeaId(id: string | null | undefined): string {
  if (typeof id !== 'string') return ''
  return id.trim().toLowerCase()
}

export function edgeEndpoints(edge: DashboardEdgeRow): { source: string; target: string } | null {
  const source = edge.source_idea_id
  const target = edge.target_idea_id
  if (!source || !target) return null
  return { source, target }
}

/** True when edge rows include idea endpoint ids (guards poisoned RSC hydration). */
export function edgesHaveEndpoints(edges: DashboardEdgeRow[]): boolean {
  if (!edges.length) return false
  let ok = 0
  for (const edge of edges) {
    if (edgeEndpoints(edge)) ok++
  }
  return ok / edges.length >= 0.99
}

/** Keep drawable edges; drop poisoned rows instead of clearing the whole list. */
export function edgesForStore(edges: DashboardEdgeRow[]): DashboardEdgeRow[] {
  if (!edges.length) return []
  if (edgesHaveEndpoints(edges)) return edges
  const valid = edges.filter((e): e is DashboardEdgeRow => edgeEndpoints(e) !== null)
  return valid
}

/**
 * Merge bootstrap/hydrate edge payloads into the store.
 * Prefer a successful incoming fetch; never replace a valid store list with empty/poisoned data.
 */
export function mergeEdgesIntoStore(
  previous: DashboardEdgeRow[],
  incoming: DashboardEdgeRow[]
): DashboardEdgeRow[] {
  const prev = edgesForStore(previous)
  const next = edgesForStore(incoming)
  const prevOk = prev.length > 0 && edgesHaveEndpoints(prev)
  const nextOk = next.length > 0 && edgesHaveEndpoints(next)
  if (nextOk) return next
  if (prevOk) return prev
  return next
}

/** How many edges touch at least one active idea (dashboard/graph wiring sanity check). */
export function countEdgesTouchingIdeas(
  ideas: DashboardActiveIdeaRow[],
  edges: DashboardEdgeRow[]
): number {
  const active = new Set(ideas.map(i => normIdeaId(i.id)))
  let n = 0
  for (const edge of edges) {
    const ep = edgeEndpoints(edge)
    if (!ep) continue
    if (active.has(normIdeaId(ep.source)) || active.has(normIdeaId(ep.target))) n++
  }
  return n
}

export type IdeaLabelMaps = {
  rawById: Map<string, string>
  statusById: Map<string, string>
  idByNorm: Map<string, string>
}

export function buildIdeaLabelMaps(
  ideas: DashboardActiveIdeaRow[],
  edgeNeighborIdeas: DashboardActiveIdeaRow[] = []
): IdeaLabelMaps {
  const rawById = new Map<string, string>()
  const statusById = new Map<string, string>()
  const idByNorm = new Map<string, string>()

  for (const idea of [...ideas, ...edgeNeighborIdeas]) {
    if (!idea?.id) continue
    const norm = normIdeaId(idea.id)
    rawById.set(norm, idea.raw_content ?? 'Linked thought')
    statusById.set(norm, (idea.status ?? 'raw') as string)
    idByNorm.set(norm, idea.id)
  }

  return { rawById, statusById, idByNorm }
}

export function labelForIdeaId(maps: IdeaLabelMaps, ideaId: string): string {
  return maps.rawById.get(normIdeaId(ideaId)) ?? 'Linked thought'
}

/** Canonical id string for maps keyed by normIdeaId (UUID case-safe). */
export function canonicalIdeaId(
  norm: string,
  labels: IdeaLabelMaps,
  canonicalId: Map<string, string>,
  fallback: string
): string {
  return canonicalId.get(norm) ?? labels.idByNorm.get(norm) ?? fallback
}
