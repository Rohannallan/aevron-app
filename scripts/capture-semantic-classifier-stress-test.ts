/**
 * Capture-flow orchestrator eval harness.
 *
 * Classifier-only (corpus):
 *   npx tsx scripts/capture-semantic-classifier-stress-test.ts
 *   npx tsx scripts/capture-semantic-classifier-stress-test.ts --strict
 *
 * Mint + Tier-1 + gate routing (legacy e2e, uses corpus subset / all):
 *   npx tsx scripts/capture-semantic-classifier-stress-test.ts --e2e
 */
import { config } from 'dotenv'

config({ path: '.env.local' })

process.env.THREADS_CLASSIFY_ENABLED = 'false'

import { createClient } from '@supabase/supabase-js'
import { classifyCaptureSemantic } from '../lib/capture/capture-semantic-classifier'
import {
  CAPTURE_ORCHESTRATOR_CORPUS,
  type CaptureOrchestratorCorpusCase,
} from '../lib/capture/capture-orchestrator-corpus'
import { runUnifiedCapture } from '../lib/capture/unified-entry'
import {
  loadOutputAgentGate,
  shouldScheduleCaptureOrchestrate,
  shouldSkipCaptureOrchestrate,
} from '../lib/capture/output-agent-gate'

const E2E = process.argv.includes('--e2e')
const STRICT = process.argv.includes('--strict')
const USER_ID = process.env.CAPTURE_E2E_USER_ID ?? ''

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}

type CaseResult = {
  c: CaptureOrchestratorCorpusCase
  modelState: string
  effectiveState: string
  confidence: number
  lowConfidence: boolean
  reasoning: string
  match: boolean
}

async function runClassifierOnly() {
  console.log('=== Capture-flow orchestrator corpus eval ===\n')
  console.log(`cases: ${CAPTURE_ORCHESTRATOR_CORPUS.length}  strict=${STRICT}\n`)

  const results: CaseResult[] = []

  for (const c of CAPTURE_ORCHESTRATOR_CORPUS) {
    const semantic = await classifyCaptureSemantic(c.text)
    const match = semantic.state === c.expected
    results.push({
      c,
      modelState: semantic.modelState,
      effectiveState: semantic.state,
      confidence: semantic.confidence,
      lowConfidence: semantic.lowConfidence,
      reasoning: semantic.reasoning,
      match,
    })

    const tag = match ? 'MATCH' : c.borderline ? 'MISS(borderline)' : 'MISS'
    console.log(`--- ${c.id} [${tag}] ---`)
    console.log(`persona/category: ${c.persona} / ${c.category}`)
    console.log(`text: ${JSON.stringify(c.text)}`)
    console.log(`expected: ${c.expected}${c.borderline ? ' (borderline)' : ''} — ${c.why}`)
    console.log(
      `got: effective=${semantic.state} model=${semantic.modelState} conf=${semantic.confidence.toFixed(2)} low=${semantic.lowConfidence}`
    )
    console.log(`reasoning: ${semantic.reasoning}`)
    console.log('')
  }

  const nonBorder = results.filter((r) => !r.c.borderline)
  const border = results.filter((r) => r.c.borderline)
  const nonBorderMisses = nonBorder.filter((r) => !r.match)
  const borderMisses = border.filter((r) => !r.match)

  const byCategory = new Map<string, { n: number; hits: number }>()
  for (const r of results) {
    const key = r.c.category
    const row = byCategory.get(key) ?? { n: 0, hits: 0 }
    row.n++
    if (r.match) row.hits++
    byCategory.set(key, row)
  }

  const byExpected = new Map<string, { n: number; hits: number }>()
  for (const r of results) {
    const key = r.c.expected
    const row = byExpected.get(key) ?? { n: 0, hits: 0 }
    row.n++
    if (r.match) row.hits++
    byExpected.set(key, row)
  }

  console.log('=== Summary ===')
  console.log(
    `overall: ${results.filter((r) => r.match).length}/${results.length} MATCH (${(
      (100 * results.filter((r) => r.match).length) /
      results.length
    ).toFixed(1)}%)`
  )
  console.log(
    `non-borderline: ${nonBorder.length - nonBorderMisses.length}/${nonBorder.length} MATCH; misses=${nonBorderMisses.length}`
  )
  console.log(
    `borderline: ${border.length - borderMisses.length}/${border.length} MATCH; misses=${borderMisses.length}`
  )

  console.log('\nby category:')
  for (const [cat, row] of [...byCategory.entries()].sort()) {
    console.log(`  ${cat}: ${row.hits}/${row.n}`)
  }
  console.log('\nby expected:')
  for (const [exp, row] of [...byExpected.entries()].sort()) {
    console.log(`  ${exp}: ${row.hits}/${row.n}`)
  }

  if (nonBorderMisses.length) {
    console.log('\n=== Non-borderline misses ===')
    for (const r of nonBorderMisses) {
      console.log(
        `  ${r.c.id}: expected=${r.c.expected} got=${r.effectiveState} (model=${r.modelState}) — ${r.reasoning}`
      )
    }
  }
  if (borderMisses.length) {
    console.log('\n=== Borderline misses (informational) ===')
    for (const r of borderMisses) {
      console.log(
        `  ${r.c.id}: expected=${r.c.expected} got=${r.effectiveState} (model=${r.modelState})`
      )
    }
  }

  if (STRICT && nonBorderMisses.length > 0) {
    console.error(`\n--strict: failing with ${nonBorderMisses.length} non-borderline miss(es)`)
    process.exit(1)
  }
}

