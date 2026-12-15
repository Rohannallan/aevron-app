/**
 * Fix 3 + Fix 4 verification.
 * Parser mock is local. Live + mint reuse the Case 1 recheck tst account.
 *
 *   npx tsx scripts/phase-validator-json-and-sourcing.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { readFileSync, writeFileSync } from 'node:fs'

config({ path: '.env.local' })

process.env.THREADS_CLASSIFY_ENABLED = 'false'
process.env.NEXT_PUBLIC_APP_URL =
  process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3001'

import { cleanModelJsonText } from '../lib/agents/model-json'
import { mintFormIdea } from '../lib/capture/mint-form-idea'
import { runFormCapturePipeline } from '../lib/agents/capture-pipeline'
import { createServiceClient } from '../lib/supabase/service'
import { handoffCaptureToExplorer } from '../lib/capture/explorer-handoff'
import { looksTruncated } from '../app/agents/explorer-input-calibration'
import { buildExplorerEvidenceTriageBlock } from '../lib/exploration/explorer-evidence-triage'

const OUT = '.tmp-validator-json-and-sourcing.json'
const ACCOUNT = '.tmp-parity-case1-recheck-account.json'

const PROMPT =
  'Most people who post daily never convert readers. Where am I wrong about that pattern? Fact-check it against what I already recorded.'

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}

function parserTests() {
  const fenced = `CAGR checks out. Now the verdict.

\`\`\`json
{
  "verdict": "pivot",
  "conditions_that_change_this": "cohort test",
  "problem_validation": { "signal": "strong" }
}
\`\`\`
`
  const parsed = JSON.parse(cleanModelJsonText(fenced)) as { verdict: string }
  assert(parsed.verdict === 'pivot', 'fenced+preamble extract failed')

  const preambleOnly = `Here is the verdict.\n{"verdict":"kill","n":1}`
  assert(
    (JSON.parse(cleanModelJsonText(preambleOnly)) as { verdict: string }).verdict ===
      'kill',
    'preamble-only extract failed'
  )

  const clean = '{"verdict":"pursue"}'
  assert(
    (JSON.parse(cleanModelJsonText(clean)) as { verdict: string }).verdict ===
      'pursue',
    'clean JSON regression'
  )

  const nested = `Note.\n\`\`\`json\n{"a":{"b":[1,2,3]},"verdict":"wait"}\n\`\`\``
  assert(
    (JSON.parse(cleanModelJsonText(nested)) as { verdict: string }).verdict ===
      'wait',
    'nested object extract failed'
  )

  console.log('PASS parser mock (fence+preamble, preamble-only, clean, nested)')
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
      .select('validator_status, signal_status')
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
    .select('validator_status, signal_status')
    .eq('id', ideaId)
    .maybeSingle()
  return data
}

async function main() {
  parserTests()

  const block = buildExplorerEvidenceTriageBlock('validator')
  assert(block?.includes('Training memory'), 'overlay missing training-memory rule')
  assert(block?.includes('EVERY external statistic'), 'overlay missing unconditional rule')

  const prev = JSON.parse(readFileSync(ACCOUNT, 'utf8')) as {
    email: string
    userId: string
  }
  const sb = admin()
  console.log('reusing', prev.email, prev.userId)

  console.log('\n=== LIVE ===')
  const liveHandoff = await handoffCaptureToExplorer({
    supabase: sb,
    userId: prev.userId,
    content: PROMPT,
    persistDecision: 'reply_only',
    scheduleTurn: 'await',
  })
  if (!liveHandoff.ok) throw new Error(liveHandoff.error)
  const { data: liveAssistant } = await sb
    .from('session_messages')
    .select('id, content, matching_agent, stream_status')
    .eq('session_id', liveHandoff.sessionId)
    .eq('role', 'assistant')
    .order('turn_number', { ascending: false })
    .limit(1)
    .maybeSingle()
  const liveText = (liveAssistant?.content as string | undefined) ?? ''
  const live = {
    sessionId: liveHandoff.sessionId,
    matching_agent: liveAssistant?.matching_agent ?? null,
    stream_status: liveAssistant?.stream_status ?? null,
    truncatedHeuristic: looksTruncated(liveText),
    has42x: /4\.2\s*x/i.test(liveText),
    text: liveText,
  }
  console.log('live', {
    matching_agent: live.matching_agent,
    stream_status: live.stream_status,
    has42x: live.has42x,
    len: liveText.length,
  })

  console.log('\n=== ASYNC MINT (no forced Validator) ===')
  const minted = await mintFormIdea({
    supabase: sb,
    userId: prev.userId,
    rawContent: PROMPT,
    schedulePipeline: 'none',
  })
  if (!minted.ok) throw new Error(minted.error)
  await runFormCapturePipeline({
    ideaId: minted.ideaId,
    userId: prev.userId,
    rawContent: PROMPT,
    isMarkedAsProject: false,
    serviceClient: createServiceClient(),
  })
  const ideaAfter = await waitForValidator(sb, minted.ideaId, 240_000)
  const { data: progression } = await sb
    .from('idea_progressions')
    .select('agent_type, output, created_at')
    .eq('idea_id', minted.ideaId)
    .eq('agent_type', 'validator')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  const asyncResult = {
    ideaId: minted.ideaId,
    validator_status: ideaAfter?.validator_status ?? null,
    signal_status: ideaAfter?.signal_status ?? null,
    persisted: Boolean(progression?.output),
    verdict: (progression?.output as { verdict?: string } | null)?.verdict ?? null,
  }
  console.log('async', asyncResult)

  const report = {
    live,
    async: asyncResult,
    parserPass: true,
    generatedAt: new Date().toISOString(),
  }
  writeFileSync(OUT, JSON.stringify(report, null, 2))
  console.log('wrote', OUT)

  if (ideaAfter?.validator_status !== 'completed' || !progression?.output) {
    console.error('FAIL async persist')
    process.exit(1)
  }
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
