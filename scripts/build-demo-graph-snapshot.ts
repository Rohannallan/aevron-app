/**
 * Builds a frozen demo graph snapshot from a point-in-time export.
 * Re-run only when intentionally refreshing the demo baseline — never reads live DB.
 * The committed snapshot must stay a public sample. Do not commit an export of a real account.
 *
 * Usage:
 *   npx tsx scripts/build-demo-graph-snapshot.ts
 *   DEMO_GRAPH_EXPORT=exports/knowledge-graph.json DEMO_WORTHY_EXPORT=exports/graph-edges-demo-worthy.json npx tsx scripts/build-demo-graph-snapshot.ts
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const GRAPH_EXPORT = resolve(ROOT, process.env.DEMO_GRAPH_EXPORT ?? 'exports/knowledge-graph.json')
const DEMO_WORTHY = resolve(ROOT, process.env.DEMO_WORTHY_EXPORT ?? 'exports/graph-edges-demo-worthy.json')
const OUTPUT = resolve(ROOT, 'lib/demo/graph-snapshot.json')

type ExportNode = {
  id: string
  raw_content: string
  status: string | null
  themes: string[] | null
  connection_count: number
  contradiction_flag: boolean
  idea_intent?: string | null
  posture?: string | null
  created_at: string
  is_parent?: boolean
  is_child?: boolean
  parent_idea_id?: string | null
  project_name?: string | null
}

type ExportEdge = {
  id: string
  source_idea_id: string
  target_idea_id: string
  strength_score: number
  contradiction: boolean
  insight: string | null
  insight_score: number | null
  relationship_type: string | null
  feedback: string | null
}

type ExportDevelopment = {
  id: string
  idea_id: string
  opening_paragraph: string
  suggested_angles: string
  questions_to_explore: string[]
  generated_at: string
  version_number: number
  is_latest: boolean
  development_mode: 'generative' | 'analytical' | 'conceptual' | null
}

type DemoWorthyEdge = {
  rank: number
  source_thought: string
  target_thought: string
  strength_score: number
  insight_score: number
  insight: string
  contradiction: boolean
}

function norm(text: string): string {
  return text.toLowerCase().replace(/["']/g, '').replace(/\s+/g, ' ').trim()
}

function isStructuralEdge(relationshipType: string | null | undefined): boolean {
  const t = relationshipType?.toLowerCase() ?? ''
  return t === 'sibling' || t === 'child-parent' || t === 'parent-child'
}

function findNode(nodes: ExportNode[], thoughtSnippet: string): ExportNode | null {
  const normalized = norm(thoughtSnippet)
  const key = normalized.slice(0, 30)
  const matches = nodes.filter((node) => norm(node.raw_content).includes(key))
  if (matches.length === 1) return matches[0]
  if (matches.length > 1) {
    return matches.sort((a, b) => norm(b.raw_content).length - norm(a.raw_content).length)[0]
  }

  const parts = thoughtSnippet.split('/').map((part) => part.trim()).filter(Boolean)
  for (const part of parts) {
    const partKey = norm(part).slice(0, 25)
    const partMatches = nodes.filter((node) => norm(node.raw_content).includes(partKey))
    if (partMatches.length === 1) return partMatches[0]
  }

  return null
}

function main() {
  const graph = JSON.parse(readFileSync(GRAPH_EXPORT, 'utf8')) as {
    exported_at: string
    user: { id: string; email: string }
    nodes: ExportNode[]
    edges: ExportEdge[]
    developments: ExportDevelopment[]
  }
  const demo = JSON.parse(readFileSync(DEMO_WORTHY, 'utf8')) as {
    edges: DemoWorthyEdge[]
  }

  const developmentByIdeaId = new Map(
    graph.developments.filter((d) => d.is_latest).map((d) => [d.idea_id, d])
  )

  const ideas = graph.nodes.map((node) => ({
    id: node.id,
    raw_content: node.raw_content,
    status: node.status,
    themes: node.themes,
    contradiction_flag: node.contradiction_flag,
    idea_intent: node.idea_intent ?? null,
    posture: node.posture ?? null,
    created_at: node.created_at,
    last_agent_run: developmentByIdeaId.get(node.id)?.generated_at ?? null,
    user_id: 'demo',
    connection_count: node.connection_count,
    // Flatten hierarchy — demo shows semantic connections only, no cluster collapse.
    is_parent: false,
    is_child: false,
    parent_idea_id: null,
    project_name: node.project_name ?? null,
  }))

  const semanticEdges = graph.edges.filter((edge) => !isStructuralEdge(edge.relationship_type))
  const droppedStructural = graph.edges.length - semanticEdges.length

  const demoOverrides = new Map<string, DemoWorthyEdge>()
  const demoPriorityEdgeIds: string[] = []
  const demoPriorityNodeIds = new Set<string>()

  for (const worthy of demo.edges) {
    const source = findNode(graph.nodes, worthy.source_thought)
    const target = findNode(graph.nodes, worthy.target_thought)
    if (!source || !target) {
      console.warn(`[demo-snapshot] Could not match demo-worthy rank ${worthy.rank}`)
      continue
    }

    const match = semanticEdges.find(
      (edge) =>
        (edge.source_idea_id === source.id && edge.target_idea_id === target.id) ||
        (edge.source_idea_id === target.id && edge.target_idea_id === source.id)
    )
    if (!match) {
      console.warn(`[demo-snapshot] No edge between matched nodes for rank ${worthy.rank}`)
      continue
    }

    demoOverrides.set(match.id, worthy)
    demoPriorityEdgeIds.push(match.id)
    demoPriorityNodeIds.add(source.id)
    demoPriorityNodeIds.add(target.id)
  }

  const edges = semanticEdges.map((edge) => {
    const override = demoOverrides.get(edge.id)
    if (!override) {
      return {
        id: edge.id,
        source_idea_id: edge.source_idea_id,
        target_idea_id: edge.target_idea_id,
        strength_score: edge.strength_score,
        contradiction: edge.contradiction,
        insight: edge.insight,
        insight_score: edge.insight_score,
        feedback: edge.feedback as 'helpful' | 'not_helpful' | null,
        relationship_type: edge.relationship_type,
      }
    }

    return {
      id: edge.id,
      source_idea_id: edge.source_idea_id,
      target_idea_id: edge.target_idea_id,
      strength_score: Math.max(edge.strength_score ?? 0, override.strength_score, 0.95),
      contradiction: override.contradiction,
      insight: override.insight,
      insight_score: Math.max(edge.insight_score ?? 0, override.insight_score, 0.9),
      feedback: edge.feedback as 'helpful' | 'not_helpful' | null,
      relationship_type: edge.relationship_type,
    }
  })

  const developments = graph.developments
    .filter((d) => d.is_latest)
    .map((d) => ({
      id: d.id,
      idea_id: d.idea_id,
      suggested_angles: d.suggested_angles,
      opening_paragraph: d.opening_paragraph,
      questions_to_explore: d.questions_to_explore,
      development_mode: d.development_mode,
      mode_output: null,
      generated_at: d.generated_at,
      version_number: d.version_number,
      is_latest: d.is_latest,
      triggered_by: null,
      triggered_score: null,
      feedback: null,
    }))

  const snapshot = {
    frozen_at: graph.exported_at,
    source_user_id: 'demo',
    idea_count: ideas.length,
    edge_count: edges.length,
    development_count: developments.length,
    demo_priority_edge_ids: demoPriorityEdgeIds,
    demo_priority_node_ids: [...demoPriorityNodeIds],
    ideas,
    edges,
    developments,
  }

  writeFileSync(OUTPUT, `${JSON.stringify(snapshot, null, 2)}\n`)
  console.log(`Wrote ${OUTPUT}`)
  console.log(
    `  ${ideas.length} ideas, ${edges.length} edges, ${developments.length} developments`
  )
  console.log(`  ${demoPriorityEdgeIds.length} demo-priority edges patched`)
  console.log(`  ${demoPriorityNodeIds.size} demo-priority nodes highlighted`)
  console.log(`  ${droppedStructural} structural edges excluded`)
}

main()
