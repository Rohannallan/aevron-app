/**
 * Forced race-loss live verification for Phase 3c (reconciliation, retraction, dedup).
 * Uses the existing tst-live-verification-* account only.
 *
 * Production wait stays 2500ms. Race-loss is forced via the existing test-only
 * `tier1WaitMs` override (0ms) on Explorer handoff — never a shipped constant change.
 *
 *   npx tsx scripts/phase3c-forced-race-loss.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { writeFileSync } from 'node:fs'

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
import {
  MINT_REPLY_TIER1_GROUNDING_WAIT_MS,
} from '../lib/capture/tier1-grounding'
import { createIdeaEmbedding } from '../app/agents/tagger'
import type { ExplorationSession } from '../app/agents/explorer-types'

const OUT = '.tmp-forced-race-loss-report.json'
const EXISTING_USER_ID = (process.env.E2E_USER_ID ?? '')
const EXISTING_EMAIL = 'tst-live-verification-1787249477526@aevron.test'

/** Guaranteed timeout regardless of Tagger speed. Production constant is untouched. */
const FORCE_TIER1_WAIT_MS = 0

type StepResult = {
  id: string
  pass: boolean
  notes: string
  evidence?: Record<string, unknown>
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}

async function loadSession(
  sb: ReturnType<typeof admin>,
  sessionId: string
): Promise<ExplorationSession> {
  const { data, error } = await sb
    .from('exploration_sessions')
    .select('*')
    .eq('id', sessionId)
    .single()
  if (error || !data) throw new Error(error?.message ?? 'session missing')
  return data as ExplorationSession
}

async function assistantForTurn(
  sb: ReturnType<typeof admin>,
  sessionId: string,
  turnNumber: number
) {
  const { data, error } = await sb
    .from('session_messages')
    .select(
      'id, role, turn_number, content, grounding_outcome, position_bearing_precheck, matching_agent, stream_status'
    )
    .eq('session_id', sessionId)
    .eq('role', 'assistant')
    .eq('turn_number', turnNumber)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data
}

async function reconFor(
  sb: ReturnType<typeof admin>,
  ideaId: string,
  sessionId: string
) {
  const { data, error } = await sb
    .from('explorer_turn_reconciliation')
    .select('*')
    .eq('idea_id', ideaId)
    .eq('session_id', sessionId)
    .order('turn_number', { ascending: true })
  if (error) throw new Error(error.message)
  return data ?? []
}

async function ideaEdges(
  sb: ReturnType<typeof admin>,
  userId: string,
  ideaId: string
) {
  const { data, error } = await sb
    .from('knowledge_graph_edges')
    .select(
      'id, source_idea_id, target_idea_id, relationship_type, origin, insight, insight_score, contradiction, contradiction_reason, strength_score'
    )
    .eq('user_id', userId)
    .is('archived_at', null)
    .or(`source_idea_id.eq.${ideaId},target_idea_id.eq.${ideaId}`)
  if (error) throw new Error(error.message)
  return data ?? []
}

async function probeClosedMatches(
  sb: ReturnType<typeof admin>,
  userId: string,
  text: string,
  minSimilarity = 0.5
) {
  const embedding = await createIdeaEmbedding(text)
  if (!embedding) return []
  const { data, error } = await sb.rpc('match_closed_posture_ideas', {
    query_embedding: embedding,
    match_user_id: userId,
    match_count: 5,
    min_similarity: minSimilarity,
    exclude_idea_ids: null,
  })
  if (error) {
    console.warn('probeClosedMatches', error.message)
    return []
  }
  return (data ?? []) as Array<{
    id: string
    raw_content: string
    similarity: number
    posture: string
  }>
}

/**
 * Mint first (no pipeline), force race-loss on Explorer, confirm awaiting,
 * THEN run Tagger → Connector so the Connector hook sees the awaiting row.
 */
