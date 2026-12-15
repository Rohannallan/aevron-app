/**
 * P1 continuity-threads audit — structural + pure checks.
 * Run: node --import tsx scripts/audit-threads-p1.ts
 */
import { readFileSync, existsSync } from 'fs'
import { join } from 'path'
import {
  THREAD_CONFIRM_HOLD_MS,
  THREAD_PIPELINE_HOLD_MS,
} from '../lib/threads/constants'
import { formatThreadActivityBriefInjection } from '../lib/threads/activity-brief'

type Check = { id: string; ok: boolean; detail: string }
const checks: Check[] = []

function assert(id: string, ok: boolean, detail: string) {
  checks.push({ id, ok, detail })
}

const root = process.cwd()

function fileContains(rel: string, needle: string): boolean {
  const path = join(root, rel)
  if (!existsSync(path)) return false
  return readFileSync(path, 'utf8').includes(needle)
}

assert(
  'migration-proposals',
  existsSync(join(root, 'supabase/migrations/070_thread_routing_proposals.sql')),
  '070_thread_routing_proposals.sql exists'
)

assert(
  'pipeline-hook',
  fileContains('lib/agents/capture-pipeline.ts', 'proposeAndAwaitThreadRouting'),
  'capture pipeline awaits thread routing'
)

assert(
  'api-thread-route',
  existsSync(join(root, 'app/api/ideas/[ideaId]/thread/route.ts')),
  'GET/POST /api/ideas/[ideaId]/thread'
)

assert(
  'confirm-panel',
  existsSync(join(root, 'app/(main)/dashboard/_components/ThreadConfirmPanel.tsx')),
  'ThreadConfirmPanel component'
)

assert(
  'capturebar-wired',
  fileContains(
    'app/(main)/dashboard/_components/CaptureBar.tsx',
    'ThreadConfirmPanel'
  ),
  'CaptureBar mounts ThreadConfirmPanel'
)

assert(
  'sidebar-threads',
  fileContains('app/(main)/dashboard/_components/Sidebar.tsx', 'href="/threads"') &&
    fileContains('app/(main)/dashboard/_components/Sidebar.tsx', 'label="Threads"'),
  'Sidebar Collections → Threads'
)

assert(
  'threads-page',
  existsSync(join(root, 'app/(main)/threads/page.tsx')),
  '/threads page exists'
)

assert(
  'hold-longer-than-intent',
  THREAD_PIPELINE_HOLD_MS > 8000 &&
    THREAD_CONFIRM_HOLD_MS === THREAD_PIPELINE_HOLD_MS,
  `pipeline hold = ${THREAD_PIPELINE_HOLD_MS}ms (＞ intent 8s; agents wait this, not 30s)`
)

assert(
  'empty-brief-safe',
  formatThreadActivityBriefInjection({
    active: [],
    quiet: [],
    archived_count: 0,
    hottest_thread_id: null,
  }) === '',
  'activity brief still safe empty (P2 inject)'
)

assert(
  'v1-gated-default-accept',
  fileContains('lib/threads/proposals.ts', 'maybeDefaultAcceptOnTimeout') &&
    fileContains('lib/threads/constants.ts', 'THREAD_DEFAULT_ACCEPT_ACCURACY_GATE'),
  'default-accept is gated behind accuracy (P4)'
)

const failureModes = [
  {
    id: 'FM1',
    mode: 'Proposal table missing',
    impact: 'UI shows Finding thread… then nothing; pipeline await returns none',
    fallback: 'Capture continues; THREADS_CLASSIFY_ENABLED=false to skip wait',
  },
  {
    id: 'FM2',
    mode: 'Thinker never confirms within hold window',
    impact: 'Proposal expired; idea unthreaded',
    fallback: 'Standalone agent envelope (correct until accuracy gate); retry via Threads later',
  },
  {
    id: 'FM3',
    mode: 'Confirm API 409 embedding not ready',
    impact: 'UI error on early Confirm',
    fallback: 'Poll until embedding ready; Confirm retries; pipeline still expires cleanly',
  },
  {
    id: 'FM4',
    mode: 'Threads page query fails',
    impact: 'Empty / error banner',
    fallback: 'Show loadError + link to dashboard; never crash shell',
  },
  {
    id: 'FM5',
    mode: 'Pipeline wait adds latency',
    impact: 'Connector delayed by thread confirm hold (longer than intent picker)',
    fallback: 'Intentional — retrieval upstream of agents; shorten only if friction rises',
  },
]

const failed = checks.filter((c) => !c.ok)
console.log('=== Threads P1 Audit ===\n')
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
  console.error('P1 audit failed')
  process.exit(1)
}
console.log('P1 audit OK')
