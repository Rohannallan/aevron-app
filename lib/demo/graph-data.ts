import type { Development } from '@/app/(main)/dashboard/_components/types'
import type { EdgeProp, IdeaProp } from '@/app/(main)/graph/_components/graph-types'
import snapshot from './graph-snapshot.json'

/**
 * Frozen demo graph — loaded exclusively from lib/demo/graph-snapshot.json.
 *
 * This is a public sample corpus (see frozen_at). It does not query Supabase,
 * subscribe to live graph sync, or read any account at runtime.
 * Replace it only by intentionally re-running:
 * npx tsx scripts/build-demo-graph-snapshot.ts
 * Do not commit a snapshot built from a real account.
 */
export const DEMO_SNAPSHOT_FROZEN_AT = snapshot.frozen_at
export const DEMO_SNAPSHOT_SOURCE_USER_ID = snapshot.source_user_id
export const DEMO_PRIORITY_EDGE_IDS = new Set(snapshot.demo_priority_edge_ids)
export const DEMO_PRIORITY_NODE_IDS = new Set(snapshot.demo_priority_node_ids)

export function getDemoIdeas(): IdeaProp[] {
  return snapshot.ideas as IdeaProp[]
}

export function getDemoEdges(): EdgeProp[] {
  return snapshot.edges as EdgeProp[]
}

export function getDemoDevelopments(): Development[] {
  return snapshot.developments as Development[]
}

/** Production KnowledgeGraph highlight set — dims non-demo nodes, boosts demo cluster. */
export function getDemoPriorityHighlightedIds(): Set<string> {
  return new Set(snapshot.demo_priority_node_ids)
}

export const DEMO_IDEA_COUNT = snapshot.idea_count
export const DEMO_EDGE_COUNT = snapshot.edge_count
export const DEMO_SURFACED_COUNT = snapshot.demo_priority_edge_ids.length

/** Understated proof stats for the onboarding documentary panel. */
export function getDemoStats() {
  const ideas = snapshot.ideas as IdeaProp[]
  const contradictionCount = ideas.filter(i => i.contradiction_flag).length
  const themeCount = new Set(ideas.flatMap(i => i.themes ?? [])).size
  return {
    thoughtCount: snapshot.idea_count,
    connectionCount: snapshot.edge_count,
    contradictionCount,
    themeCount,
    surfacedCount: snapshot.demo_priority_edge_ids.length,
  }
}

/** First demo-worthy node — focus target for the corpus map. */
export function getDemoFocusNodeId(): string {
  return snapshot.demo_priority_node_ids[0]
}
