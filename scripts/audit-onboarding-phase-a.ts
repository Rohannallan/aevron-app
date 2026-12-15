/**
 * Phase A audit: first session ends on the dashboard with thoughts saved.
 *
 *   npx tsx scripts/audit-onboarding-phase-a.ts
 *
 * Fails closed — any missed case exits non-zero.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  loginDestination,
  postAuthDestination,
  shouldShowDashboardIntroOverlay,
  signupConfirmDestination,
} from '../lib/user/display-name'
import { buildDashboardWelcome } from '../lib/dashboard/build-dashboard-welcome'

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
    console.error(`FAIL  ${name}\n      expected ${JSON.stringify(expected)}\n      actual   ${JSON.stringify(actual)}`)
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

// --- Pure routing table ----------------------------------------------------

eq('named user → dashboard', postAuthDestination(true), '/dashboard')
eq('unnamed user → dashboard (name is not a gate)', postAuthDestination(false), '/dashboard')

eq(
  'named + pending thoughts → finish',
  loginDestination({ resume: '/dashboard', mustFinish: true }),
  '/onboarding/finish'
)
eq(
  'named + no pending → dashboard',
  loginDestination({ resume: '/dashboard', mustFinish: false }),
  '/dashboard'
)
eq(
  'unnamed + pending → finish (not name)',
  loginDestination({ resume: '/welcome/name', mustFinish: true }),
  '/onboarding/finish'
)
eq(
  'unnamed + no pending → dashboard (not name)',
  loginDestination({ resume: '/welcome/name', mustFinish: false }),
  '/dashboard'
)

eq('confirm default → finish', signupConfirmDestination(null), '/onboarding/finish')
eq(
  'confirm next=finish → finish',
  signupConfirmDestination('/onboarding/finish'),
  '/onboarding/finish'
)
eq(
  'confirm next=dashboard → dashboard',
  signupConfirmDestination('/dashboard'),
  '/dashboard'
)
eq(
  'confirm next=name → finish (name is optional)',
  signupConfirmDestination('/welcome/name'),
  '/onboarding/finish'
)
eq(
  'confirm next=reset on signup path → finish (recovery is a different branch)',
  signupConfirmDestination('/reset-password'),
  '/onboarding/finish'
)

eq(
  'intro overlay off on first visit',
  shouldShowDashboardIntroOverlay({ hasProfileRow: true, viewIntroductionReplay: false }),
  false
)
eq(
  'intro overlay on replay',
  shouldShowDashboardIntroOverlay({ hasProfileRow: true, viewIntroductionReplay: true }),
  true
)
eq(
  'intro overlay off without profile row',
  shouldShowDashboardIntroOverlay({ hasProfileRow: false, viewIntroductionReplay: true }),
  false
)

const emptyWelcome = buildDashboardWelcome({
  displayName: 'Test',
  hasBriefingItems: false,
  ideaCount: 0,
})
eq(
  'empty dashboard lead is capture CTA',
  emptyWelcome.lead,
  'Type a thought in the bar above.'
)
check(
  'empty dashboard detail is type-or-silent',
  (emptyWelcome.detail ?? '').toLowerCase().includes('what follows') ||
    (emptyWelcome.detail ?? '').toLowerCase().includes('stay quiet')
)

// Incomplete profile must NEVER route to output/preferences/import
for (const dest of [
  postAuthDestination(true),
  loginDestination({ resume: '/dashboard', mustFinish: false }),
  loginDestination({ resume: '/dashboard', mustFinish: true }),
]) {
  check(
    `destination ${dest} is not a profile-setup lock`,
    !dest.startsWith('/onboarding/output') &&
      !dest.startsWith('/onboarding/preferences') &&
      !dest.startsWith('/onboarding/import') &&
      dest !== '/onboarding/complete'
  )
}

// --- Source traps that must stay gone --------------------------------------

forbids(
  'proxy.ts',
  'profileSetupIncomplete',
  'proxy no longer locks incomplete profile off dashboard'
)
forbids(
  'app/(main)/dashboard/page.tsx',
  'resolvePostAuthRedirect',
  'dashboard page no longer redirects incomplete profile away'
)
requires(
  'app/onboarding/finish/page.tsx',
  "router.replace('/dashboard')",
  'finish routes to dashboard'
)
forbids(
  'app/onboarding/finish/page.tsx',
  '/onboarding/output',
  'finish never sends people to output'
)
forbids(
  'app/auth/confirm/route.ts',
  'signOut',
  'signup confirm keeps the session'
)
requires(
  'app/auth/confirm/route.ts',
  'signupConfirmDestination',
  'confirm uses signupConfirmDestination'
)
forbids(
  'app/(main)/dashboard/_components/OnboardingOverlay.tsx',
  '/onboarding/output',
  'intro overlay does not push output'
)
requires(
  'app/(main)/dashboard/_components/DashboardEntryClient.tsx',
  'ProfileSetupPopup',
  'dashboard mounts skippable profile popup'
)
requires(
  'app/actions/auth.ts',
  'resolveLoginRedirect',
  'signup-with-session uses login redirect (finish if pending)'
)
requires(
  'app/actions/profile.ts',
  'resolveLoginRedirect',
  'saveDisplayName uses login redirect (finish if pending)'
)
forbids(
  'lib/user/display-name.ts',
  "return pathForProfileSetupStep",
  'post-auth resume does not return a profile-setup step'
)

forbids(
  'app/onboarding/page.tsx',
  'DemoGraph',
  'onboarding landing is not the demo graph'
)
requires(
  'app/onboarding/page.tsx',
  'ONBOARDING_DEMO_CLAIM',
  'onboarding landing shows the prose claim'
)
requires(
  'app/onboarding/page.tsx',
  'href="/onboarding/welcome"',
  'Start is ungated to welcome'
)
forbids(
  'app/components/demo/DemoGraph.tsx',
  '20000',
  'corpus map Start is not time-gated'
)
requires(
  'app/onboarding/insight/page.tsx',
  'OnboardingClaimStory',
  'insight page is quote-first prose'
)
requires(
  'proxy.ts',
  "/onboarding/map",
  'corpus map is a public guest route'
)

const failed = cases.filter(c => !c.pass)
console.log('')
console.log(`${cases.length - failed.length}/${cases.length} checks passed`)
if (failed.length > 0) {
  console.error(`${failed.length} failed`)
  process.exit(1)
}
console.log('Phase A audit: 100%')
