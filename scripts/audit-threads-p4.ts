/**
 * P4 default-accept accuracy gate audit.
 * Run: node --import tsx scripts/audit-threads-p4.ts
 */
import { readFileSync, existsSync } from 'fs'
import { join } from 'path'
import { THREAD_DEFAULT_ACCEPT_ACCURACY_GATE } from '../lib/threads/constants'
import {
  scoreFirstAttempt,
  THREAD_DEFAULT_ACCEPT_MIN_SAMPLES,
} from '../lib/threads/accuracy'

type Check = { id: string; ok: boolean; detail: string }
const checks: Check[] = []
function assert(id: string, ok: boolean, detail: string) {
  checks.push({ id, ok, detail })
}

const root = process.cwd()
function has(rel: string, needle: string) {
  const p = join(root, rel)
  return existsSync(p) && readFileSync(p, 'utf8').includes(needle)
}

assert(
  'migration-accuracy',
  existsSync(join(root, 'supabase/migrations/072_thread_routing_accuracy.sql')),
  '072_thread_routing_accuracy.sql'
)

assert(
  'gate-constant',
  THREAD_DEFAULT_ACCEPT_ACCURACY_GATE === 0.85,
  `gate=${THREAD_DEFAULT_ACCEPT_ACCURACY_GATE}`
)

assert(
  'min-samples',
  THREAD_DEFAULT_ACCEPT_MIN_SAMPLES >= 10,
  `minSamples=${THREAD_DEFAULT_ACCEPT_MIN_SAMPLES}`
)

assert(
  'timeout-path',
  has('lib/threads/proposals.ts', 'maybeDefaultAcceptOnTimeout') &&
    has('lib/threads/proposals.ts', 'timeout_accept'),
  'timeout default-accept path'
)

assert(
  'cross-link-skip',
  has('lib/threads/proposals.ts', "state === 'cross_thread_link'"),
  'cross_thread_link never force-routed on timeout'
)

assert(
  'accuracy-module',
  has('lib/threads/accuracy.ts', 'computeThreadRoutingAccuracy') &&
    has('lib/threads/accuracy.ts', 'scoreFirstAttempt'),
  'accuracy helpers'
)

assert(
  'api-exposes-gate',
  has('app/api/ideas/[ideaId]/thread/route.ts', 'defaultAccept'),
  'GET proposal includes defaultAccept gate'
)

assert(
  'ui-hint',
  has(
    'app/(main)/dashboard/_components/ThreadConfirmPanel.tsx',
    'defaultAcceptEnabled'
  ),
  'confirm UI reflects gate'
)

// Scoring unit checks
assert(
  'score-accept-match',
  scoreFirstAttempt({
    classifierState: 'matched',
    classifierProposedThreadId: 't1',
    outcome: 'accept',
    resolvedThreadId: 't1',
  }) === true,
  'accept same thread = correct'
)

assert(
  'score-override-wrong',
  scoreFirstAttempt({
    classifierState: 'matched',
    classifierProposedThreadId: 't1',
    outcome: 'override',
    resolvedThreadId: 't2',
  }) === false,
  'override different thread = incorrect'
)

assert(
  'score-dismiss-null',
  scoreFirstAttempt({
    classifierState: 'matched',
    classifierProposedThreadId: 't1',
    outcome: 'dismiss',
    resolvedThreadId: null,
  }) === null,
  'dismiss excluded from accuracy'
)

assert(
  'score-timeout-accept',
  scoreFirstAttempt({
    classifierState: 'matched',
    classifierProposedThreadId: 't1',
    outcome: 'timeout_accept',
    resolvedThreadId: 't1',
  }) === true,
  'timeout_accept same thread = correct'
)

assert(
  'score-new-thread-ok',
  scoreFirstAttempt({
    classifierState: 'new_thread',
    classifierProposedThreadId: null,
    outcome: 'new_thread',
    resolvedThreadId: 't-new',
  }) === true,
  'new_thread when classifier proposed new = correct'
)

const failureModes = [
  {
    id: 'FM1',
    mode: 'Gate open too early (tiny sample)',
    impact: 'Silent mis-threading',
    fallback: `Require n≥${THREAD_DEFAULT_ACCEPT_MIN_SAMPLES} scored outcomes`,
  },
  {
    id: 'FM2',
    mode: 'Accuracy dips below 85% after enable',
    impact: 'Would keep auto-accepting poorly',
    fallback: 'Gate recomputed every timeout — drops below 85% → expire again',
  },
  {
    id: 'FM3',
    mode: 'Default-accept confirm fails',
    impact: 'Would leave pending forever',
    fallback: 'Fall back to expired; agents continue unthreaded',
  },
  {
    id: 'FM4',
    mode: 'cross_thread_link auto-routed',
    impact: 'Domain conflation',
    fallback: 'Explicitly skip auto-route for cross_thread_link',
  },
  {
    id: 'FM5',
    mode: 'Need to force enable/disable in prod test',
    impact: 'Stuck waiting for sample',
    fallback: 'THREADS_FORCE_DEFAULT_ACCEPT=true|false kill switch',
  },
]

const failed = checks.filter((c) => !c.ok)
console.log('=== Threads P4 Audit ===\n')
for (const c of checks) {
  console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.id}: ${c.detail}`)
}
console.log(`\nChecks: ${checks.length - failed.length}/${checks.length} passed`)
console.log('\n=== Failure modes → optimistic fallbacks ===\n')
for (const fm of failureModes) {
  console.log(`${fm.id}  ${fm.mode}`)
  console.log(`     impact:   ${fm.impact}`)
  console.log(`     fallback: ${fm.fallback}\n`)
}
if (failed.length) {
  console.error('P4 audit failed')
  process.exit(1)
}
console.log('P4 audit OK')