async function mintReplyForcedLoss(
  sb: ReturnType<typeof admin>,
  userId: string,
  content: string
) {
  const decision = await classifyCaptureContent(content)
  const minted = await mintFormIdea({
    supabase: sb,
    userId,
    rawContent: content,
    schedulePipeline: 'none',
  })
  if (!minted.ok) throw new Error(minted.error)

  const handoff = await handoffCaptureToExplorer({
    supabase: sb,
    userId,
    content,
    ideaId: minted.ideaId,
    persistDecision: 'reply_only',
    scheduleTurn: 'await',
    tier1WaitMs: FORCE_TIER1_WAIT_MS,
  })
  if (!handoff.ok) throw new Error(handoff.error)

  const assistant = await assistantForTurn(sb, handoff.sessionId, 1)
  const awaiting = await reconFor(sb, minted.ideaId, handoff.sessionId)

  let pipelineError: string | null = null
  try {
    await runFormCapturePipeline({
      ideaId: minted.ideaId,
      userId,
      rawContent: content,
      isMarkedAsProject: false,
      serviceClient: createServiceClient(),
    })
  } catch (err) {
    pipelineError = err instanceof Error ? err.message : String(err)
  }

  const afterPipeline = await reconFor(sb, minted.ideaId, handoff.sessionId)
  const idea = await sb
    .from('ideas')
    .select('id, status, persist_decision, posture, raw_content')
    .eq('id', minted.ideaId)
    .single()
  const edges = await ideaEdges(sb, userId, minted.ideaId)
  const session = await loadSession(sb, handoff.sessionId)
  const reopened = await hydrateSessionPipelineFollowups(sb, session)

  return {
    decision,
    ideaId: minted.ideaId,
    sessionId: handoff.sessionId,
    assistant,
    awaitingBeforePipeline: awaiting,
    reconAfterPipeline: afterPipeline,
    idea: idea.data,
    edges,
    pipelineError,
    followups: reopened.state.pending_pipeline_followups ?? [],
  }
}

