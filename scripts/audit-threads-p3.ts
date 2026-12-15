/**
 * P3 thread-synthesis audit.
 * Run: node --import tsx scripts/audit-threads-p3.ts
 */
import { readFileSync, existsSync } from 'fs'
import { join } from 'path'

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
  'migration-syntheses',
  existsSync(join(root, 'supabase/migrations/071_thread_syntheses.sql')),
  '071_thread_syntheses.sql'
)

assert(
  'synthesis-module',
  existsSync(join(root, 'lib/threads/synthesis.ts')) &&
    has('lib/threads/synthesis.ts', 'live_question') &&
    has('lib/threads/synthesis.ts', 'sharpenIfUnchanged'),
  'runThreadSynthesis + live_question falsifier guard'
)

assert(
  'not-graph-synthesiser',
  has('lib/threads/synthesis.ts', 'not a cross-graph thesis'),
  'distinct from graph Synthesiser'
)

assert(
  'trigger-confirm',
  has('lib/threads/proposals.ts', 'scheduleThreadSynthesis'),
  'synthesis scheduled on confirm resolve'
)

assert(
  'trigger-pipeline',
  has('lib/agents/capture-pipeline.ts', 'scheduleThreadSynthesisForIdea'),
  'synthesis scheduled after capture pipeline agents'
)

assert(
  'api-thread-state',
  existsSync(join(root, 'app/api/threads/[threadId]/route.ts')) &&
    has('app/api/threads/[threadId]/route.ts', 'last completed'),
  'GET /api/threads/[threadId] serves last completed state'
)

assert(
  'home-refresh',
  has('app/(main)/threads/_components/ThreadsHomeClient.tsx', 'enterDeep') &&
    has('app/(main)/threads/_components/ThreadsHomeClient.tsx', 'Live claim') &&
    has('app/(main)/threads/_components/ThreadsHomeClient.tsx', 'ArcEdgeCard') &&
    has('lib/threads/edges.ts', 'loadThreadArcEdges') &&
    has('lib/threads/edges.ts', 'FAMILY_EDGE_TYPES'),
  'Threads home: arc cards with thoughts, click enters deep view; in-arc edges'
)

assert(
  'synthesis-thinker-context',
  has('lib/threads/synthesis.ts', 'buildCognitiveMapInjection') &&
    has('lib/threads/synthesis.ts', 'buildLanguageInjection') &&
    has('lib/threads/synthesis.ts', 'THREAD_SYNTHESIS_COGNITIVE_INSTRUCTIONS'),
  'thread synthesis uses thinker-model + linguistic context'
)

assert(
  'exports',
  has('lib/threads/index.ts', 'runThreadSynthesis'),
  'index exports synthesis'
)

assert(
  'exports-schedule',
  has('lib/threads/synthesis.ts', 'export function scheduleThreadSynthesis') &&
    has('lib/threads/synthesis.ts', 'export async function runThreadSynthesis'),
  'schedule + run exported'
)

const failureModes = [
  {
    id: 'FM1',
    mode: 'LLM parse failure',
    impact: 'No new synthesis row',
    fallback: 'Keep prior threads.* fields; home still shows last completed',
  },
  {
    id: 'FM2',
    mode: 'Identical live_question returned',
    impact: 'Restating / vault behavior',
    fallback: 'sharpenIfUnchanged rewrites question from latest capture',
  },
  {
    id: 'FM3',
    mode: 'Synthesis still running at open',
    impact: 'Briefly stale state',
    fallback: 'Serve last completed; UI polls for update',
  },
  {
    id: 'FM4',
    mode: 'thread_syntheses table missing',
    impact: 'History insert fails',
    fallback: 'Still mirrors onto threads.*; capture unaffected',
  },
  {
    id: 'FM5',
    mode: 'Double schedule (confirm + pipeline)',
    impact: 'Extra LLM call',
    fallback: 'Latest overwrite; acceptable for V1',
  },
]

const failed = checks.filter((c) => !c.ok)
console.log('=== Threads P3 Audit ===\n')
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
  console.error('P3 audit failed')
  process.exit(1)
}
console.log('P3 audit OK')
