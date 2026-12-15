/**
 * Phase B audit: display name is optional, never a hard gate.
 *
 *   npx tsx scripts/audit-onboarding-phase-b.ts
 *
 * Fails closed — any missed case exits non-zero.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  formatDisplayName,
  isUsableDisplayName,
  loginDestination,
  postAuthDestination,
  signupConfirmDestination,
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

eq('post-auth ignores missing name', postAuthDestination(false), '/dashboard')
eq('post-auth ignores present name', postAuthDestination(true), '/dashboard')

eq(
  'pending thoughts still beat dashboard',
  loginDestination({ resume: '/dashboard', mustFinish: true }),
  '/onboarding/finish'
)
eq(
  'stale name resume still becomes dashboard',
  loginDestination({ resume: '/welcome/name', mustFinish: false }),
  '/dashboard'
)
eq(
  'stale name resume + pending → finish',
  loginDestination({ resume: '/welcome/name', mustFinish: true }),
  '/onboarding/finish'
)

eq(
  'confirm never lands on name',
  signupConfirmDestination('/welcome/name'),
  '/onboarding/finish'
)

eq('empty name formats as there', formatDisplayName(null), 'there')
eq('whitespace name formats as there', formatDisplayName('  '), 'there')
check('null name is not usable', isUsableDisplayName(null) === false)
check('real name is usable', isUsableDisplayName('Rohan') === true)

const destinations = [
  postAuthDestination(false),
  loginDestination({ resume: '/dashboard', mustFinish: false }),
  loginDestination({ resume: '/welcome/name', mustFinish: false }),
  signupConfirmDestination('/welcome/name'),
]
for (const dest of destinations) {
  check(
    `${dest} is not the name wall`,
    !dest.startsWith('/welcome/name')
  )
}

forbids(
  'proxy.ts',
  'always resume at name entry',
  'proxy does not hard-redirect unnamed users to /welcome/name'
)
forbids(
  'proxy.ts',
  'if (!hasDisplayName)',
  'proxy has no unnamed-user trap'
)
requires(
  'proxy.ts',
  'isWelcomeNameRoute && hasDisplayName',
  'named users still bounce off /welcome/name; unnamed may visit it'
)
requires(
  'app/actions/profile.ts',
  'export async function skipDisplayName',
  'skipDisplayName server action exists'
)
requires(
  'app/welcome/name/NameForm.tsx',
  'Skip for now',
  'name form has skip'
)
requires(
  'app/welcome/name/NameForm.tsx',
  'skipDisplayName',
  'name form wires skip action'
)
forbids(
  'app/welcome/name/NameForm.tsx',
  'required',
  'name input is not HTML-required so Skip can submit empty'
)
requires(
  'app/actions/profile.ts',
  'do not write a display_name',
  'skip does not invent a display name'
)

const failed = cases.filter(c => !c.pass)
console.log('')
console.log(`${cases.length - failed.length}/${cases.length} checks passed`)
if (failed.length > 0) {
  console.error(`${failed.length} failed`)
  process.exit(1)
}
console.log('Phase B audit: 100%')
