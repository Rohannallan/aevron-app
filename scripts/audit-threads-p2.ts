/**
 * P2 continuity-threads audit — agent/Explorer injection.
 * Run: node --import tsx scripts/audit-threads-p2.ts
 */
import { readFileSync, existsSync } from 'fs'
import { join } from 'path'
import {
  formatSharedThreadPairNote,
  formatThreadCapturePacketInjection,
  THREAD_CONNECTOR_INSTRUCTIONS,
} from '../lib/threads/agent-context'
import { formatThreadActivityBriefInjection } from '../lib/threads/activity-brief'
import type { ThreadCapturePacket } from '../lib/threads/types'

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
  'agent-context-module',
  existsSync(join(root, 'lib/threads/agent-context.ts')),
  'lib/threads/agent-context.ts'
)

assert(
  'thinker-context-field',
  has('lib/agents/cognitive-map-context.ts', 'threadContinuityInjection'),
  'ThinkerContext includes threadContinuityInjection'
)

assert(
  'connector-pair-rules',
  has('app/agents/connector.ts', 'THREAD_CONNECTOR_INSTRUCTIONS') &&
    has('app/agents/connector.ts', 'threadPairNoteFor'),
  'Connector loads pair notes + continuity instructions'
)

assert(
  'connector-contradiction-sequential',
  has('app/agents/connector.ts', 'Sequential states of the same thread'),
  'Connector prompt: sequential ≠ contradiction'
)

assert(
  'capture-meta-thread',
  has('lib/agents/contracts.ts', 'priorOpenTensions') &&
    has('app/agents/connector.ts', 'threadId: focalPacket'),
  'ConnectorCaptureMeta carries thread packet fields'
)

assert(
  'explorer-static',
  has('app/agents/explorer-types.ts', 'thread_activity_injection') &&
    has('app/agents/explorer-context.ts', 'thread_activity_injection: threadContinuityInjection') &&
    has('app/agents/explorer-context.ts', 'CAPTURE THREAD CONTINUITY'),
  'Explorer static context serializes thread activity'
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
]
for (const a of agents) {
  assert(
    `agent-${a}`,
    has(`app/agents/${a}.ts`, 'threadContinuityInjection'),
    `${a}.ts receives threadContinuityInjection`
  )
  assert(
    `agent-${a}-clock`,
    has(`app/agents/${a}.ts`, 'worldClockInjection'),
    `${a}.ts receives worldClockInjection`
  )
}

const packetA: ThreadCapturePacket = {
  capture_text: 'session 1 diagnosis',
  thread_id: 't1',
  thread_position: 1,
  thread_title: 'Sport Federation',
  prior_open_tensions: ['athlete communication vs drill load'],
  thread_direction: 'forward_move',
  live_question: 'What sequencing unlocks communication?',
}
const packetB: ThreadCapturePacket = {
  ...packetA,
  capture_text: 'what to improve in session 2',
  thread_position: 2,
}
const note = formatSharedThreadPairNote(packetA, packetB)
assert(
  'same-thread-note',
  !!note && note.includes('same arc') && note.includes('not a contradiction'),
  'same-thread pair note'
)
assert(
  'packet-format',
  formatThreadCapturePacketInjection(packetB).includes('thread_position: 2'),
  'packet injection includes position'
)
assert(
  'connector-instructions',
  THREAD_CONNECTOR_INSTRUCTIONS.includes('what moved'),
  'connector instructions ask what moved'
)
assert(
  'empty-brief-safe',
  formatThreadActivityBriefInjection({
    active: [],
    quiet: [],
    archived_count: 0,
    hottest_thread_id: null,
  }) === '',
  'empty brief still safe'
)

const failureModes = [
  {
    id: 'FM1',
    mode: 'thread tables missing / brief load fails',
    impact: 'threadContinuityInjection null',
    fallback: 'Agents run as pre-P2; fetchThinkerContext catches errors',
  },
  {
    id: 'FM2',
    mode: 'Idea unthreaded (P1 expired)',
    impact: 'No packet; activity brief may still list other arcs',
    fallback: 'Standalone pair analysis; normal contradiction rules',
  },
  {
    id: 'FM3',
    mode: 'Edge run-connector duplicate code lacks injection',
    impact: 'Cron Edge path may miss thread context',
    fallback: 'App connector path is primary for capture; Edge sync is V2 follow-up',
  },
  {
    id: 'FM4',
    mode: 'Old Explorer sessions without thread_activity_injection',
    impact: 'Field undefined',
    fallback: 'serializeStaticContext skips missing field; optional on type',
  },
  {
    id: 'FM5',
    mode: 'THREADS_CLASSIFY_ENABLED=false',
    impact: 'No continuity injection',
    fallback: 'Explicit kill switch — agents unchanged from baseline',
  },
]

const failed = checks.filter((c) => !c.ok)
console.log('=== Threads P2 Audit ===\n')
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
  console.error('P2 audit failed')
  process.exit(1)
}
console.log('P2 audit OK')
