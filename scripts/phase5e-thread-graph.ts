/**
 * Phase 5e — graph thread-membership join + contradiction/unthreaded visuals.
 * Read-only against live memberships. Dedicated fixture for style predicates.
 *
 *   npx tsx scripts/phase5e-thread-graph.ts
 */
import { config } from 'dotenv'
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { bootstrapDashboardCore } from '../lib/data/bootstrap-dashboard-core'
import { buildDashboardViewModel } from '../lib/dashboard/build-dashboard-view-model'
import { selectGraphSnapshot } from '../lib/stores/app-selectors'
import { buildGraph } from '../app/(main)/graph/_components/graph-data-adapter'
import { computeBaseEdgeStyle } from '../app/(main)/graph/_components/graph-edge-style'
import type { EdgeStyleContext } from '../app/(main)/graph/_components/graph-edge-style'
import type { RenderEdge } from '../app/(main)/graph/_components/graph-types'
import {
  isCrossThreadContradiction,
  isInThreadContradiction,
} from '../app/(main)/graph/_components/graph-thread'

config({ path: '.env.local' })

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

const STYLE_CTX: EdgeStyleContext = {
  selectedNodeId: null,
  selectedNodeColor: null,
  contradictionNodeIds: new Set(),
  contraFilter: false,
  evidenceFilter: 'all',
  evidenceNodeIds: new Set(),
  hoveredEdgeKey: null,
  hasHighlight: false,
  highlightT: 0,
  highlightedIds: new Set(),
  discoveryT: 1,
  bridgePulse: 0,
  bridgeEdgeKey: null,
  edgeRevealT: () => 1,
  focusedNodeIds: new Set(),
}

function renderEdge(partial: Partial<RenderEdge> & Pick<RenderEdge, 'contradiction'>): RenderEdge {
  return {
    key: 'e1',
    originalId: 'e1',
    source: 'a',
    target: 'b',
    strength_score: 0.5,
    relationship_type: null,
    curvature: 0.15,
    rerouted: false,
    strengthTier: 'medium',
    source_thread_id: null,
    target_thread_id: null,
    ...partial,
  }
}

function sourceContracts() {
  const types = readFileSync('app/(main)/graph/_components/graph-types.ts', 'utf8')
  assert(types.includes('thread_id: string | null'), 'GraphNode/NodeAttributes must carry thread_id')
  assert(types.includes('source_thread_id: string | null'), 'edges must carry source_thread_id')
  assert(types.includes('target_thread_id: string | null'), 'edges must carry target_thread_id')

  const selector = readFileSync('lib/stores/app-selectors.ts', 'utf8')
  assert(selector.includes('threadMemberships'), 'selectGraphSnapshot must read threadMemberships')

  const edgeStyle = readFileSync('app/(main)/graph/_components/graph-edge-style.ts', 'utf8')
  assert(edgeStyle.includes('isInThreadContradiction'), 'getEdgeStyle must split in-thread contradictions')
  assert(edgeStyle.includes('isCrossThreadContradiction'), 'getEdgeStyle must split cross-thread contradictions')

  const overlay = readFileSync('app/(main)/graph/_components/GraphOverlayCanvas.tsx', 'utf8')
  assert(overlay.includes('thread_id == null'), 'unthreaded glyph must key off thread_id === null')

  const legend = readFileSync('app/(main)/graph/_components/KnowledgeGraph.tsx', 'utf8')
  assert(legend.includes('Unthreaded'), 'legend must include unthreaded')
  assert(legend.includes('In-thread contradiction'), 'legend must split in-thread contradiction')
  assert(legend.includes('Cross-thread contradiction'), 'legend must split cross-thread contradiction')
  assert(!legend.includes("borderBottom: '1px dashed"), 'Weak must not be a dashed legend swatch')
  assert(legend.includes('CLUSTER BREAKDOWN'), 'Insights cluster breakdown must remain')
  console.log('  source contracts: ok')
}

function styleFixture() {
  const inThread = computeBaseEdgeStyle(
    renderEdge({
      contradiction: true,
      source_thread_id: 't1',
      target_thread_id: 't1',
    }),
    '#8b5cf6',
    false,
    STYLE_CTX
  )
  const crossThread = computeBaseEdgeStyle(
    renderEdge({
      contradiction: true,
      source_thread_id: 't1',
      target_thread_id: 't2',
    }),
    '#8b5cf6',
    false,
    STYLE_CTX
  )
  const unthreadedContra = computeBaseEdgeStyle(
    renderEdge({
      contradiction: true,
      source_thread_id: 't1',
      target_thread_id: null,
    }),
    '#8b5cf6',
    false,
    STYLE_CTX
  )
  const weak = computeBaseEdgeStyle(
    renderEdge({
      contradiction: false,
      strengthTier: 'weak',
      relationship_type: 'supports',
    }),
    '#8b5cf6',
    false,
    STYLE_CTX
  )
  const implied = computeBaseEdgeStyle(
    renderEdge({
      contradiction: false,
      relationship_type: 'similar',
    }),
    '#8b5cf6',
    false,
    STYLE_CTX
  )

  assert(isInThreadContradiction(renderEdge({ contradiction: true, source_thread_id: 't1', target_thread_id: 't1' })))
  assert(isCrossThreadContradiction(renderEdge({ contradiction: true, source_thread_id: 't1', target_thread_id: 't2' })))
  assert(!inThread.dashed, 'in-thread contradiction must be solid')
  assert(crossThread.dashed, 'cross-thread contradiction must be dashed')
  assert(unthreadedContra.dashed, 'one-null contradiction must count as cross-thread')
  assert(inThread.color !== crossThread.color, 'contradiction colors must differ')
  assert(!weak.dashed, 'typed weak edges stay solid')
  assert(implied.dashed, 'similar is implied dashed')
  console.log('  style fixture: ok')
}