async function main() {
  assert(
    MINT_REPLY_TIER1_GROUNDING_WAIT_MS === 2_500,
    `Production wait must stay 2500ms, got ${MINT_REPLY_TIER1_GROUNDING_WAIT_MS}`
  )

  const steps: StepResult[] = []
  const sb = admin()
  const { data: profile } = await sb
    .from('user_profiles')
    .select('user_id')
    .eq('user_id', EXISTING_USER_ID)
    .maybeSingle()
  assert(profile?.user_id === EXISTING_USER_ID, 'existing test account missing')
  console.log('account', EXISTING_EMAIL, EXISTING_USER_ID)
  console.log(
    'force wait',
    FORCE_TIER1_WAIT_MS,
    'production wait',
    MINT_REPLY_TIER1_GROUNDING_WAIT_MS
  )

  // ── Test 1: reconciliation on a genuinely new (but connectable) topic ──
  const fresh =
    'I want to launch a weekend fermented-pickle CSA that drops jars next to the bread route. Can you help me think through the first 90 days?'
  console.log('\n=== TEST 1 reconciliation ===')
  console.log('classify', await classifyCaptureContent(fresh), 'closed?', isPositionBearingClosed(fresh))
  const case1 = await mintReplyForcedLoss(sb, EXISTING_USER_ID, fresh)
  const resolved1 = case1.reconAfterPipeline.find((r) => r.status === 'resolved')
  const body1 =
    typeof resolved1?.followup_body === 'string' ? resolved1.followup_body : ''
  const awaitingStamped =
    case1.awaitingBeforePipeline.some((r) => r.status === 'awaiting') ||
    case1.reconAfterPipeline.some((r) => r.status === 'awaiting' || r.status === 'resolved')
  console.log('1 grounding', {
    outcome: case1.assistant?.grounding_outcome,
    precheck: case1.assistant?.position_bearing_precheck,
    stream: case1.assistant?.stream_status,
    ideaStatus: case1.idea?.status,
    awaitingBefore: case1.awaitingBeforePipeline.map((r) => r.status),
    reconAfter: case1.reconAfterPipeline.map((r) => ({
      status: r.status,
      kind: r.followup_kind,
    })),
    edgeCount: case1.edges.length,
    pipelineError: case1.pipelineError,
  })
  steps.push({
    id: '1a-tier0',
    pass:
      case1.assistant?.grounding_outcome === 'tier0_only' &&
      case1.assistant?.stream_status === 'complete',
    notes: `grounding=${case1.assistant?.grounding_outcome} stream=${case1.assistant?.stream_status}`,
    evidence: {
      ideaId: case1.ideaId,
      sessionId: case1.sessionId,
      assistant: case1.assistant,
      reply: case1.assistant?.content ?? null,
    },
  })
  steps.push({
    id: '1b-awaiting-then-resolved',
    pass:
      awaitingStamped &&
      resolved1?.status === 'resolved' &&
      resolved1?.followup_kind === 'reconciliation' &&
      body1.length > 40 &&
      case1.followups.some((f) => f.body === body1),
    notes: resolved1
      ? `status=${resolved1.status} kind=${resolved1.followup_kind} body=${JSON.stringify(body1)}`
      : `Did not resolve. rows=${JSON.stringify(case1.reconAfterPipeline)} edges=${case1.edges.length}`,
    evidence: {
      awaitingBeforePipeline: case1.awaitingBeforePipeline,
      reconAfterPipeline: case1.reconAfterPipeline,
      followups: case1.followups,
      edges: case1.edges,
      body: body1,
    },
  })

  // ── Test 2: retraction — below 0.78 live pre-check, Connector contradiction ──
  // Must stay below 0.78 vs existing closed ideas on this account. The original
  // "hire three engineers immediately" wording now matches itself at 1.0.
  const contradictHire =
    'I have decided to extend an offer to a senior backend person this week, spec or no spec. Can you help me think through compensation?'
  console.log('\n=== TEST 2 retraction (expect 3b-ii miss) ===')
  const probe2 = await probeClosedMatches(sb, EXISTING_USER_ID, contradictHire, 0.5)
  console.log(
    'closed?',
    isPositionBearingClosed(contradictHire),
    'probe top',
    probe2.slice(0, 3).map((p) => ({
      sim: Number(p.similarity).toFixed(3),
      text: p.raw_content.slice(0, 80),
    }))
  )
  const case2 = await mintReplyForcedLoss(sb, EXISTING_USER_ID, contradictHire)
  const retractRow = case2.reconAfterPipeline.find((r) => r.followup_kind === 'retraction')
  const retractBody =
    typeof retractRow?.followup_body === 'string' ? retractRow.followup_body : ''
  const honest =
    retractBody.includes('I should correct something') &&
    !retractBody.includes('connected to something new')
  const precheck2 = case2.assistant?.position_bearing_precheck
  const liveMiss = precheck2 === 'no_match' || precheck2 === 'skipped'
  console.log('2 grounding', {
    outcome: case2.assistant?.grounding_outcome,
    precheck: precheck2,
    kind: case2.reconAfterPipeline.map((r) => r.followup_kind),
    contradictions: case2.edges.filter((e) => e.contradiction).length,
  })
  steps.push({
    id: '2a-tier0-and-precheck-miss',
    pass:
      case2.assistant?.grounding_outcome === 'tier0_only' &&
      liveMiss &&
      precheck2 !== 'folded',
    notes: `grounding=${case2.assistant?.grounding_outcome} precheck=${precheck2} probe_top=${probe2[0] ? Number(probe2[0].similarity).toFixed(3) : 'none'}`,
    evidence: {
      ideaId: case2.ideaId,
      sessionId: case2.sessionId,
      precheck: precheck2,
      probe: probe2,
      assistant: case2.assistant,
      reply: case2.assistant?.content ?? null,
    },
  })
  steps.push({
    id: '2b-retraction-body',
    pass: Boolean(retractRow && honest && retractRow.followup_kind !== 'reconciliation'),
    notes: retractRow
      ? `kind=${retractRow.followup_kind} body=${JSON.stringify(retractBody)}`
      : `No retraction. kinds=${case2.reconAfterPipeline.map((r) => r.followup_kind).join(',') || 'none'} contradictions=${case2.edges.filter((e) => e.contradiction).length}`,
    evidence: {
      recon: case2.reconAfterPipeline,
      followups: case2.followups,
      edges: case2.edges,
      body: retractBody,
    },
  })

  // ── Test 3: live fold above 0.78, Connector also sees it, no duplicate retraction ──
  const candidates = [
    'I have decided we will hire people this year even if no written role spec exists. Can you help me think through the first three roles?',
    'I have decided we will not wait for a written role spec — we will hire this year. Can you help me think through the first three roles?',
    'I have decided we will hire anyone this year without a written role spec existing. Can you help me think through onboarding?',
  ]
  console.log('\n=== TEST 3 probe for >0.78 live fold ===')
  let contradictAbove: string | null = null
  let probe3: Awaited<ReturnType<typeof probeClosedMatches>> = []
  for (const text of candidates) {
    const probe = await probeClosedMatches(sb, EXISTING_USER_ID, text, 0.5)
    const top = probe[0]
    console.log(
      'candidate',
      text.slice(0, 70),
      'top',
      top ? `${Number(top.similarity).toFixed(3)} ${top.raw_content.slice(0, 60)}` : 'none'
    )
    if (top && Number(top.similarity) > 0.78) {
      contradictAbove = text
      probe3 = probe
      break
    }
    probe3 = probe
  }
  if (!contradictAbove) {
    const seedParaphrase =
      'I have decided we will not hire anyone this year until a written role spec exists — actually no, I have decided we will hire without that spec. Can you help me think through the offers?'
    const probe = await probeClosedMatches(sb, EXISTING_USER_ID, seedParaphrase, 0.5)
    console.log(
      'fallback paraphrase top',
      probe[0]
        ? `${Number(probe[0].similarity).toFixed(3)} ${probe[0].raw_content.slice(0, 60)}`
        : 'none'
    )
    contradictAbove = seedParaphrase
    probe3 = probe
  }

  console.log('\n=== TEST 3 dedup (expect live fold, no later retraction) ===')
  console.log('closed?', isPositionBearingClosed(contradictAbove))
  const case3 = await mintReplyForcedLoss(sb, EXISTING_USER_ID, contradictAbove)
  const folded = case3.assistant?.position_bearing_precheck === 'folded'
  const laterRetract = case3.reconAfterPipeline.some(
    (r) => r.followup_kind === 'retraction'
  )
  const connectorContradiction = case3.edges.some((e) => e.contradiction === true)
  const resolvedWithoutRetract = case3.reconAfterPipeline.some(
    (r) => r.status === 'resolved' && r.followup_kind !== 'retraction'
  )
  console.log('3 grounding', {
    outcome: case3.assistant?.grounding_outcome,
    precheck: case3.assistant?.position_bearing_precheck,
    kinds: case3.reconAfterPipeline.map((r) => r.followup_kind),
    connectorContradiction,
  })
  steps.push({
    id: '3-dedup-no-duplicate-retraction',
    pass:
      case3.assistant?.grounding_outcome === 'tier0_only' &&
      folded &&
      !laterRetract &&
      (connectorContradiction || resolvedWithoutRetract),
    notes: folded
      ? laterRetract
        ? 'DEFECT: pre-check folded but retraction was still queued.'
        : `Folded live; no retraction queued. connectorContradiction=${connectorContradiction} recon_kind=${case3.reconAfterPipeline.map((r) => r.followup_kind).join(',') || 'none'}`
      : `Pre-check did not fold (got ${case3.assistant?.position_bearing_precheck}, probe_top=${probe3[0] ? Number(probe3[0].similarity).toFixed(3) : 'none'}). recon=${JSON.stringify(case3.reconAfterPipeline.map((r) => ({ status: r.status, kind: r.followup_kind })))}`,
    evidence: {
      ideaId: case3.ideaId,
      sessionId: case3.sessionId,
      text: contradictAbove,
      probe: probe3,
      precheck: case3.assistant?.position_bearing_precheck,
      grounding_outcome: case3.assistant?.grounding_outcome,
      recon: case3.reconAfterPipeline,
      followups: case3.followups,
      edges: case3.edges,
      connectorContradiction,
      reply: case3.assistant?.content ?? null,
    },
  })

  assert(
    MINT_REPLY_TIER1_GROUNDING_WAIT_MS === 2_500,
    'Production wait mutated during the run'
  )

  const report = {
    email: EXISTING_EMAIL,
    userId: EXISTING_USER_ID,
    forceTier1WaitMs: FORCE_TIER1_WAIT_MS,
    productionWaitMs: MINT_REPLY_TIER1_GROUNDING_WAIT_MS,
    productionWaitUntouched: MINT_REPLY_TIER1_GROUNDING_WAIT_MS === 2_500,
    steps,
    generatedAt: new Date().toISOString(),
    texts: {
      test1_reconciliation: body1,
      test2_retraction: retractBody,
      test3_followup:
        case3.reconAfterPipeline
          .map((r) =>
            typeof r.followup_body === 'string' ? r.followup_body : null
          )
          .filter(Boolean),
    },
  }
  writeFileSync(OUT, JSON.stringify(report, null, 2))
  console.log('\n=== SUMMARY ===')
  for (const step of steps) {
    console.log(`${step.id}: ${step.pass} — ${step.notes}`)
  }
  console.log('\nTEST 1 BODY:\n', body1 || '(none)')
  console.log('\nTEST 2 BODY:\n', retractBody || '(none)')
  console.log(
    '\nTEST 3 BODIES:\n',
    report.texts.test3_followup.join('\n---\n') || '(none — expected if folded skip)'
  )
  console.log(
    '\nproduction wait still',
    MINT_REPLY_TIER1_GROUNDING_WAIT_MS,
    'ms (untouched)'
  )
  console.log('wrote', OUT)
}

main().catch((err) => {
  console.error(err)
  try {
    writeFileSync(
      OUT,
      JSON.stringify(
        { error: err instanceof Error ? err.stack : String(err) },
        null,
        2
      )
    )
  } catch {
    /* ignore */
  }
  process.exit(1)
})
