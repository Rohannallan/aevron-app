/**
 * P0 continuity-threads audit — pure unit checks (no DB).
 * Run: npx tsx scripts/audit-threads-p0.ts
 */
import {
  THREAD_CENTROID_LAMBDA,
  THREAD_DRIFT_BASELINE_K,
} from '../lib/threads/constants'
import {
  cosineSimilarity,
  euclideanDistance,
  weightedCentroid,
} from '../lib/threads/math'
import {
  extractDomainTerms,
  vocabularyOverlapScore,
} from '../lib/threads/vocabulary'
import { formatThreadActivityBriefInjection } from '../lib/threads/activity-brief'
import type { ThreadActivityBrief } from '../lib/threads/types'

type Check = { id: string; ok: boolean; detail: string }

const checks: Check[] = []

function assert(id: string, ok: boolean, detail: string) {
  checks.push({ id, ok, detail })
}

function unit(n: number): number[] {
  const v = new Array(8).fill(0)
  v[0] = n
  return v
}

{
  const a = [1, 0, 0]
  const b = [1, 0, 0]
  const c = [0, 1, 0]
  assert('cosine-identical', Math.abs(cosineSimilarity(a, b) - 1) < 1e-9, 'identical → 1')
  assert('cosine-orthogonal', Math.abs(cosineSimilarity(a, c)) < 1e-9, 'orthogonal → 0')
  assert('euclidean-zero', euclideanDistance(a, b) === 0, 'identical → 0')
  assert('euclidean-positive', euclideanDistance(a, c) > 0, 'orthogonal → >0')
}

{
  const newest = unit(1)
  const older = unit(0.2)
  const c = weightedCentroid([newest, older], THREAD_CENTROID_LAMBDA)
  assert('centroid-exists', !!c && c.length === 8, 'weighted centroid returns vector')
  assert(
    'centroid-recency',
    !!c && c[0]! > 0.5,
    'fixed λ weights recent capture more than older'
  )
}

{
  assert(
    'lambda-fixed-v1',
    THREAD_CENTROID_LAMBDA >= 0.1 && THREAD_CENTROID_LAMBDA <= 0.15,
    `λ=${THREAD_CENTROID_LAMBDA} in design band`
  )
  assert('drift-k-heuristic', THREAD_DRIFT_BASELINE_K === 5, 'K=5 logged for future upgrade')
}

{
  const sport = extractDomainTerms(
    'drill progression and training load for federation session structure'
  )
  const medical = extractDomainTerms(
    'anterior cruciate ligament and HRV protocol for clinical recovery'
  )
  const sportOverlap = vocabularyOverlapScore(sport, sport)
  const cross = vocabularyOverlapScore(sport, medical)
  assert('vocab-self-high', sportOverlap.score > 0.4, `self=${sportOverlap.score}`)
  assert(
    'vocab-cross-low',
    cross.score < sportOverlap.score,
    `sport vs medical cross=${cross.score} < self=${sportOverlap.score}`
  )
}

{
  const empty: ThreadActivityBrief = {
    active: [],
    quiet: [],
    archived_count: 0,
    hottest_thread_id: null,
  }
  assert(
    'brief-empty-safe',
    formatThreadActivityBriefInjection(empty) === '',
    'empty brief → empty injection (agents unblocked)'
  )

  const brief: ThreadActivityBrief = {
    active: [
      {
        thread_id: 't1',
        title: 'Sport Federation Improvement',
        live_question: 'What sequencing unlocks athlete communication?',
        open_tensions: ['athlete communication vs drill load'],
        capture_count: 14,
        last_activity_at: new Date().toISOString(),
        activity_score: 0.9,
        rank_score: 0.9,
        priority: 'normal',
        target_date: null,
        declared: false,
        status: 'active',
      },
    ],
    quiet: [],
    archived_count: 0,
    hottest_thread_id: 't1',
  }
  const text = formatThreadActivityBriefInjection(brief)
  assert('brief-has-hottest', text.includes('Hottest arc'), 'formats hottest')
  assert(
    'brief-not-contradiction',
    text.includes('not contradictions'),
    'instructs sequential ≠ contradiction'
  )
}

const failureModes = [
  {
    id: 'FM1',
    mode: 'match_thread_centroids RPC missing / migration not applied',
    impact: 'classify returns new_thread always',
    fallback: 'Capture pipeline continues without thread; log error; do not block agents',
  },
  {
    id: 'FM2',
    mode: 'confirmThreadAssignment DB error',
    impact: 'idea unthreaded',
    fallback: 'Return ok:false; agents run standalone envelope; retry via batch/override later',
  },
  {
    id: 'FM3',
    mode: 'δ insert fails after centroid update',
    impact: 'calibration gap only',
    fallback: 'Log and continue — centroid already written; never roll back membership',
  },
  {
    id: 'FM4',
    mode: 'activity brief query fails',
    impact: 'agents/Explorer miss continuity',
    fallback: 'Empty brief + empty injection string; agents behave as today',
  },
  {
    id: 'FM5',
    mode: 'batch propose over-clusters unrelated domains',
    impact: 'noisy proposals',
    fallback: 'Propose-only until review; commit is explicit; unassigned stay unthreaded',
  },
]

const failed = checks.filter((c) => !c.ok)
console.log('=== Threads P0 Audit ===\n')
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
  console.error('P0 audit failed')
  process.exit(1)
}
console.log('P0 audit OK')
