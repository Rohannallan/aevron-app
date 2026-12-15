/**
 * Phase C audit: import approve does not fan out a full pipeline per high idea.
 *
 *   npx tsx scripts/audit-onboarding-phase-c.ts
 *
 * Fails closed — any missed case exits non-zero.
 */
import { readFileSync } from 'fs'
import { join } from 'path'
import {
  MAX_IMPORT_PIPELINES_PER_APPROVE,
  selectImportPipelineCandidateIds,
} from '../lib/import/approve-pipeline-cap'

type Case = { name: string; pass: boolean }

const cases: Case[] = []

function check(name: string, pass: boolean) {
  cases.push({ name, pass })
  if (!pass) console.error(`FAIL  ${name}`)
  else console.log(`ok    ${name}`)
}

function eq(name: string, actual: unknown, expected: unknown) {
  const pass = JSON.stringify(actual) === JSON.stringify(expected)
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

eq('cap is 5', MAX_IMPORT_PIPELINES_PER_APPROVE, 5)

const twentyHigh = Array.from({ length: 20 }, (_, i) => ({
  id: `h${i}`,
  potential_bucket: 'high' as const,
}))
const twentyIds = twentyHigh.map(c => c.id)
const twentySelected = selectImportPipelineCandidateIds(twentyHigh, twentyIds)
eq('20 high → 5 pipelines', twentySelected.size, 5)
eq(
  '20 high → first 5 in request order',
  [...twentySelected],
  ['h0', 'h1', 'h2', 'h3', 'h4']
)

const threeHigh = [
  { id: 'a', potential_bucket: 'high' },
  { id: 'b', potential_bucket: 'high' },
  { id: 'c', potential_bucket: 'high' },
]
eq('3 high → all 3', selectImportPipelineCandidateIds(threeHigh, ['a', 'b', 'c']).size, 3)

const mixed = [
  { id: 'l1', potential_bucket: 'low' },
  { id: 'h1', potential_bucket: 'high' },
  { id: 'm1', potential_bucket: 'medium' },
  { id: 'h2', potential_bucket: 'high' },
]
const mixedSelected = selectImportPipelineCandidateIds(mixed, ['l1', 'h1', 'm1', 'h2'])
eq('mixed → only high', [...mixedSelected], ['h1', 'h2'])

const none = selectImportPipelineCandidateIds(
  [{ id: 'x', potential_bucket: 'low' }],
  ['x']
)
eq('no high → none', none.size, 0)

const reorder = selectImportPipelineCandidateIds(twentyHigh, [
  'h19',
  'h18',
  'h0',
  'h1',
  'h2',
  'h3',
])
eq('request order wins', [...reorder], ['h19', 'h18', 'h0', 'h1', 'h2'])

forbids(
  'app/api/import/approve/route.ts',
  'selectImportPipelineCandidateIds',
  'approve does not auto-run capture pipelines'
)
forbids(
  'app/api/import/approve/route.ts',
  'runFormCapturePipeline',
  'import capture does not start agent pipelines'
)
requires(
  'app/api/import/approve/route.ts',
  "'SILENT'",
  'imported ideas mint as SILENT captures'
)
forbids(
  'app/api/import/approve/route.ts',
  "if (candidate.potential_bucket === 'high')",
  'approve no longer pipelines high candidates'
)
requires(
  'docs/workflows.md',
  'optional dashboard prompt to set a name',
  'later name-chip follow-up is written down'
)
requires(
  'docs/workflows.md',
  'Do **not** fetch a name from the email address',
  'email-derived names are explicitly out of scope'
)
requires(
  'app/actions/profile.ts',
  'Do not derive a name from the email local-part',
  'skipDisplayName comments the later name work'
)

const failed = cases.filter(c => !c.pass)
console.log('')
console.log(`${cases.length - failed.length}/${cases.length} checks passed`)
if (failed.length > 0) {
  console.error(`${failed.length} failed`)
  process.exit(1)
}
console.log('Phase C audit: 100%')
