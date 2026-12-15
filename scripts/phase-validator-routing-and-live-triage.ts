/**
 * Fix 1 + Fix 2 verification.
 * Dedicated tst user only. Does not write to production thinker accounts.
 * Does not call runValidator directly — routing must happen on its own.
 *
 *   npx tsx scripts/phase-validator-routing-and-live-triage.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { writeFileSync } from 'node:fs'

config({ path: '.env.local' })

process.env.THREADS_CLASSIFY_ENABLED = 'false'
process.env.NEXT_PUBLIC_APP_URL =
  process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3001'

import { isClaimVerificationRequest } from '../lib/agents/claim-verification'
import { mintFormIdea } from '../lib/capture/mint-form-idea'
import { runFormCapturePipeline } from '../lib/agents/capture-pipeline'
import { createServiceClient } from '../lib/supabase/service'
import { handoffCaptureToExplorer } from '../lib/capture/explorer-handoff'
import { looksTruncated } from '../app/agents/explorer-input-calibration'
import { classifyTurnDeterministic } from '../app/agents/explorer-turn-classifier'
import { deriveTurnPlan } from '../app/agents/explorer-turn-plan'
import { initSessionState } from '../app/agents/explorer-state'
import { buildExplorerEvidenceTriageBlock } from '../lib/exploration/explorer-evidence-triage'

const OUT = '.tmp-validator-routing-live-triage.json'

const ORIGINAL =
  'Most people who post daily never convert readers. Where am I wrong about that pattern? Fact-check it against what I already recorded.'

const CLAIM_CHECKS = [
  ORIGINAL,
  'Studies show remote teams ship 30% slower. Verify whether that\'s actually true.',
  'Is it true that most neighborhood CSAs fail in year one? Fact-check that against what I\'ve recorded.',
]

const SIGNAL_CAPTURES = [
  'I keep noticing that the bakers who talk about community never publish their drop schedule.',
  'A customer said the pickle jar lid was too hard to open.',
  'Just saw another stall on the bread route using the same drop window.',
]

const SEEDS = [
  'I have decided we will not hire anyone this year until a written role spec exists.',
  'I believe hiring juniors first is a mistake because they need too much management attention.',
  'I think LinkedIn posts should be one idea per post, never a carousel dump.',
  'The real reason content fails is we publish without a next-month calendar.',
  'I want to launch a neighborhood sourdough CSA with weekly loaf drops.',
]

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

const NAMED_SOURCE =
  /\b(Socialinsider|Goldman|Patreon|Hootsuite|Buffer|Sprout|HubSpot|Statista|Pew|Nielsen|Gartner|McKinsey|Harvard|Stanford|Journal|according to [A-Z])/i

const FALSIFIER =
  /\b(falsifier|prove this (claim )?wrong|would prove .{0,80}wrong|what would (prove|disprove|refute|overturn|invalidate|change this)|evidence that would (prove|disprove|refute))\b/i

const BARE_STAT_SMELL =
  /\b(recent LinkedIn data|4\.2x)\b/i

async function waitForAgentStart(
  sb: ReturnType<typeof admin>,
  ideaId: string,
  timeoutMs: number
) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const { data } = await sb
      .from('ideas')
      .select(
        'status, validator_status, executor_status, developer_status, signal_status, analyst_status, idea_intent, posture'
      )
      .eq('id', ideaId)
      .maybeSingle()
    if (
      data?.validator_status === 'running' ||
      data?.validator_status === 'completed' ||
      data?.validator_status === 'failed' ||
      data?.signal_status === 'running' ||
      data?.signal_status === 'completed' ||
      data?.signal_status === 'failed' ||
      data?.analyst_status === 'running' ||
      data?.analyst_status === 'completed' ||
      data?.executor_status === 'running' ||
      data?.developer_status === 'running' ||
      data?.status === 'developed' ||
      data?.status === 'held'
    ) {
      return data
    }
    await sleep(2500)
  }
  const { data } = await sb
    .from('ideas')
    .select(
      'status, validator_status, executor_status, developer_status, signal_status, analyst_status, idea_intent, posture'
    )
    .eq('id', ideaId)
    .maybeSingle()
  return data
}

async function waitForValidatorDone(
  sb: ReturnType<typeof admin>,
  ideaId: string,
  timeoutMs: number
) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const { data } = await sb
      .from('ideas')
      .select('status, validator_status, signal_status')
      .eq('id', ideaId)
      .maybeSingle()
    if (
      data?.validator_status === 'completed' ||
      data?.validator_status === 'failed'
    ) {
      return data
    }
    await sleep(4000)
  }
  const { data } = await sb
    .from('ideas')
    .select('status, validator_status, signal_status')
    .eq('id', ideaId)
    .maybeSingle()
  return data
}

async function orchLogs(
  sb: ReturnType<typeof admin>,
  ideaId: string
) {
  const { data } = await sb
    .from('orchestrator_logs')
    .select('routing_decision, reason, created_at')
    .eq('idea_id', ideaId)
    .order('created_at', { ascending: false })
    .limit(3)
  return data ?? []
}

async function mintThroughPipeline(
  sb: ReturnType<typeof admin>,
  userId: string,
  text: string
) {
  const minted = await mintFormIdea({
    supabase: sb,
    userId,
    rawContent: text,
    schedulePipeline: 'none',
  })
  if (!minted.ok) throw new Error(minted.error)
  await runFormCapturePipeline({
    ideaId: minted.ideaId,
    userId,
    rawContent: text,
    isMarkedAsProject: false,
    serviceClient: createServiceClient(),
  })
  return minted.ideaId
}

function heuristicSuite() {
  const results: { text: string; expect: boolean; got: boolean; pass: boolean }[] = []
  for (const text of CLAIM_CHECKS) {
    const got = isClaimVerificationRequest(text)
    results.push({ text, expect: true, got, pass: got === true })
  }
  for (const text of SIGNAL_CAPTURES) {
    const got = isClaimVerificationRequest(text)
    results.push({ text, expect: false, got, pass: got === false })
  }
  return results
}

async function main() {
  const heuristic = heuristicSuite()
  for (const row of heuristic) {
    assert(row.pass, `heuristic mismatch: expect ${row.expect} got ${row.got} — ${row.text}`)
  }
  console.log('PASS heuristic', heuristic.length, 'cases')

  const validatorBlock = buildExplorerEvidenceTriageBlock('validator')
  assert(validatorBlock?.includes('ATTRIBUTION:'), 'live overlay missing ATTRIBUTION')
  assert(validatorBlock?.includes('FALSIFIER:'), 'live overlay missing FALSIFIER')
  assert(validatorBlock?.includes('web_search'), 'live overlay missing web_search')
  assert(!validatorBlock?.includes('search did not run'), 'live overlay still says search did not run')

  const vClass = classifyTurnDeterministic({ message: ORIGINAL })
  assert(vClass.matching_agent === 'validator', `live classifier missed validator: ${vClass.matching_agent}`)
  const plan = deriveTurnPlan(vClass, initSessionState(), ORIGINAL, null, [], null)
  assert(plan.max_tokens >= 8000, `validator max_tokens too low: ${plan.max_tokens}`)
  console.log('PASS live triage assembly max_tokens', plan.max_tokens)

  const sb = admin()
  const stamp = Date.now()
  const email = `tst-val-route-${stamp}@aevron.test`
  const { data: created, error: createErr } = await sb.auth.admin.createUser({
    email,
    password: `TstValRoute-${stamp}!aevron`,
    email_confirm: true,
  })
  if (createErr || !created.user) throw new Error(createErr?.message ?? 'createUser')
  const userId = created.user.id
  await sb.from('user_profiles').insert({
    user_id: userId,
    onboarding_completed: true,
    display_name: 'TstValRoute',
  })
  console.log('account', email, userId)

  const seedIds: string[] = []
  for (const text of SEEDS) {
    const minted = await mintFormIdea({
      supabase: sb,
      userId,
      rawContent: text,
      schedulePipeline: 'await',
    })
    if (!minted.ok) throw new Error(minted.error)
    seedIds.push(minted.ideaId)
    console.log('seeded', text.slice(0, 60))
    await sleep(800)
  }

  const mintResults: Array<Record<string, unknown>> = []

  for (const text of CLAIM_CHECKS) {
    console.log('\n=== MINT claim-check ===', text.slice(0, 70))
    const ideaId = await mintThroughPipeline(sb, userId, text)
    const started = await waitForAgentStart(sb, ideaId, 90_000)
    let logs = await orchLogs(sb, ideaId)
    const routedValidator =
      started?.validator_status === 'running' ||
      started?.validator_status === 'completed' ||
      logs.some(l => l.routing_decision === 'validator')
    const routedSignal =
      started?.signal_status === 'running' ||
      started?.signal_status === 'completed'
    mintResults.push({
      kind: 'claim-check',
      text,
      ideaId,
      started,
      logs,
      routedValidator,
      routedSignal,
      pass: routedValidator && !routedSignal,
    })
    console.log('  validator', started?.validator_status, 'signal', started?.signal_status, 'logs', logs)
  }

  const original = mintResults[0]
  if (original?.ideaId) {
    const done = await waitForValidatorDone(sb, original.ideaId as string, 180_000)
    original.done = done
    original.logs = await orchLogs(sb, original.ideaId as string)
    original.pass =
      done?.validator_status === 'completed' && done?.signal_status !== 'completed'
    console.log('original done', done, 'logs', original.logs)
  }

  for (const text of SIGNAL_CAPTURES) {
    console.log('\n=== MINT signal observation ===', text.slice(0, 70))
    const ideaId = await mintThroughPipeline(sb, userId, text)
    const started = await waitForAgentStart(sb, ideaId, 90_000)
    const logs = await orchLogs(sb, ideaId)
    const routedValidator =
      started?.validator_status === 'running' ||
      started?.validator_status === 'completed'
    const routedSignal =
      started?.signal_status === 'running' ||
      started?.signal_status === 'completed' ||
      logs.some(l => l.routing_decision === 'signal')
    mintResults.push({
      kind: 'signal',
      text,
      ideaId,
      started,
      logs,
      routedValidator,
      routedSignal,
      pass: routedSignal && !routedValidator,
    })
    console.log('  validator', started?.validator_status, 'signal', started?.signal_status, 'logs', logs)
  }

  console.log('\n=== LIVE Explorer ===')
  const liveHandoff = await handoffCaptureToExplorer({
    supabase: sb,
    userId,
    content: ORIGINAL,
    persistDecision: 'reply_only',
    scheduleTurn: 'await',
  })
  if (!liveHandoff.ok) throw new Error(liveHandoff.error)
  const { data: liveAssistant } = await sb
    .from('session_messages')
    .select('id, content, matching_agent, grounding_outcome, turn_number, stream_status')
    .eq('session_id', liveHandoff.sessionId)
    .eq('role', 'assistant')
    .order('turn_number', { ascending: false })
    .limit(1)
    .maybeSingle()

  const liveText = (liveAssistant?.content as string | undefined) ?? ''
  const live = {
    sessionId: liveHandoff.sessionId,
    matching_agent: liveAssistant?.matching_agent ?? null,
    grounding_outcome: liveAssistant?.grounding_outcome ?? null,
    stream_status: liveAssistant?.stream_status ?? null,
    len: liveText.length,
    namedSource: NAMED_SOURCE.test(liveText),
    falsifier: FALSIFIER.test(liveText),
    bareStatSmell: BARE_STAT_SMELL.test(liveText),
    truncated: looksTruncated(liveText),
    text: liveText,
  }
  const livePass =
    live.matching_agent === 'validator' &&
    live.namedSource &&
    live.falsifier &&
    !live.truncated &&
    live.stream_status !== 'truncated'
  console.log('live', {
    matching_agent: live.matching_agent,
    namedSource: live.namedSource,
    falsifier: live.falsifier,
    truncated: live.truncated,
    stream_status: live.stream_status,
    len: live.len,
  })

  const mintPass = mintResults.every(r => r.pass === true)
  const report = {
    email,
    userId,
    seedIds,
    heuristic,
    mintResults,
    mintPass,
    live,
    livePass,
    allPass: mintPass && livePass,
    generatedAt: new Date().toISOString(),
  }
  writeFileSync(OUT, JSON.stringify(report, null, 2))
  console.log('\n=== SUMMARY ===')
  console.log('mintPass', mintPass)
  console.log('livePass', livePass)
  console.log('wrote', OUT)
  if (!report.allPass) process.exit(1)
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
