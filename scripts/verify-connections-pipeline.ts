/**
 * Verify where connections drop: DB → bootstrapApp → view model → (simulated) store.
 * Usage: npx tsx scripts/verify-connections-pipeline.ts [userId]
 */
import { config } from 'dotenv'
config({ path: '.env.local' })

import { createClient } from '@supabase/supabase-js'
import { bootstrapApp } from '../lib/data/bootstrap-app'
import { bootstrapDashboardCore } from '../lib/data/bootstrap-dashboard-core'
import { buildDashboardViewModel } from '../lib/dashboard/build-dashboard-view-model'
import {
  countEdgesTouchingIdeas,
  edgesForStore,
  edgesHaveEndpoints,
} from '../lib/dashboard/wire-edges'
import { fetchActiveEdgesForUser } from '../lib/data/fetch-scoped-bootstrap-rows'
import { selectGraphSnapshot } from '../lib/stores/app-selectors'

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !serviceKey || !anonKey) {
    console.error('Need NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SUPABASE_ANON_KEY')
    process.exit(1)
  }

  const svc = createClient(url, serviceKey)
  let userId = process.argv[2]?.trim()
  if (!userId) {
    const { data } = await svc.from('ideas').select('user_id').limit(1).single()
    userId = data?.user_id
  }
  if (!userId) {
    console.error('No userId')
    process.exit(1)
  }

  console.log('═══ Layer 1: DB (service role, bypasses RLS) ═══')
  const { count: dbEdgeCount } = await svc
    .from('knowledge_graph_edges')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .is('archived_at', null)
  const coreSvc = await bootstrapDashboardCore(svc, userId)
  console.log(`  activeIdeas: ${coreSvc.activeIdeas.length}`)
  console.log(`  DB active edge count: ${dbEdgeCount ?? '?'}`)
  console.log(`  edges from fetchActiveEdgesForUser: ${coreSvc.edges.length}`)
  const orphanEdges =
    dbEdgeCount != null ? Math.max(0, dbEdgeCount - coreSvc.edges.length) : 0
  if (orphanEdges > 0) {
    console.log(
      `  edges not wired (${orphanEdges}): endpoints outside active ideas (expected, not truncation)`
    )
  }
  if (coreSvc.edges.length > 0 && coreSvc.edges.length % 1000 === 0 && (dbEdgeCount ?? 0) > coreSvc.edges.length) {
    console.log('  ⚠ Possible 1k truncation — confirm fetchActiveEdgesForUser paginates')
  }
  console.log(`  wired (touch active): ${countEdgesTouchingIdeas(coreSvc.activeIdeas, coreSvc.edges)}`)

  console.log('\n═══ Layer 2: bootstrapApp (service role) ═══')
  const dataSvc = await bootstrapApp(svc, userId)
  const storedSvc = edgesForStore(dataSvc.edges)
  console.log(`  edges raw: ${dataSvc.edges.length} → edgesForStore: ${storedSvc.length}`)
  console.log(`  edgesHaveEndpoints: ${edgesHaveEndpoints(storedSvc)}`)

  console.log('\n═══ Layer 3: View model (NOT Zustand — pure function) ═══')
  const view = buildDashboardViewModel(
    dataSvc.activeIdeas,
    storedSvc,
    dataSvc.developments,
    dataSvc.trashedIdeas,
    null,
    dataSvc.edgeNeighborIdeas
  )
  const withConn = view.allIdeas.filter(i => i.connectionCount > 0).length
  const withList = view.allIdeas.filter(i => i.connections.length > 0).length
  console.log(`  ideasWithConnections: ${withConn} / ${view.allIdeas.length}`)
  console.log(`  ideas with connections[]: ${withList}`)

  const countWithoutPopover = view.allIdeas.filter(
    i => i.connectionCount > 0 && i.connections.length === 0
  ).length
  if (countWithoutPopover > 0) {
    console.log(
      `  ⚠ ${countWithoutPopover} ideas: connection_count > 0 but popover list empty (edges not loaded or filtered)`
    )
  }
  const graph = selectGraphSnapshot(
    {
      activeIdeas: dataSvc.activeIdeas,
      edgeNeighborIdeas: dataSvc.edgeNeighborIdeas,
      edges: storedSvc,
      developments: dataSvc.developments,
    },
    userId
  )
  console.log(`  graph drawable edges: ${graph.edges.length}`)

  if (storedSvc.length > 0 && withConn === 0) {
    console.log('\n  ⚠ BUG in buildDashboardViewModel / wire-edges (not Zustand)')
  }

  console.log('\n═══ Layer 4: Client RLS simulation (anon, no session) ═══')
  const anon = createClient(url, anonKey)
  const coreAnon = await bootstrapDashboardCore(anon, userId)
  console.log(`  activeIdeas (anon): ${coreAnon.activeIdeas.length}`)
  console.log(`  edges (anon): ${coreAnon.edges.length}`)
  if (coreAnon.activeIdeas.length === 0 && coreSvc.activeIdeas.length > 0) {
    console.log('  → RLS blocks ideas for unauthenticated client')
  }
  if (coreAnon.edges.length === 0 && coreSvc.edges.length > 0) {
    console.log('  → RLS blocks edges for unauthenticated client (typical bootstrapApp client failure)')
  }

  console.log('\n═══ Layer 5: Simulated Zustand store write ═══')
  const poisoned = [{ id: 'x', source_idea_id: null, target_idea_id: null }] as unknown as typeof storedSvc
  const fromPoisoned = edgesForStore(poisoned)
  console.log(`  poisoned edge row → edgesForStore: ${fromPoisoned.length} (store would show 0)`)

  const emptyHydrate = edgesForStore([])
  console.log(`  empty hydrate → loadState would be idle, triggers client bootstrap`)

  console.log('\n═══ Verdict ═══')
  if (coreSvc.edges.length > 0 && withConn > 0 && coreAnon.edges.length === 0) {
    console.log(
      '  Data + view model OK with service role.\n' +
        '  Empty connections in UI are almost certainly:\n' +
        '    • client bootstrapApp running without auth (RLS), OR\n' +
        '    • Zustand store.edges empty / never reaching ready with edges, OR\n' +
        '    • AppStoreProvider stuck on loadState=loading after failed silent bootstrap.\n' +
        '  NOT a bug in buildDashboardViewModel if ideasWithConnections > 0 above.'
    )
  } else if (coreSvc.edges.length > 0 && withConn === 0) {
    console.log('  Bug is in view model wiring (between bootstrap and UI props).')
  } else if (coreSvc.edges.length === 0) {
    console.log('  No edges in DB for active ideas — connector/tagger, not bootstrap/Zustand.')
  } else {
    console.log('  See layer logs above.')
  }
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
