/**
 * World-clock unit checks (no DB).
 * Run: npx tsx scripts/audit-world-clock.ts
 */
import { readFileSync, existsSync } from 'fs'
import { join } from 'path'
import {
  calendarDaysUntil,
  formatCalendarDaysUntilLabel,
  formatTargetDateForPrompt,
  formatWorldClockPromptBlock,
  isValidTimeZone,
  resolveTimeZone,
  snapshotWorldClock,
} from '../lib/world-clock'
import { formatDeadlineStatusInjection, formatThreadActivityBriefInjection } from '../lib/threads/activity-brief'
import type { ThreadActivityBrief } from '../lib/threads/types'

type Check = { id: string; ok: boolean; detail: string }
const checks: Check[] = []
function assert(id: string, ok: boolean, detail: string) {
  checks.push({ id, ok, detail })
}

{
  assert('iana-kolkata', isValidTimeZone('Asia/Kolkata'), 'Asia/Kolkata is valid')
  assert('iana-garbage', !isValidTimeZone('Not/AZone'), 'garbage rejected')
  assert('resolve-fallback', resolveTimeZone('nope') === 'UTC', 'invalid → UTC')
  assert('resolve-valid', resolveTimeZone('America/New_York') === 'America/New_York', 'valid kept')
}

{
  const clock = snapshotWorldClock({
    nowMs: Date.parse('2026-08-15T04:26:00.000Z'),
    timeZone: 'Asia/Kolkata',
  })
  assert('local-date-ist', clock.localDate === '2026-08-15', `localDate=${clock.localDate}`)
  assert('local-time-ist', clock.localTime === '09:56', `localTime=${clock.localTime}`)
  assert('weekday-sat', clock.weekday === 'Saturday', `weekday=${clock.weekday}`)
  const block = formatWorldClockPromptBlock(clock)
  assert('prompt-authoritative', block.includes('authoritative'), 'prompt forbids guessing')
  assert('prompt-calendar', block.includes('2026-08-15'), 'prompt has calendar date')
  assert('prompt-tz', block.includes('Asia/Kolkata'), 'prompt has timezone')
}

{
  const clock = snapshotWorldClock({
    nowMs: Date.parse('2026-08-15T19:00:00.000Z'),
    timeZone: 'Asia/Kolkata',
  })
  assert(
    'ist-next-calendar-day',
    clock.localDate === '2026-08-16',
    `UTC evening is next IST date: ${clock.localDate}`
  )
}

{
  assert('days-today', calendarDaysUntil('2026-08-15', '2026-08-15') === 0, 'today = 0')
  assert('days-tomorrow', calendarDaysUntil('2026-08-16', '2026-08-15') === 1, 'tomorrow = 1')
  assert('days-overdue', calendarDaysUntil('2026-08-10', '2026-08-15') === -5, 'overdue = -5')
  assert('label-today', formatCalendarDaysUntilLabel(0) === 'today', 'today label')
  assert('label-in-5', formatCalendarDaysUntilLabel(5) === 'in 5 days', 'in 5 days')
  assert(
    'label-overdue',
    formatCalendarDaysUntilLabel(-2) === 'overdue 2 days',
    'overdue label'
  )
}

{
  const clock = snapshotWorldClock({
    nowMs: Date.parse('2026-08-15T04:26:00.000Z'),
    timeZone: 'Asia/Kolkata',
  })
  const line = formatTargetDateForPrompt('2026-08-20', clock)
  assert(
    'target-in-5',
    line === 'target=2026-08-20 (in 5 days)',
    `got ${line}`
  )
}

{
  const clock = snapshotWorldClock({
    nowMs: Date.parse('2026-08-15T04:26:00.000Z'),
    timeZone: 'UTC',
  })
  const brief: ThreadActivityBrief = {
    active: [
      {
        thread_id: 't1',
        title: 'Launch',
        live_question: 'Ship date?',
        open_tensions: [],
        capture_count: 3,
        last_activity_at: '2026-08-15T00:00:00.000Z',
        activity_score: 0.9,
        rank_score: 1.0,
        priority: 'normal',
        target_date: '2026-08-20',
        declared: true,
        status: 'active',
      },
    ],
    quiet: [],
    archived_count: 0,
    hottest_thread_id: 't1',
  }
  const text = formatThreadActivityBriefInjection(brief, clock)
  assert('brief-relative-target', text.includes('in 5 days'), 'activity brief has relative deadline')
  const status = formatDeadlineStatusInjection(brief, clock)
  assert('deadline-status', status.includes('Launch') && status.includes('in 5 days'), 'deadline overlay')
}

const root = process.cwd()
function has(rel: string, needle: string) {
  const p = join(root, rel)
  return existsSync(p) && readFileSync(p, 'utf8').includes(needle)
}

assert(
  'explorer-dynamic-clock',
  has('app/agents/explorer-prompt.ts', 'formatWorldClockPromptBlock') &&
    has('app/agents/explorer-prompt.ts', 'buildExplorerTurnPlanLayer'),
  'Explorer dynamic layer injects WORLD CLOCK'
)
assert(
  'thinker-context-field',
  has('lib/agents/cognitive-map-context.ts', 'worldClockInjection'),
  'ThinkerContext includes worldClockInjection'
)

const agents = [
  'developer',
  'advisor',
  'analyst',
  'explainer',
  'executor',
  'validator',
  'signal',
  'meridian',
  'synthesiser',
  'connector',
]
for (const a of agents) {
  assert(
    `agent-${a}-clock`,
    has(`app/agents/${a}.ts`, 'worldClockInjection'),
    `${a}.ts receives worldClockInjection`
  )
}

const failed = checks.filter((c) => !c.ok)
for (const c of checks) {
  console.log(`${c.ok ? 'ok' : 'FAIL'}  ${c.id} — ${c.detail}`)
}
if (failed.length) {
  console.error(`\n${failed.length} failed`)
  process.exit(1)
}
console.log(`\n${checks.length} checks passed`)
