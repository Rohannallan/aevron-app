/**
 * Phase 5c-i — dashboard bootstrap thread-membership join.
 *
 *   npx tsx scripts/phase5c-i-thread-bootstrap.ts
 *
 * Read-only. Uses service role against existing rows; does not insert.
 */
import { config } from 'dotenv'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { bootstrapDashboardCore } from '../lib/data/bootstrap-dashboard-core'
import { buildDashboardViewModel } from '../lib/dashboard/build-dashboard-view-model'
import { THREAD_LIST_SELECT } from '../lib/threads/list'
import type { ThreadListItem } from '../lib/threads/types'

config({ path: '.env.local' })

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

const THREAD_LIST_ITEM_KEYS: (keyof ThreadListItem)[] = [
  'id',
  'title',
  'live_question',
  'open_tensions',
  'resolved_fronts',
  'capture_count',
  'status',
  'priority',
  'target_date',
  'declared',
  'declared_at',
  'last_activity_at',
  'synthesis_updated_at',
  'at_risk',
  'risk_tension_age_days',
  'risk_pivot_ratio',
  'days_until_target',
]

const PAGE_SELECT =
  'id, title, live_question, open_tensions, resolved_fronts, capture_count, status, priority, target_date, declared, declared_at, last_activity_at, synthesis_updated_at'

function viewModelFixture() {
  const threads: ThreadListItem[] = [
    {
      id: 'thread-listed',
      title: 'Listed arc',
      live_question: 'What next?',
      open_tensions: [],
      resolved_fronts: [],
      capture_count: 2,
      status: 'active',
      priority: 'normal',
      target_date: null,
      declared: false,
      declared_at: null,
      last_activity_at: new Date().toISOString(),
      synthesis_updated_at: null,
      at_risk: false,
      risk_tension_age_days: null,
      risk_pivot_ratio: null,
      days_until_target: null,
    },
  ]

  const view = buildDashboardViewModel(
    [
      {
        id: 'idea-threaded',
        raw_content: 'threaded',
        created_at: new Date().toISOString(),
      },
      {
        id: 'idea-archived-thread',
        raw_content: 'archived membership',
        created_at: new Date().toISOString(),
      },
      {
        id: 'idea-bare',
        raw_content: 'not yet threaded',
        created_at: new Date().toISOString(),
      },
    ],
    [],
    [],
    [],
    null,
    [],
    Date.now(),
    [],
    new Map(),
    [
      { idea_id: 'idea-threaded', thread_id: 'thread-listed', position: 0 },
      { idea_id: 'idea-archived-thread', thread_id: 'thread-archived', position: 0 },
    ],
    threads
  )

  const threaded = view.allIdeas.find((i) => i.id === 'idea-threaded')
  const archived = view.allIdeas.find((i) => i.id === 'idea-archived-thread')
  const bare = view.allIdeas.find((i) => i.id === 'idea-bare')

  assert(threaded?.thread_id === 'thread-listed', 'listed membership missing thread_id')
  assert(threaded?.thread?.id === 'thread-listed', 'listed membership missing ThreadListItem')
  assert(archived?.thread_id === 'thread-archived', 'archived membership should still set thread_id')
  assert(archived?.thread == null, 'archived thread must not attach list data')
  assert(bare?.thread_id == null, 'unthreaded idea should have null thread_id')
  assert(bare?.thread == null, 'unthreaded idea should have null thread')
  assert(view.threads.length === 1 && view.threads[0].id === 'thread-listed', 'view.threads pass-through')
  console.log('  view-model fixture: ok')
}

function assertNoDeepViewFetch() {
  const files = [
    'lib/threads/list.ts',
    'lib/data/bootstrap-dashboard-core.ts',
    'lib/dashboard/build-dashboard-view-model.ts',
  ]
  for (const rel of files) {
    const text = readFileSync(join(process.cwd(), rel), 'utf8')
    assert(
      !text.includes("'/api/threads/") &&
        !text.includes('"/api/threads/') &&
        !text.includes('`/api/threads/'),
      `${rel} must not call GET /api/threads/[id]`
    )
  }
  assert(THREAD_LIST_SELECT === PAGE_SELECT, 'THREAD_LIST_SELECT drifted from /threads/page.tsx')
  console.log('  no deep-view fetch + select lockstep: ok')
}

async function main() {
  console.log('═══ Phase 5c-i thread bootstrap ═══')
  viewModelFixture()
  assertNoDeepViewFetch()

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

  const times: number[] = []
  let core = await bootstrapDashboardCore(sb, userId)
  times.push(0)
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now()
    core = await bootstrapDashboardCore(sb, userId)
    times.push(Math.round(performance.now() - t0))
  }
  times.shift()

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

  const membershipByIdea = new Map(
    core.threadMemberships.map((m) => [m.idea_id, m.thread_id])
  )
  const listedThreadIds = new Set(core.threads.map((t) => t.id))

  let matched = 0
  let listedAttach = 0
  let membershipWithoutList = 0
  for (const idea of view.allIdeas) {
    const expected = membershipByIdea.get(idea.id) ?? null
    assert(idea.thread_id === expected, `thread_id mismatch for ${idea.id}`)
    if (expected) {
      matched += 1
      if (listedThreadIds.has(expected)) {
        assert(idea.thread?.id === expected, `missing ThreadListItem on ${idea.id}`)
        listedAttach += 1
      } else {
        assert(idea.thread == null, `unexpected thread attach on ${idea.id}`)
        membershipWithoutList += 1
      }
    } else {
      assert(idea.thread == null, `unthreaded idea ${idea.id} has thread data`)
    }
  }

  for (const thread of core.threads) {
    assert(thread.status !== 'archived' && thread.status !== 'delivered', 'filtered status leaked')
    const keys = Object.keys(thread).sort()
    const expectedKeys = [...THREAD_LIST_ITEM_KEYS].sort()
    assert(
      keys.length === expectedKeys.length && keys.every((k, i) => k === expectedKeys[i]),
      `ThreadListItem keys drifted: ${keys.join(',')}`
    )
    // Risk chips intentionally unset this phase.
    assert(thread.at_risk === false, 'risk chips should stay unset (false) this phase')
    assert(thread.risk_tension_age_days == null, 'risk_tension_age_days should be null this phase')
    assert(thread.risk_pivot_ratio == null, 'risk_pivot_ratio should be null this phase')
    assert(thread.days_until_target == null, 'days_until_target should be null this phase')
  }

  const { data: forbidden } = await sb
    .from('threads')
    .select('id, status')
    .eq('user_id', userId)
    .in('status', ['archived', 'delivered'])
  const forbiddenIds = new Set((forbidden ?? []).map((t) => t.id as string))
  for (const thread of core.threads) {
    assert(!forbiddenIds.has(thread.id), `archived/delivered thread ${thread.id} in bootstrap list`)
  }

  console.log(
    JSON.stringify(
      {
        ideas: core.activeIdeas.length,
        edges: core.edges.length,
        developments: core.developments.length,
        bridges: core.bridgeDevelopments.length,
        neighbors: core.edgeNeighborIdeas.length,
        memberships: core.threadMemberships.length,
        threads: core.threads.length,
        ideasWithThreadId: matched,
        ideasWithListThread: listedAttach,
        membershipsOutsideList: membershipWithoutList,
        afterTimesMs: times,
        afterMedianMs: [...times].sort((a, b) => a - b)[1],
        beforeMedianMs: 1416,
      },
      null,
      2
    )
  )
  console.log('  live join: ok')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
