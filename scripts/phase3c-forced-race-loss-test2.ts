/**
 * Test 2 only — retraction after a forced race-loss, using wording below the 0.78
 * live pre-check (the original hiring-policy text now matches itself at 1.0).
 *
 *   npx tsx scripts/phase3c-forced-race-loss-test2.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { readFileSync, writeFileSync } from 'node:fs'

config({ path: '.env.local' })

process.env.NEXT_PUBLIC_APP_URL =
  process.env.NEXT_PUBLIC_APP_URL || 'http://127.0.0.1:9'
process.env.CRON_SECRET = process.env.CRON_SECRET || 'phase3c-forced-race-loss'

import { mintFormIdea } from '../lib/capture/mint-form-idea'
import { runFormCapturePipeline } from '../lib/agents/capture-pipeline'
import { createServiceClient } from '../lib/supabase/service'
import { handoffCaptureToExplorer } from '../lib/capture/explorer-handoff'
import { classifyCaptureContent } from '../lib/capture/persist-decision'
import { isPositionBearingClosed } from '../lib/capture/position-bearing'
import { hydrateSessionPipelineFollowups } from '../lib/exploration/pipeline-reconciliation'
import { MINT_REPLY_TIER1_GROUNDING_WAIT_MS } from '../lib/capture/tier1-grounding'
import { createIdeaEmbedding } from '../app/agents/tagger'
import type { ExplorationSession } from '../app/agents/explorer-types'

const OUT = '.tmp-forced-race-loss-report.json'
const USER = (process.env.E2E_USER_ID ?? '')
const FORCE_TIER1_WAIT_MS = 0

const TEXT =
  'I have decided to extend an offer to a senior backend person this week, spec or no spec. Can you help me think through compensation?'

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}

async function main() {
  if (MINT_REPLY_TIER1_GROUNDING_WAIT_MS !== 2_500) {
    throw new Error(`production wait mutated: ${MINT_REPLY_TIER1_GROUNDING_WAIT_MS}`)
  }

  const sb = admin()
  const embedding = await createIdeaEmbedding(TEXT)
  const { data: probe } = await sb.rpc('match_closed_posture_ideas', {
    query_embedding: embedding,
    match_user_id: USER,
    match_count: 5,
    min_similarity: 0.4,
    exclude_idea_ids: null,
  })
  console.log('closed?', isPositionBearingClosed(TEXT))
  console.log('classify', await classifyCaptureContent(TEXT))
  console.log(
    'probe',
    (probe ?? []).map((p: { similarity: number; raw_content: string }) => ({
      sim: Number(p.similarity).toFixed(3),
      text: p.raw_content.slice(0, 80),
    }))
  )
  const topSim = Number((probe ?? [])[0]?.similarity ?? 0)
  if (topSim > 0.78) {
    throw new Error(`probe still above 0.78 (${topSim}) — pick different wording`)
  }

  const minted = await mintFormIdea({
    supabase: sb,
    userId: USER,
    rawContent: TEXT,
    schedulePipeline: 'none',
  })
  if (!minted.ok) throw new Error(minted.error)

  const handoff = await handoffCaptureToExplorer({
    supabase: sb,
    userId: USER,
    content: TEXT,
    ideaId: minted.ideaId,
    persistDecision: 'reply_only',
    scheduleTurn: 'await',
    tier1WaitMs: FORCE_TIER1_WAIT_MS,
  })
  if (!handoff.ok) throw new Error(handoff.error)

  const { data: assistant } = await sb
    .from('session_messages')
    .select(
      'id, grounding_outcome, position_bearing_precheck, stream_status, matching_agent, content'
    )
    .eq('session_id', handoff.sessionId)
    .eq('role', 'assistant')
    .eq('turn_number', 1)
    .maybeSingle()

  const { data: awaiting } = await sb
    .from('explorer_turn_reconciliation')
    .select('*')
    .eq('idea_id', minted.ideaId)
    .eq('session_id', handoff.sessionId)

  console.log('after explorer', {
    grounding: assistant?.grounding_outcome,
    precheck: assistant?.position_bearing_precheck,
    stream: assistant?.stream_status,
    awaiting: (awaiting ?? []).map((r) => r.status),
  })

  await runFormCapturePipeline({
    ideaId: minted.ideaId,
    userId: USER,
    rawContent: TEXT,
    isMarkedAsProject: false,
    serviceClient: createServiceClient(),
  })

  const { data: recon } = await sb
    .from('explorer_turn_reconciliation')
    .select('*')
    .eq('idea_id', minted.ideaId)
    .eq('session_id', handoff.sessionId)

  const { data: edges } = await sb
    .from('knowledge_graph_edges')
    .select(
      'id, source_idea_id, target_idea_id, insight, contradiction, contradiction_reason, strength_score, insight_score'
    )
    .eq('user_id', USER)
    .is('archived_at', null)
    .or(`source_idea_id.eq.${minted.ideaId},target_idea_id.eq.${minted.ideaId}`)

  const { data: session } = await sb
    .from('exploration_sessions')
    .select('*')
    .eq('id', handoff.sessionId)
    .single()
  const reopened = await hydrateSessionPipelineFollowups(
    sb,
    session as ExplorationSession
  )

  const retract = (recon ?? []).find((r) => r.followup_kind === 'retraction')
  const body = typeof retract?.followup_body === 'string' ? retract.followup_body : ''
  const honest =
    body.includes('I should correct something') &&
    !body.includes('connected to something new')
  const pass =
    assistant?.grounding_outcome === 'tier0_only' &&
    assistant?.position_bearing_precheck === 'no_match' &&
    Boolean(retract) &&
    honest

  console.log('\n=== TEST 2 RETRY ===')
  console.log('pass', pass)
  console.log('grounding', assistant?.grounding_outcome)
  console.log('precheck', assistant?.position_bearing_precheck)
  console.log('kinds', (recon ?? []).map((r) => r.followup_kind))
  console.log(
    'contradictions',
    (edges ?? []).filter((e) => e.contradiction).length
  )
  console.log('BODY:\n', body || '(none)')
  console.log(
    'production wait still',
    MINT_REPLY_TIER1_GROUNDING_WAIT_MS,
    'untouched'
  )

  let prior: Record<string, unknown> = {}
  try {
    prior = JSON.parse(readFileSync(OUT, 'utf8')) as Record<string, unknown>
  } catch {
    prior = {}
  }
  const steps = Array.isArray(prior.steps) ? [...(prior.steps as unknown[])] : []
  const nextSteps = steps.filter(
    (s) =>
      typeof s === 'object' &&
      s !== null &&
      (s as { id?: string }).id !== '2a-tier0-and-precheck-miss' &&
      (s as { id?: string }).id !== '2b-retraction-body'
  )
  nextSteps.splice(2, 0, {
    id: '2a-tier0-and-precheck-miss',
    pass:
      assistant?.grounding_outcome === 'tier0_only' &&
      assistant?.position_bearing_precheck === 'no_match',
    notes: `grounding=${assistant?.grounding_outcome} precheck=${assistant?.position_bearing_precheck} probe_top=${topSim.toFixed(3)}`,
    evidence: {
      ideaId: minted.ideaId,
      sessionId: handoff.sessionId,
      text: TEXT,
      probe,
      assistant,
    },
  })
  nextSteps.splice(3, 0, {
    id: '2b-retraction-body',
    pass: Boolean(retract && honest),
    notes: retract
      ? `kind=${retract.followup_kind} body=${JSON.stringify(body)}`
      : `No retraction. kinds=${(recon ?? []).map((r) => r.followup_kind).join(',') || 'none'}`,
    evidence: {
      recon,
      followups: reopened.state.pending_pipeline_followups ?? [],
      edges,
      body,
    },
  })

  const report = {
    ...prior,
    productionWaitMs: MINT_REPLY_TIER1_GROUNDING_WAIT_MS,
    productionWaitUntouched: MINT_REPLY_TIER1_GROUNDING_WAIT_MS === 2_500,
    steps: nextSteps,
    texts: {
      ...((prior.texts as Record<string, unknown>) ?? {}),
      test2_retraction: body,
      test2_retry_text: TEXT,
    },
    test2RetryAt: new Date().toISOString(),
  }
  writeFileSync(OUT, JSON.stringify(report, null, 2))
  console.log('updated', OUT)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
