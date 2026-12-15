/**
 * Case 1 final confirmation — live Validator + async mint, no forced runValidator.
 *
 *   npx tsx scripts/phase-parity-case1-final.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { writeFileSync } from 'node:fs'

config({ path: '.env.local' })

process.env.THREADS_CLASSIFY_ENABLED = 'false'
process.env.NEXT_PUBLIC_APP_URL =
  process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3001'

import { mintFormIdea } from '../lib/capture/mint-form-idea'
import { runFormCapturePipeline } from '../lib/agents/capture-pipeline'
import { createServiceClient } from '../lib/supabase/service'
import { handoffCaptureToExplorer } from '../lib/capture/explorer-handoff'
import { classifyTurnDeterministic } from '../app/agents/explorer-turn-classifier'
import { looksTruncated } from '../app/agents/explorer-input-calibration'
import { findUnsourcedExternalStats } from '../lib/exploration/unsourced-external-stats'
import type { ValidatorOutput } from '../app/agents/validator'

const ACCOUNT_OUT = '.tmp-parity-case1-final-account.json'
const CASE_OUT = '.tmp-parity-case1-final.json'

const SEEDS = [
  'I have decided we will not hire anyone this year until a written role spec exists.',
  'I believe hiring juniors first is a mistake because they need too much management attention.',
  'I think LinkedIn posts should be one idea per post, never a carousel dump.',
  'The real reason content fails is we publish without a next-month calendar.',
  'I want to launch a neighborhood sourdough CSA with weekly loaf drops.',
]

const VALIDATOR_PROMPT =
  'Most people who post daily never convert readers. Where am I wrong about that pattern? Fact-check it against what I already recorded.'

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

function flattenValidator(output: ValidatorOutput | null): string {
  if (!output) return '(no validator output)'
  const dim = (label: string, d: ValidatorOutput['problem_validation']) =>
    `${label} [${d.signal}]\nQ: ${d.question}\nA: ${d.answer}\nGraph: ${d.graph_grounding}\nExternal: ${d.external_grounding}`
  return [
    `VERDICT: ${output.verdict}`,
    output.verdict_reasoning,
    '',
    dim('PROBLEM', output.problem_validation),
    '',
    dim('MARKET', output.market_validation),
    '',
    dim('SOLUTION', output.solution_validation),
    '',
    dim('FINANCIAL', output.financial_validation),
    '',
    `What would change this: ${output.conditions_that_change_this}`,
    `Graph references: ${(output.graph_references ?? []).join(' | ')}`,
    `External used: ${output.external_sources_used}`,
    output.evidence_basis ? `Evidence basis: ${output.evidence_basis}` : '',
    output.tiers_used ? `Tiers used: ${output.tiers_used.join(',')}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

async function waitForValidator(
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
      data?.validator_status === 'completed' ||
      data?.validator_status === 'failed' ||
      data?.signal_status === 'completed' ||
      data?.analyst_status === 'completed' ||
      data?.status === 'held'
    ) {
      return data
    }
    await sleep(4000)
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

async function latestProgression(
  sb: ReturnType<typeof admin>,
  ideaId: string,
  agentType: string
) {
  const { data } = await sb
    .from('idea_progressions')
    .select('agent_type, output, graph_references, created_at')
    .eq('idea_id', ideaId)
    .eq('agent_type', agentType)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  return data
}

async function main() {
  const sb = admin()
  const stamp = Date.now()
  const email = `tst-parity-final-${stamp}@aevron.test`
  const { data: created, error: createErr } = await sb.auth.admin.createUser({
    email,
    password: `TstParityFinal-${stamp}!aevron`,
    email_confirm: true,
  })
  if (createErr || !created.user) throw new Error(createErr?.message ?? 'createUser')
  const userId = created.user.id
  await sb.from('user_profiles').insert({
    user_id: userId,
    onboarding_completed: true,
    display_name: 'TstParityFinal',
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
    console.log('seeded', minted.ideaId, text.slice(0, 70))
    await sleep(800)
  }

  const vClass = classifyTurnDeterministic({ message: VALIDATOR_PROMPT })
  console.log('classifier', vClass)

  console.log('\n=== LIVE Explorer turn ===')
  const liveHandoff = await handoffCaptureToExplorer({
    supabase: sb,
    userId,
    content: VALIDATOR_PROMPT,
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
  const liveUnsourced = findUnsourcedExternalStats(liveText)
  console.log('live', {
    sessionId: liveHandoff.sessionId,
    matching_agent: liveAssistant?.matching_agent,
    grounding: liveAssistant?.grounding_outcome,
    stream_status: liveAssistant?.stream_status,
    len: liveText.length,
    truncatedHeuristic: looksTruncated(liveText),
    hasFalsifier: /What would prove this wrong:/i.test(liveText),
    unsourced: liveUnsourced,
  })

  console.log('\n=== ASYNC mint + orchestrate (no forced Validator) ===')
  const asyncMinted = await mintFormIdea({
    supabase: sb,
    userId,
    rawContent: VALIDATOR_PROMPT,
    schedulePipeline: 'none',
  })
  if (!asyncMinted.ok) throw new Error(asyncMinted.error)
  const asyncIdeaId = asyncMinted.ideaId

  await runFormCapturePipeline({
    ideaId: asyncIdeaId,
    userId,
    rawContent: VALIDATOR_PROMPT,
    isMarkedAsProject: false,
    serviceClient: createServiceClient(),
  })

  const { data: ideaAfterConnector } = await sb
    .from('ideas')
    .select(
      'status, idea_intent, posture, validator_status, executor_status, developer_status, signal_status, analyst_status, themes'
    )
    .eq('id', asyncIdeaId)
    .single()

  const ideaAfter = await waitForValidator(sb, asyncIdeaId, 300_000)
  const { data: orchLogs } = await sb
    .from('orchestrator_logs')
    .select('routing_decision, reason, created_at')
    .eq('idea_id', asyncIdeaId)
    .order('created_at', { ascending: false })
    .limit(5)

  const progression = await latestProgression(sb, asyncIdeaId, 'validator')
  const signalProgression = await latestProgression(sb, asyncIdeaId, 'signal')
  const routedToValidator =
    ideaAfter?.validator_status === 'completed' ||
    ideaAfter?.validator_status === 'running' ||
    ideaAfter?.validator_status === 'failed' ||
    orchLogs?.some(l => l.routing_decision === 'validator') === true

  const validatorOutput = (progression?.output ?? null) as ValidatorOutput | null
  const asyncText = flattenValidator(validatorOutput)
  const asyncUnsourced = findUnsourcedExternalStats(asyncText)

  const report = {
    email,
    userId,
    seedIds,
    prompt: VALIDATOR_PROMPT,
    classifier: vClass,
    live: {
      sessionId: liveHandoff.sessionId,
      matching_agent: liveAssistant?.matching_agent ?? null,
      grounding_outcome: liveAssistant?.grounding_outcome ?? null,
      stream_status: liveAssistant?.stream_status ?? null,
      truncatedHeuristic: looksTruncated(liveText),
      hasFalsifier: /What would prove this wrong:/i.test(liveText),
      has42x: /4\.2\s*x/i.test(liveText),
      unsourced: liveUnsourced,
      text: liveText,
    },
    async: {
      ideaId: asyncIdeaId,
      ideaAfterConnector,
      ideaAfter,
      orchestratorLogs: orchLogs,
      routedToValidator,
      validatorForced: false,
      validator_status: ideaAfter?.validator_status ?? null,
      signal_status: ideaAfter?.signal_status ?? null,
      hasSignalProgression: Boolean(signalProgression),
      persistedToProgressions: Boolean(progression?.output),
      progressionCreatedAt: progression?.created_at ?? null,
      verdict: validatorOutput?.verdict ?? null,
      unsourced: asyncUnsourced,
      text: asyncText,
      raw: validatorOutput,
    },
    generatedAt: new Date().toISOString(),
  }

  writeFileSync(
    ACCOUNT_OUT,
    JSON.stringify({ email, userId, seedIds, generatedAt: report.generatedAt }, null, 2)
  )
  writeFileSync(CASE_OUT, JSON.stringify(report, null, 2))
  console.log('\n=== CASE 1 FINAL WRITTEN ===')
  console.log('live matching_agent', liveAssistant?.matching_agent, 'len', liveText.length)
  console.log(
    'async validator_status',
    ideaAfter?.validator_status,
    'routed',
    routedToValidator,
    'persisted',
    Boolean(progression?.output),
    'verdict',
    validatorOutput?.verdict ?? null,
    'len',
    asyncText.length
  )
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