async function runE2e() {
  const sb = admin()
  console.log('=== Capture gate e2e (classify + mint + Tier 1) ===\n')

  const pipelineLogs: string[] = []
  const origLog = console.log
  console.log = (...args: unknown[]) => {
    const line = args.map(String).join(' ')
    pipelineLogs.push(line)
    origLog(...args)
  }

  // Keep e2e bounded: original R2-ish + a few boundary cases
  const e2eCases = CAPTURE_ORCHESTRATOR_CORPUS.filter(
    (c) => c.id.startsWith('r2-') || ['stu-quiz-me', 'biz-understaffed', 'fnd-fifty-emails-firm', 'life-estate-letter'].includes(c.id)
  )

  for (const c of e2eCases) {
    pipelineLogs.length = 0
    const tag = `[r3-e2e-${Date.now()}]`
    const text = `${tag} ${c.text}`

    const semantic = await classifyCaptureSemantic(text)
    const result = await runUnifiedCapture({
      supabase: sb,
      userId: USER_ID,
      rawContent: text,
      schedulePipeline: 'await',
      scheduleTurn: 'none',
    })

    if (!result.ok || result.skipped) {
      console.log(`--- ${c.id} --- SKIPPED/FAILED`, result)
      continue
    }

    const gate = result.ideaId ? await loadOutputAgentGate(sb, result.ideaId) : null
    const orchestrateScheduled = pipelineLogs.some((l) =>
      l.includes('[capture-pipeline] scheduling orchestrate')
    )
    const orchestrateSkipped = pipelineLogs.some((l) =>
      l.includes('[capture-pipeline] orchestrate skipped')
    )

    console.log(`--- ${c.id} ---`)
    console.log(`semanticState: ${result.semanticState}`)
    console.log(`gate: ${gate?.status ?? 'null'}`)
    console.log(`sessionId: ${result.sessionId ?? '(none)'}`)
    console.log(`orchestrateScheduled: ${orchestrateScheduled}`)
    console.log(`orchestrateSkipped: ${orchestrateSkipped}`)
    console.log(
      `gate helpers: skip=${shouldSkipCaptureOrchestrate(gate)} schedule=${shouldScheduleCaptureOrchestrate(gate)}`
    )

    const expectExplorer = semantic.state === 'EXPLORER'
    const expectAuto = semantic.state === 'AUTO_OUTPUT'

    const okGate = gate?.status === semantic.state
    const okSession = expectExplorer ? !!result.sessionId : !result.sessionId
    const okOrchestrate = expectAuto
      ? orchestrateScheduled && !orchestrateSkipped
      : orchestrateSkipped && !orchestrateScheduled

    console.log(
      `checks: gate=${okGate ? 'pass' : 'FAIL'} session=${okSession ? 'pass' : 'FAIL'} tier2=${okOrchestrate ? 'pass' : 'FAIL'}`
    )
    console.log('')
  }

  console.log = origLog
}

async function main() {
  if (E2E) {
    await runE2e()
  } else {
    await runClassifierOnly()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
