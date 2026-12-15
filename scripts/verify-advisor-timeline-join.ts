/**
 * Confirm Advisor idea_progressions land on the thread Timeline join
 * and that developments-only ideas are unchanged.
 *
 *   npx tsx scripts/verify-advisor-timeline-join.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import {
  loadDevelopmentsForThreadIdeas,
  projectIdeaProgressionForTimeline,
} from '../lib/threads/developments'

config({ path: '.env.local' })

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

const AEVRON_DISTRIBUTION_TITLE = 'Aevron distrubution'

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}

function mapperUnit() {
  const projected = projectIdeaProgressionForTimeline({
    id: 'p1',
    idea_id: 'i1',
    agent_type: 'advisor',
    created_at: '2026-08-24T00:00:00Z',
    step_number: 1,
    output: {
      recommendation: 'reframe',
      recommendation_reasoning: 'Distribution is a motion problem, not a course.',
      graph_references: ['Cold outreach overdue (91%)', 'Positioning vs Notion (84%)'],
      what_to_find_out_first: 'Pick one outreach type and define a success condition.',
    },
  })
  assert(projected, 'advisor payload must project')
  assert(projected.triggered_by === 'advisor', 'triggered_by advisor')
  assert(
    projected.opening_paragraph?.includes('Distribution is a motion problem'),
    'opening uses reasoning'
  )
  assert(
    projected.suggested_angles?.includes('91%'),
    'graph_references become angles'
  )
  assert(
    projected.questions_to_explore?.[0]?.includes('success condition'),
    'find-out-first becomes a question'
  )
  assert(
    projectIdeaProgressionForTimeline({
      id: 'p2',
      idea_id: 'i1',
      agent_type: 'developer',
      created_at: '2026-08-24T00:00:00Z',
      output: { opening_paragraph: 'should skip' },
    }) === null,
    'developer progressions must not project (developments table owns them)'
  )
  console.log('PASS mapper unit')
}

async function liveJoin() {
  const sb = admin()
  const { data: thread, error: threadErr } = await sb
    .from('threads')
    .select('id')
    .eq('title', AEVRON_DISTRIBUTION_TITLE)
    .maybeSingle()
  assert(!threadErr && thread?.id, threadErr?.message ?? 'Aevron distribution thread missing')
  const { data: members } = await sb
    .from('thread_memberships')
    .select('idea_id')
    .eq('thread_id', thread.id)
  const memberIds = (members ?? []).map((m) => m.idea_id as string)
  assert(memberIds.length >= 1, 'thread has no members')
  const ideaId = memberIds[0]

  const { count: devCount } = await sb
    .from('developments')
    .select('id', { count: 'exact', head: true })
    .eq('idea_id', ideaId)
  assert(devCount === 0, `expected 0 developments rows, got ${devCount}`)

  const byIdea = await loadDevelopmentsForThreadIdeas(sb, memberIds)
  const rows = byIdea.get(ideaId) ?? []
  assert(rows.length >= 1, `expected projected advisor row, got ${rows.length}`)
  assert(rows[0].triggered_by === 'advisor', `triggered_by=${rows[0].triggered_by}`)
  assert(
    Boolean(rows[0].opening_paragraph && rows[0].opening_paragraph.length > 40),
    'opening_paragraph populated from Advisor output'
  )
  assert(
    (rows[0].suggested_angles ?? '').includes('%') ||
      (rows[0].suggested_angles ?? '').length > 20,
    'connected captures/confidence survived as angles'
  )
  console.log(
    'PASS Aevron distribution join',
    `opening=${rows[0].opening_paragraph?.slice(0, 72)}…`,
    `angles=${(rows[0].suggested_angles ?? '').split('\n\n').length}`
  )

  const extraIds = [
    '00000000-0000-4000-8000-000000000001',
    '00000000-0000-4000-8000-000000000002',
  ]
  for (const extraId of extraIds) {
    const extra = (await loadDevelopmentsForThreadIdeas(sb, [extraId])).get(extraId) ?? []
    assert(
      extra.some((row) => row.triggered_by === 'advisor' && row.opening_paragraph),
      `advisor idea ${extraId} missing from join`
    )
    console.log(`PASS extra advisor idea ${extraId.slice(0, 8)} rows=${extra.length}`)
  }

  const { data: sampleDev } = await sb
    .from('developments')
    .select('idea_id, triggered_by')
    .in('triggered_by', ['capture', 'explorer_live', 'signal', 'cron'])
    .limit(12)

  const byTrigger = new Map<string, string>()
  for (const row of sampleDev ?? []) {
    const trigger = row.triggered_by as string
    if (!byTrigger.has(trigger)) byTrigger.set(trigger, row.idea_id as string)
  }
  for (const [trigger, ideaId] of byTrigger) {
    const list = (await loadDevelopmentsForThreadIdeas(sb, [ideaId])).get(ideaId) ?? []
    assert(
      list.some((d) => d.triggered_by === trigger && d.opening_paragraph),
      `${trigger} development still returned`
    )
    console.log(`PASS ${trigger} developments still joined (${list.length} rows)`)
  }

  const { data: signalRow } = await sb
    .from('developments')
    .select('idea_id')
    .eq('triggered_by', 'signal')
    .limit(1)
    .maybeSingle()
  if (signalRow?.idea_id) {
    const signalList =
      (await loadDevelopmentsForThreadIdeas(sb, [signalRow.idea_id as string])).get(
        signalRow.idea_id as string
      ) ?? []
    assert(
      signalList.some((row) => row.triggered_by === 'signal'),
      'signal development dropped from join'
    )
    console.log(`PASS signal developments still joined (${signalList.length} rows)`)
  }

  const empty = await loadDevelopmentsForThreadIdeas(sb, [])
  assert(empty.size === 0, 'empty idea list stays empty')
}

async function main() {
  mapperUnit()
  await liveJoin()
  console.log('ALL PASS')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