function snapshotFixture() {
  const snapshot = selectGraphSnapshot(
    {
      activeIdeas: [
        {
          id: 'idea-threaded',
          raw_content: 'threaded',
          created_at: new Date().toISOString(),
        },
        {
          id: 'idea-bare',
          raw_content: 'bare',
          created_at: new Date().toISOString(),
        },
      ] as never,
      edgeNeighborIdeas: [],
      edges: [
        {
          id: 'edge-1',
          source_idea_id: 'idea-threaded',
          target_idea_id: 'idea-bare',
          strength_score: 0.4,
          contradiction: true,
        },
      ] as never,
      developments: [],
      threadMemberships: [
        { idea_id: 'idea-threaded', thread_id: 'thread-listed', position: 0 },
      ],
    },
    'user-1'
  )

  const threaded = snapshot.ideas.find(i => i.id === 'idea-threaded')
  const bare = snapshot.ideas.find(i => i.id === 'idea-bare')
  assert(threaded?.thread_id === 'thread-listed', 'snapshot threaded idea missing thread_id')
  assert(bare?.thread_id == null, 'snapshot unthreaded idea should be null')

  const graph = buildGraph(snapshot.ideas, snapshot.edges, new Set())
  assert(graph.getNodeAttributes('idea-threaded').thread_id === 'thread-listed')
  assert(graph.getNodeAttributes('idea-bare').thread_id == null)
  let found = false
  graph.forEachEdge((_key, attrs) => {
    found = true
    assert(attrs.source_thread_id === 'thread-listed')
    assert(attrs.target_thread_id == null)
    assert(isCrossThreadContradiction(attrs))
  })
  assert(found, 'expected one snapshot edge')
  console.log('  snapshot fixture: ok')
}

async function liveJoin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    console.log('  skip live DB (missing env)')
    return
  }

  const sb = createClient(url, key)
  const { data: mem } = await sb.from('thread_memberships').select('user_id').limit(1)
  const userId = mem?.[0]?.user_id as string | undefined
  if (!userId) {
    console.log('  skip live DB (no memberships)')
    return
  }

  const core = await bootstrapDashboardCore(sb, userId)
  const view = buildDashboardViewModel(
    core.activeIdeas,
    core.edges,
    core.developments,
    core.trashedIdeas,
    null,
    core.edgeNeighborIdeas,
    Date.now(),
    core.bridgeDevelopments,
    core.latestProgressions,
    core.threadMemberships,
    core.threads
  )
  const snapshot = selectGraphSnapshot(
    {
      activeIdeas: core.activeIdeas,
      edgeNeighborIdeas: core.edgeNeighborIdeas,
      edges: core.edges,
      developments: core.developments,
      threadMemberships: core.threadMemberships,
    },
    userId
  )

  const viewById = new Map(view.allIdeas.map(i => [i.id, i.thread_id]))
  let compared = 0
  for (const idea of snapshot.ideas) {
    if (!viewById.has(idea.id)) continue
    assert(
      idea.thread_id === viewById.get(idea.id),
      `thread_id mismatch vs dashboard for ${idea.id}`
    )
    compared += 1
  }

  const graph = buildGraph(snapshot.ideas, snapshot.edges, new Set())
  let inThreadContra = 0
  let crossThreadContra = 0
  graph.forEachEdge((_key, attrs, source, target) => {
    const sourceThread = graph.getNodeAttributes(source).thread_id
    const targetThread = graph.getNodeAttributes(target).thread_id
    assert(attrs.source_thread_id === sourceThread, 'edge source_thread_id drifted from node')
    assert(attrs.target_thread_id === targetThread, 'edge target_thread_id drifted from node')
    if (isInThreadContradiction(attrs)) inThreadContra += 1
    else if (isCrossThreadContradiction(attrs)) crossThreadContra += 1
  })

  let unthreaded = 0
  graph.forEachNode((_id, attrs) => {
    if (attrs.thread_id == null) unthreaded += 1
  })

  console.log(
    JSON.stringify(
      {
        userIdPrefix: userId.slice(0, 8),
        ideasCompared: compared,
        snapshotIdeas: snapshot.ideas.length,
        snapshotEdges: snapshot.edges.length,
        unthreadedNodes: unthreaded,
        inThreadContradictions: inThreadContra,
        crossThreadContradictions: crossThreadContra,
      },
      null,
      2
    )
  )
  console.log('  live join: ok')
}

async function main() {
  console.log('═══ Phase 5e thread graph ═══')
  sourceContracts()
  styleFixture()
  snapshotFixture()
  await liveJoin()
  console.log('PASS phase 5e thread graph')
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
