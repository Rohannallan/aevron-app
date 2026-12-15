/**
 * Diagnose why edges from bootstrap may not appear on dashboard/graph.
 * Usage: npx tsx scripts/diagnose-connections.ts [ideaId]
 */
import { config } from 'dotenv'
config({ path: '.env.local' })

import { createClient } from '@supabase/supabase-js'
import { bootstrapApp } from '../lib/data/bootstrap-app'
import { buildDashboardViewModel } from '../lib/dashboard/build-dashboard-view-model'
import { normIdeaId } from '../lib/dashboard/wire-edges'
import { selectGraphSnapshot } from '../lib/stores/app-selectors'

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  const userId = process.env.BOOTSTRAP_BENCH_USER_ID?.trim()
  const focalId = process.argv[2]?.trim()

  if (!url || !key || !userId) {
    console.error('Need NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, BOOTSTRAP_BENCH_USER_ID')
    process.exit(1)
  }

  const supabase = createClient(url, key)
  const data = await bootstrapApp(supabase, userId)
  const view = buildDashboardViewModel(
    data.activeIdeas,
    data.edges,
    data.developments,
    data.trashedIdeas,
    null,
    data.edgeNeighborIdeas
  )
  const graph = selectGraphSnapshot(
    {
      activeIdeas: data.activeIdeas,
      edgeNeighborIdeas: data.edgeNeighborIdeas,
      edges: data.edges,
      developments: data.developments,
    },
    userId
  )

  const activeNorms = new Set(data.activeIdeas.map(i => normIdeaId(i.id)))
  let matched = 0
  let bothListed = 0
  let drawable = 0
  const nodeNorms = new Set(graph.ideas.map(i => normIdeaId(i.id)))

  for (const e of data.edges) {
    const src = activeNorms.has(normIdeaId(e.source_idea_id))
    const tgt = activeNorms.has(normIdeaId(e.target_idea_id))
    if (src || tgt) matched++
    if (src && tgt) bothListed++
    if (nodeNorms.has(normIdeaId(e.source_idea_id)) && nodeNorms.has(normIdeaId(e.target_idea_id)))
      drawable++
  }

  const withConn = view.allIdeas.filter(i => i.connectionCount > 0).length
  const withList = view.allIdeas.filter(i => i.connections.length > 0).length

  console.log('── Bootstrap ──')
  console.log(`  active ideas:     ${data.activeIdeas.length}`)
  console.log(`  edge neighbors:   ${data.edgeNeighborIdeas.length}`)
  console.log(`  edges:            ${data.edges.length}`)
  console.log(`  edges touching active idea: ${matched}`)
  console.log(`  edges both endpoints active:  ${bothListed}`)
  console.log(`  graph drawable edges:         ${drawable} / ${graph.edges.length} passed filter`)

  console.log('── Dashboard view ──')
  console.log(`  ideas with connectionCount > 0: ${withConn}`)
  console.log(`  ideas with connections[] > 0:   ${withList}`)

  if (focalId) {
    const idea = view.allIdeas.find(i => i.id === focalId)
    const focalEdges = data.edges.filter(
      e => e.source_idea_id === focalId || e.target_idea_id === focalId
    )
    console.log(`── Focal ${focalId} ──`)
    console.log(`  in active list: ${activeNorms.has(normIdeaId(focalId))}`)
    console.log(`  edges in store: ${focalEdges.length}`)
    if (idea) {
      console.log(`  connectionCount: ${idea.connectionCount}`)
      console.log(`  connections[]:   ${idea.connections.length}`)
      console.log(`  status:          ${idea.status}`)
    } else {
      console.log('  not in allIdeas (not active or missing)')
    }
  }

  if (data.edges.length > 0 && withConn === 0) {
    const e0 = data.edges[0]
    const i0 = data.activeIdeas[0]
    console.log('── ID mismatch sample ──')
    console.log(`  edge.source type: ${typeof e0.source_idea_id} val: ${e0.source_idea_id}`)
    console.log(`  idea.id type:     ${typeof i0?.id} val: ${i0?.id}`)
    console.log(`  has source (norm): ${activeNorms.has(normIdeaId(e0.source_idea_id))}`)
  }
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
