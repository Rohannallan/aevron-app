/**
 * Phase D audit: day-2 first-session nudge (eligibility + wiring, no mail).
 *
 *   npx tsx scripts/audit-onboarding-phase-d.ts
 *
 * Fails closed — any missed case exits non-zero.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  FIRST_SESSION_NUDGE_FROM,
  FIRST_SESSION_NUDGE_INTRO,
  FIRST_SESSION_NUDGE_REPLY_TO,
  NUDGE_WINDOW_MAX_MS,
  NUDGE_WINDOW_MIN_MS,
  SIGNUP_BURST_MS,
  buildFirstSessionNudgeEmail,
  classifyFirstSessionNudge,
  firstSessionNudgeGreeting,
  hasNonEmptyThoughts,
  isInNudgeWindow,
  parseMaybeDate,
  sameUtcDate,
} from '../lib/onboarding/first-session-nudge'

type Case = { name: string; pass: boolean }

const cases: Case[] = []

function check(name: string, pass: boolean) {
  cases.push({ name, pass })
  if (!pass) console.error(`FAIL  ${name}`)
  else console.log(`ok    ${name}`)
}

function eq(name: string, actual: unknown, expected: unknown) {
  const pass = actual === expected
  if (!pass) {
    console.error(
      `FAIL  ${name}\n      expected ${JSON.stringify(expected)}\n      actual   ${JSON.stringify(actual)}`
    )
    cases.push({ name, pass: false })
    return
  }
  check(name, true)
}

function file(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf8')
}

function forbids(rel: string, needle: string | RegExp, name: string) {
  const src = file(rel)
  const hit = typeof needle === 'string' ? src.includes(needle) : needle.test(src)
  check(name, !hit)
}

function requires(rel: string, needle: string | RegExp, name: string) {
  const src = file(rel)
  const hit = typeof needle === 'string' ? src.includes(needle) : needle.test(src)
  check(name, hit)
}

const created = new Date('2026-08-25T12:00:00.000Z')
const nowAt = (msAfterSignup: number) => new Date(created.getTime() + msAfterSignup)
const hour = 60 * 60 * 1000

eq('window min is 20h', NUDGE_WINDOW_MIN_MS, 20 * hour)
eq('window max is 36h', NUDGE_WINDOW_MAX_MS, 36 * hour)
eq('burst is 2h', SIGNUP_BURST_MS, 2 * hour)

check('19h is outside window', !isInNudgeWindow(created, nowAt(19 * hour + hour - 1)))
check('20h is inside window', isInNudgeWindow(created, nowAt(20 * hour)))
check('35h59 is inside window', isInNudgeWindow(created, nowAt(36 * hour - 1)))
check('36h is outside window', !isInNudgeWindow(created, nowAt(36 * hour)))

check(
  'same UTC day',
  sameUtcDate(created, new Date('2026-08-25T23:59:59.000Z'))
)
check(
  'next UTC day is different',
  !sameUtcDate(created, new Date('2026-08-26T00:00:00.000Z'))
)

eq('empty thoughts array is not pending', hasNonEmptyThoughts([]), false)
eq('whitespace thoughts are not pending', hasNonEmptyThoughts(['  ', '']), false)
eq('a real thought is pending', hasNonEmptyThoughts(['hello']), true)
eq('null thoughts are not pending', hasNonEmptyThoughts(null), false)

const now = nowAt(24 * hour)
const confirmed = new Date('2026-08-25T12:05:00.000Z')

eq(
  'already sent → skip',
  classifyFirstSessionNudge({
    createdAt: created,
    now,
    emailConfirmedAt: confirmed,
    nudgeSentAt: now,
    hasPendingThoughts: false,
    lastVisitedAt: null,
    liveIdeaCreatedAts: [],
  }),
  null
)

eq(
  'outside window → skip',
  classifyFirstSessionNudge({
    createdAt: created,
    now: nowAt(10 * hour),
    emailConfirmedAt: confirmed,
    nudgeSentAt: null,
    hasPendingThoughts: false,
    lastVisitedAt: null,
    liveIdeaCreatedAts: [],
  }),
  null
)

eq(
  'unconfirmed without stash → skip',
  classifyFirstSessionNudge({
    createdAt: created,
    now,
    emailConfirmedAt: null,
    nudgeSentAt: null,
    hasPendingThoughts: false,
    lastVisitedAt: null,
    liveIdeaCreatedAts: [],
  }),
  null
)

eq(
  'unconfirmed with stash → confirm copy',
  classifyFirstSessionNudge({
    createdAt: created,
    now,
    emailConfirmedAt: null,
    nudgeSentAt: null,
    hasPendingThoughts: true,
    lastVisitedAt: null,
    liveIdeaCreatedAts: [],
  }),
  'unconfirmed_pending'
)

eq(
  'confirmed, no visit, no ideas → quiet',
  classifyFirstSessionNudge({
    createdAt: created,
    now,
    emailConfirmedAt: confirmed,
    nudgeSentAt: null,
    hasPendingThoughts: false,
    lastVisitedAt: null,
    liveIdeaCreatedAts: [],
  }),
  'quiet_confirmed'
)

eq(
  'confirmed, visit on signup day, burst ideas → quiet',
  classifyFirstSessionNudge({
    createdAt: created,
    now,
    emailConfirmedAt: confirmed,
    nudgeSentAt: null,
    hasPendingThoughts: false,
    lastVisitedAt: new Date('2026-08-25T13:00:00.000Z'),
    liveIdeaCreatedAts: [
      new Date('2026-08-25T12:10:00.000Z'),
      new Date('2026-08-25T13:50:00.000Z'),
    ],
  }),
  'quiet_confirmed'
)

eq(
  'later-day return → skip even with empty graph',
  classifyFirstSessionNudge({
    createdAt: created,
    now,
    emailConfirmedAt: confirmed,
    nudgeSentAt: null,
    hasPendingThoughts: false,
    lastVisitedAt: new Date('2026-08-26T01:00:00.000Z'),
    liveIdeaCreatedAts: [],
  }),
  null
)

eq(
  'idea after 2h burst → skip',
  classifyFirstSessionNudge({
    createdAt: created,
    now,
    emailConfirmedAt: confirmed,
    nudgeSentAt: null,
    hasPendingThoughts: false,
    lastVisitedAt: null,
    liveIdeaCreatedAts: [new Date('2026-08-25T15:00:01.000Z')],
  }),
  null
)

eq(
  'idea exactly at 2h still quiet',
  classifyFirstSessionNudge({
    createdAt: created,
    now,
    emailConfirmedAt: confirmed,
    nudgeSentAt: null,
    hasPendingThoughts: false,
    lastVisitedAt: null,
    liveIdeaCreatedAts: [new Date(created.getTime() + SIGNUP_BURST_MS)],
  }),
  'quiet_confirmed'
)

eq(
  'mixed burst + later idea → skip',
  classifyFirstSessionNudge({
    createdAt: created,
    now,
    emailConfirmedAt: confirmed,
    nudgeSentAt: null,
    hasPendingThoughts: false,
    lastVisitedAt: new Date('2026-08-25T18:00:00.000Z'),
    liveIdeaCreatedAts: [
      new Date('2026-08-25T12:10:00.000Z'),
      new Date('2026-08-25T16:00:00.000Z'),
    ],
  }),
  null
)

eq(
  'confirmed with pending and empty graph, no return → quiet (not confirm copy)',
  classifyFirstSessionNudge({
    createdAt: created,
    now,
    emailConfirmedAt: confirmed,
    nudgeSentAt: null,
    hasPendingThoughts: true,
    lastVisitedAt: null,
    liveIdeaCreatedAts: [],
  }),
  'quiet_confirmed'
)

eq('parse empty is null', parseMaybeDate(null), null)
eq('parse blank is null', parseMaybeDate(''), null)

const quietMail = buildFirstSessionNudgeEmail({
  kind: 'quiet_confirmed',
  displayName: null,
  dashboardUrl: 'https://app.aevron.co/dashboard',
})
eq('unnamed greeting is Hi,', firstSessionNudgeGreeting(null), 'Hi,')
eq('whitespace name greeting is Hi,', firstSessionNudgeGreeting('  '), 'Hi,')
eq('named greeting uses stored name', firstSessionNudgeGreeting('ada'), 'Hi Ada,')
eq('unnamed body starts Hi,', quietMail.text.startsWith('Hi,'), true)
eq('quiet subject is from Rohan', quietMail.subject, 'quick note from Rohan (Aevron)')
check(
  'quiet body links dashboard',
  quietMail.text.includes('https://app.aevron.co/dashboard')
)
eq(
  'intro names founder and Aevronlabs',
  FIRST_SESSION_NUDGE_INTRO,
  "I'm Rohan, founder of Aevronlabs."
)
check('quiet body is first person', quietMail.text.includes(FIRST_SESSION_NUDGE_INTRO))
check('quiet body invites a reply', quietMail.text.includes('just reply'))
check('quiet body signed Rohan', quietMail.text.trim().endsWith('Rohan'))

const namedMail = buildFirstSessionNudgeEmail({
  kind: 'quiet_confirmed',
  displayName: 'ada',
  dashboardUrl: 'https://app.aevron.co/dashboard',
})
eq('named body uses stored name', namedMail.text.startsWith('Hi Ada,'), true)

const confirmMail = buildFirstSessionNudgeEmail({
  kind: 'unconfirmed_pending',
  displayName: null,
  dashboardUrl: 'https://app.aevron.co/dashboard',
})
eq(
  'unconfirmed subject is personal',
  confirmMail.subject,
  'your thoughts are still here — Rohan'
)
check('unconfirmed copy mentions saved thoughts', confirmMail.text.includes("They're saved."))
check('unconfirmed copy mentions confirm link', confirmMail.text.includes('confirm link'))
check('unconfirmed body names founder', confirmMail.text.includes(FIRST_SESSION_NUDGE_INTRO))
check('unconfirmed body signed Rohan', confirmMail.text.trim().endsWith('Rohan'))
check('unconfirmed invites a reply', confirmMail.text.includes('just reply here'))

eq(
  'from shows Rohan on the verified explorer sender',
  FIRST_SESSION_NUDGE_FROM,
  'Rohan from Aevronlabs <explorer@aevron.co>'
)
eq('reply-to is the founder inbox', FIRST_SESSION_NUDGE_REPLY_TO, 'explorer@aevron.co')

requires(
  'app/api/cron/first-session-nudge/route.ts',
  'authorizeCronRequest',
  'nudge route uses cron secret auth'
)
requires(
  'app/api/cron/first-session-nudge/route.ts',
  'classifyFirstSessionNudge',
  'nudge route uses the eligibility helper'
)
requires(
  'app/api/cron/first-session-nudge/route.ts',
  'first_session_nudge_sent_at',
  'nudge route stamps sent_at'
)
requires(
  'app/api/cron/first-session-nudge/route.ts',
  ".is('first_session_nudge_sent_at', null)",
  'nudge claim is compare-and-swap'
)
requires(
  'app/api/cron/first-session-nudge/route.ts',
  'createServiceClient',
  'nudge route uses the service role client'
)
requires(
  'app/api/cron/first-session-nudge/route.ts',
  'excludePendingDeleteIdeas',
  'nudge counts live ideas only'
)
requires(
  'app/api/cron/first-session-nudge/route.ts',
  'appUrl',
  'nudge dashboard link uses appUrl'
)
requires(
  'app/api/cron/first-session-nudge/route.ts',
  'FIRST_SESSION_NUDGE_REPLY_TO',
  'nudge sets reply-to'
)
requires(
  'app/api/cron/first-session-nudge/route.ts',
  "searchParams.get('dry') === '1'",
  'nudge supports dry-run without sending'
)
forbids(
  'app/api/cron/first-session-nudge/route.ts',
  'extractFirstName',
  'nudge route does not derive names from email'
)
forbids(
  'lib/onboarding/first-session-nudge.ts',
  'extractFirstName',
  'nudge helper does not derive names from email'
)
forbids(
  'app/api/cron/first-session-nudge/route.ts',
  'dormant_thinker',
  'nudge is not dormant_thinker'
)
forbids(
  'app/api/cron/first-session-nudge/route.ts',
  'idea_progressions',
  'nudge is not weekly-digest (idea_progressions)'
)
forbids(
  'lib/onboarding/first-session-nudge.ts',
  'weekly-digest',
  'nudge helper is not weekly-digest'
)

requires(
  'supabase/migrations/20260827090855_first_session_nudge.sql',
  'first_session_nudge_sent_at',
  'migration adds first_session_nudge_sent_at'
)

requires(
  'docs/workflows.md',
  '/api/cron/first-session-nudge',
  'workflows documents the day-2 cron path'
)
requires(
  'docs/workflows.md',
  'x-cron-secret',
  'workflows documents the same cron secret as weekly-digest'
)
requires(
  'docs/workflows.md',
  '20–36',
  'workflows documents the 20–36h window'
)
requires(
  'package.json',
  'audit:onboarding-phase-d',
  'package.json has the phase D audit script'
)

const failed = cases.filter(c => !c.pass)
console.log('')
console.log(`${cases.length - failed.length}/${cases.length} checks passed`)
if (failed.length > 0) {
  console.error(`${failed.length} failed`)
  process.exit(1)
}
console.log('Phase D audit: 100%')
