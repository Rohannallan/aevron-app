/**
 * Phase E audit: optional dashboard name chip. Never a gate, never from email.
 *
 *   npx tsx scripts/audit-onboarding-phase-e.ts
 *
 * Fails closed — any missed case exits non-zero.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  isNamePromptDismissedCookie,
  shouldShowDisplayNameChip,
} from '../lib/user/display-name'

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

eq(
  'unnamed, not dismissed, not replay → show',
  shouldShowDisplayNameChip({
    hasUsableDisplayName: false,
    promptDismissed: false,
    viewIntroductionReplay: false,
  }),
  true
)
eq(
  'named user → hide',
  shouldShowDisplayNameChip({
    hasUsableDisplayName: true,
    promptDismissed: false,
    viewIntroductionReplay: false,
  }),
  false
)
eq(
  'dismissed → hide',
  shouldShowDisplayNameChip({
    hasUsableDisplayName: false,
    promptDismissed: true,
    viewIntroductionReplay: false,
  }),
  false
)
eq(
  'intro replay → hide',
  shouldShowDisplayNameChip({
    hasUsableDisplayName: false,
    promptDismissed: false,
    viewIntroductionReplay: true,
  }),
  false
)
eq('cookie 1 is dismissed', isNamePromptDismissedCookie('1'), true)
eq('other cookie values are not dismissed', isNamePromptDismissedCookie('true'), false)
eq('missing cookie is not dismissed', isNamePromptDismissedCookie(undefined), false)

requires(
  'app/(main)/dashboard/_components/DashboardClient.tsx',
  'DisplayNameChip',
  'dashboard mounts the name chip'
)
requires(
  'app/(main)/dashboard/_components/DashboardClient.tsx',
  '<DisplayNameChip show={showNameChip} />',
  'chip sits in the dashboard column'
)
requires(
  'app/(main)/dashboard/page.tsx',
  'shouldShowDisplayNameChip',
  'dashboard page uses the eligibility helper'
)
requires(
  'app/(main)/dashboard/_components/DisplayNameChip.tsx',
  'saveDisplayNameFromChip',
  'chip saves via the in-place action'
)
requires(
  'app/(main)/dashboard/_components/DisplayNameChip.tsx',
  'dismissDisplayNameChip',
  'chip can be dismissed'
)
requires(
  'app/(main)/dashboard/_components/DisplayNameChip.tsx',
  'Not now',
  'chip has a skip control'
)
requires(
  'app/actions/profile.ts',
  'export async function saveDisplayNameFromChip',
  'in-place save action exists'
)
requires(
  'app/actions/profile.ts',
  'export async function dismissDisplayNameChip',
  'dismiss action exists'
)
forbids(
  'app/actions/profile.ts',
  /saveDisplayNameFromChip[\s\S]*redirect\(/,
  'chip save does not redirect off the dashboard'
)
requires(
  'app/(main)/dashboard/_components/DisplayNameChip.tsx',
  'htmlFor="dashboard_display_name"',
  'chip input is labelled'
)
forbids(
  'app/(main)/dashboard/_components/DisplayNameChip.tsx',
  'autoFocus',
  'chip does not steal capture-bar focus'
)
forbids(
  'app/(main)/dashboard/_components/DisplayNameChip.tsx',
  'required',
  'chip input is not HTML-required'
)
forbids(
  'app/(main)/dashboard/_components/DisplayNameChip.tsx',
  'extractFirstName',
  'chip does not derive a name from email'
)
forbids(
  'app/(main)/dashboard/_components/DisplayNameChip.tsx',
  'local-part',
  'chip does not mention email local-part'
)
forbids(
  'app/actions/profile.ts',
  /saveDisplayNameFromChip[\s\S]{0,800}extractFirstName/,
  'chip save does not derive a name from email'
)
requires(
  'app/actions/profile.ts',
  'Do not derive a name from the email local-part',
  'skip still forbids email-derived names'
)
requires(
  'docs/workflows.md',
  'optional dashboard prompt to set a name',
  'workflows documents the dashboard name prompt'
)
requires(
  'docs/workflows.md',
  'Do **not** fetch a name from the email address',
  'email-derived names stay out of scope'
)
requires(
  'package.json',
  'audit:onboarding-phase-e',
  'package.json has the phase E audit script'
)

const dashboardClient = file('app/(main)/dashboard/_components/DashboardClient.tsx')
const captureIdx = dashboardClient.indexOf('data-walkthrough="capture-bar"')
const chipIdx = dashboardClient.indexOf('<DisplayNameChip')
check(
  'chip renders after the capture bar',
  captureIdx >= 0 && chipIdx > captureIdx
)

const failed = cases.filter(c => !c.pass)
console.log('')
console.log(`${cases.length - failed.length}/${cases.length} checks passed`)
if (failed.length > 0) {
  console.error(`${failed.length} failed`)
  process.exit(1)
}
console.log('Phase E audit: 100%')
