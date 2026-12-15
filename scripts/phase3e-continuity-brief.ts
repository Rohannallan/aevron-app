/**
 * Phase 3e — continuity brief direction + cross-link trigger excerpts.
 * Format checks need no API. DB checks use a dedicated tst-* user.
 *
 *   npx tsx scripts/phase3e-continuity-brief.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import {
  buildThreadActivityBrief,
  formatThreadActivityBriefInjection,
} from '../lib/threads/activity-brief'
import type { ThreadActivityEntry } from '../lib/threads/types'
import { snapshotWorldClock } from '../lib/world-clock'

config({ path: '.env.local' })

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

function baseEntry(partial: Partial<ThreadActivityEntry> & { title: string }): ThreadActivityEntry {
  return {
    thread_id: partial.thread_id ?? 't1',
    title: partial.title,
    live_question: partial.live_question ?? 'What is the live question?',
    open_tensions: partial.open_tensions ?? ['tension A'],
    capture_count: partial.capture_count ?? 3,
    last_activity_at: partial.last_activity_at ?? new Date().toISOString(),
    activity_score: partial.activity_score ?? 0.8,
    rank_score: partial.rank_score ?? 0.8,
    priority: partial.priority ?? 'normal',
    target_date: partial.target_date ?? null,
    declared: partial.declared ?? false,
    status: partial.status ?? 'active',
    open_action_items: partial.open_action_items,
    elevated_reason: partial.elevated_reason,
    linked_thread_titles: partial.linked_thread_titles,
    linked_threads: partial.linked_threads,
    recent_direction: partial.recent_direction,
  }
}

function mainFormat() {
  const clock = snapshotWorldClock()
  const withDirection = baseEntry({
    title: 'Nvidia arc',
    recent_direction: 'pivot',
  })
  const withoutDirection = baseEntry({
    thread_id: 't2',
    title: 'New notebook',
    live_question: 'Where does this start?',
    open_tensions: [],
  })
  const injection = formatThreadActivityBriefInjection(
    {
      active: [withDirection, withoutDirection],
      quiet: [],
      archived_count: 0,
      hottest_thread_id: withDirection.thread_id,
    },
    clock
  )

  const nvidiaLine = injection.split('\n').find((l) => l.startsWith('- Nvidia arc'))
  const newLine = injection.split('\n').find((l) => l.startsWith('- New notebook'))
  assert(nvidiaLine?.includes('direction: pivot'), `missing pivot on: ${nvidiaLine}`)
  assert(nvidiaLine?.includes('Q: What is the live question?'), 'live question dropped')
  assert(nvidiaLine?.includes('open: tension A'), 'open tensions dropped')
  assert(!newLine?.includes('direction:'), `direction leaked onto undirected thread: ${newLine}`)
  assert(newLine?.includes('Q: Where does this start?'), 'undirected Q dropped')
  assert(
    injection.includes('Hottest arc: "Nvidia arc" — live question: What is the live question?'),
    'hottest line should stay title + live question only'
  )
  assert(!injection.includes('direction: pivot') || nvidiaLine?.includes('direction: pivot'), 'ok')

  const noLink = formatThreadActivityBriefInjection(
    {
      active: [withoutDirection],
      quiet: [],
      archived_count: 0,
      hottest_thread_id: withoutDirection.thread_id,
    },
    clock
  )
  assert(!noLink.includes(' linked:'), `no-link brief leaked linked clause: ${noLink}`)

  const longTrigger = `${'word '.repeat(80)}end`
  const linkedInjection = formatThreadActivityBriefInjection(
    {
      active: [
        baseEntry({
          title: 'Hiring arc',
          live_question: null,
          open_tensions: [],
          linked_threads: [
            {
              title: 'Remote work',
              trigger_excerpt: `${longTrigger.slice(0, 119)}…`,
            },
          ],
        }),
      ],
      quiet: [],
      archived_count: 0,
      hottest_thread_id: 't1',
    },
    clock
  )
  assert(
    linkedInjection.includes('linked: Remote work (triggered by: "'),
    `cross-link excerpt missing: ${linkedInjection}`
  )
  const excerptMatch = linkedInjection.match(/triggered by: "([^"]*)"/)
  assert(excerptMatch, 'excerpt not quoted')
  assert(
    excerptMatch[1].length <= 120,
    `excerpt too long: ${excerptMatch[1].length}`
  )

  console.log('PASS 3e format')
}

async function mainDb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    console.log('SKIP 3e db (no supabase env)')
    return
  }

  const sb = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const email = `tst-phase3e-${Date.now()}@aevron.test`
  const { data: created, error: createErr } = await sb.auth.admin.createUser({
    email,
    password: `Tst3e-${Date.now()}!aevron`,
    email_confirm: true,
  })
  if (createErr || !created.user) throw new Error(createErr?.message ?? 'createUser failed')
  const userId = created.user.id
  await sb.from('user_profiles').insert({ user_id: userId, onboarding_completed: true })

  const now = new Date().toISOString()
  const { data: threadA, error: aErr } = await sb
    .from('threads')
    .insert({
      user_id: userId,
      title: 'Phase3e directed arc',
      status: 'active',
      priority: 'normal',
      declared: false,
      live_question: 'Does direction land in the brief?',
      open_tensions: ['open tension one'],
      capture_count: 6,
      last_activity_at: now,
    })
    .select('id')
    .single()
  if (aErr || !threadA) throw new Error(aErr?.message ?? 'thread A insert failed')

  const { data: threadB, error: bErr } = await sb
    .from('threads')
    .insert({
      user_id: userId,
      title: 'Phase3e undirected arc',
      status: 'active',
      priority: 'normal',
      declared: false,
      live_question: 'Brand new, no moves yet',
      open_tensions: [],
      capture_count: 1,
      last_activity_at: now,
    })
    .select('id')
    .single()
  if (bErr || !threadB) throw new Error(bErr?.message ?? 'thread B insert failed')

  const { data: threadC, error: cErr } = await sb
    .from('threads')
    .insert({
      user_id: userId,
      title: 'Phase3e isolated arc',
      status: 'active',
      priority: 'normal',
      declared: false,
      live_question: null,
      open_tensions: [],
      capture_count: 2,
      last_activity_at: now,
    })
    .select('id')
    .single()
  if (cErr || !threadC) throw new Error(cErr?.message ?? 'thread C insert failed')

  const longContent = `I have decided the January campaign is the only bet that matters. ${'More context. '.repeat(40)}`
  const { data: idea, error: ideaErr } = await sb
    .from('ideas')
    .insert({
      user_id: userId,
      raw_content: longContent,
      status: 'tagged',
    })
    .select('id')
    .single()
  if (ideaErr || !idea) throw new Error(ideaErr?.message ?? 'idea insert failed')

  const { error: moveErr } = await sb.from('thread_centroid_moves').insert({
    thread_id: threadA.id,
    user_id: userId,
    idea_id: idea.id,
    delta: 0.4,
    capture_count_after: 6,
    direction: 'pivot',
  })
  if (moveErr) throw new Error(moveErr.message)

  const { error: linkErr } = await sb.from('thread_cross_links').insert({
    user_id: userId,
    source_thread_id: threadA.id,
    target_thread_id: threadB.id,
    trigger_idea_id: idea.id,
    layer1_score: 0.7,
    layer2_score: 0.2,
  })
  if (linkErr) throw new Error(linkErr.message)

  const brief = await buildThreadActivityBrief(sb, userId)
  const injection = formatThreadActivityBriefInjection(brief)
  console.log('assembled brief:\n', injection)

  const directed = injection.split('\n').find((l) => l.startsWith('- Phase3e directed arc'))
  const undirected = injection.split('\n').find((l) => l.startsWith('- Phase3e undirected arc'))
  const isolated = injection.split('\n').find((l) => l.startsWith('- Phase3e isolated arc'))

  assert(directed?.includes('direction: pivot'), `directed missing pivot: ${directed}`)
  assert(directed?.includes('Q: Does direction land in the brief?'), 'live question dropped')
  assert(directed?.includes('open: open tension one'), 'open tension dropped')
  assert(
    directed?.includes('linked: Phase3e undirected arc (triggered by: "'),
    `trigger excerpt missing: ${directed}`
  )
  const excerpt = directed?.match(/triggered by: "([^"]*)"/)?.[1] ?? ''
  assert(excerpt.includes('January campaign'), `excerpt missing trigger content: ${excerpt}`)
  assert(excerpt.length <= 120, `excerpt not truncated: ${excerpt.length}`)
  assert(excerpt.endsWith('…'), 'long trigger should end with an ellipsis')

  assert(
    !undirected?.includes('direction:'),
    `undirected thread should omit direction: ${undirected}`
  )
  assert(!isolated?.includes(' linked:'), `isolated thread leaked linked: ${isolated}`)

  console.log('PASS 3e db', { user: email })
}

async function main() {
  mainFormat()
  await mainDb()
  console.log('ALL PASS')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
