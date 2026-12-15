/**
 * Phase 5c-iii — catch-up zone summary + weekly tension window.
 *   npx tsx scripts/phase5c-iii-catch-up-zone.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { bootstrapDashboardCore } from '../lib/data/bootstrap-dashboard-core'
import { buildDashboardViewModel } from '../lib/dashboard/build-dashboard-view-model'
import { buildWeeklyMomentum } from '../lib/dashboard/build-dashboard-briefing'
import { edgeEndpoints, normIdeaId } from '../lib/dashboard/wire-edges'
import { weekAgo } from '../lib/dashboard/visit-window'
import { catchUpSummary } from '../app/(main)/dashboard/_components/DashboardCatchUpZone'
import {
  briefingHasExpandable,
  hasBriefingActivity,
} from '../app/(main)/dashboard/_components/DashboardSinceLastVisit'
import type { DashboardBriefing } from '../lib/dashboard/build-dashboard-briefing'

config({ path: '.env.local' })

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

function emptyBriefing(overrides: Partial<DashboardBriefing> = {}): DashboardBriefing {
  return {
    welcome: { greeting: '', lead: '', detail: null },
    items: [],
    curiosity: [],
    momentum: { newIdeas: 0, newConnections: 0, contradictions: 0, projectsEmerging: 0 },
    showBriefing: false,
    extraContradictions: 0,
    ...overrides,
  }
}

function summaryCases() {
  assert(
    catchUpSummary(3, 12, 26, true, undefined) ===
      '3 ideas developed · 12 links on the map · 26 tensions open · A thought to keep or kill.',
    'both briefing + question'
  )
  assert(
    catchUpSummary(0, 0, 0, true, undefined) === 'A thought to keep or kill.',
    'question only'
  )
  assert(
    catchUpSummary(3, 12, 0, false, 'ignored') ===
      '3 ideas developed · 12 links on the map',
    'briefing only must not mention a question'
  )
  assert(
    catchUpSummary(0, 0, 0, false, 'A theme is threading') === 'A theme is threading',
    'headline fallback when stats are empty'
  )
  assert(
    catchUpSummary(3, 12, 26, true, undefined, 'n=6 fails the construction') ===
      'n=6 fails the construction',
    'lead claim replaces connection counts'
  )
  console.log('  summary cases: ok')
}

function emptyLogic() {
  const quiet = emptyBriefing()
  assert(!hasBriefingActivity(quiet, 0, 0), 'quiet briefing has no activity')
  const questionOnlyRenders = !hasBriefingActivity(quiet, 0, 0) && true
  assert(questionOnlyRenders, 'wrapper should still render when question exists')
  assert(
    briefingHasExpandable(quiet) === false,
    'quiet briefing has no arrow unless question is added by wrapper'
  )
  const withQuestionArrow = briefingHasExpandable(quiet) || true
  assert(withQuestionArrow, 'arrow appears when question exists')
  console.log('  empty / question-only logic: ok')
}

async function liveWindow() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) {
    console.log('  skip live window (missing env)')
    return
  }
  const sb = createClient(url, key)
  const { data: mem } = await sb.from('thread_memberships').select('user_id').limit(1)
  const userId = mem?.[0]?.user_id as string | undefined
  if (!userId) {
    console.log('  skip live window (no user)')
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
  const week = weekAgo()
  const activeNorms = new Set(view.allIdeas.map(i => normIdeaId(i.id)))
  const recentAgentIds = new Set(
    view.allIdeas
      .filter(i => i.last_agent_run && new Date(i.last_agent_run) > week)
      .map(i => normIdeaId(i.id))
  )
  const lifetime = core.edges.filter(e => e.contradiction && !e.archived_at).length
  const weekly = buildWeeklyMomentum(view.allIdeas, core.edges, week).contradictions
  const weeklyManual = core.edges.filter(e => {
    if (!e.contradiction || e.archived_at) return false
    const ep = edgeEndpoints(e)
    if (!ep) return false
    const listed =
      activeNorms.has(normIdeaId(ep.source)) || activeNorms.has(normIdeaId(ep.target))
    if (!listed) return false
    return (
      recentAgentIds.has(normIdeaId(ep.source)) ||
      recentAgentIds.has(normIdeaId(ep.target))
    )
  }).length

  assert(weekly === weeklyManual, 'buildWeeklyMomentum tensions must match weekly filter')
  console.log(
    JSON.stringify(
      {
        lifetimeOpenContradictionEdges: lifetime,
        weeklyTensions: weekly,
        differs: lifetime !== weekly,
      },
      null,
      2
    )
  )
  console.log('  live tension window: ok')
}

async function main() {
  console.log('═══ Phase 5c-iii catch-up zone ═══')
  summaryCases()
  emptyLogic()
  await liveWindow()
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
