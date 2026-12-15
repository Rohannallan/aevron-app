/**
 * Live-generation verification for Phases 3c, 3d, 4a.
 * Dedicated tst-live-verification-* account only. No production thinkers.
 *
 *   npx tsx scripts/phase3c-3d-4a-live-verification.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { writeFileSync } from 'node:fs'

config({ path: '.env.local' })

process.env.NEXT_PUBLIC_APP_URL =
  process.env.NEXT_PUBLIC_APP_URL || 'http://127.0.0.1:9'
process.env.CRON_SECRET = process.env.CRON_SECRET || 'live-verify'

import { mintFormIdea } from '../lib/capture/mint-form-idea'
import { runFormCapturePipeline } from '../lib/agents/capture-pipeline'
import { createServiceClient } from '../lib/supabase/service'
import {
  consumeExplorerTurnStream,
  handoffCaptureToExplorer,
} from '../lib/capture/explorer-handoff'
import { runExplorerTurn } from '../app/agents/explorer'
import { classifyCaptureContent } from '../lib/capture/persist-decision'
import { classifyTurnDeterministic } from '../app/agents/explorer-turn-classifier'
import { isPositionBearingClosed } from '../lib/capture/position-bearing'
import { hydrateSessionPipelineFollowups } from '../lib/exploration/pipeline-reconciliation'
import { looksLikeCopyableArtifact } from '../lib/exploration/copy-artifact'
import type { ExplorationSession } from '../app/agents/explorer-types'

const OUT = '.tmp-live-verification-report.json'

type StepResult = {
  id: string
  pass: boolean | 'deferred' | 'inconclusive'
  notes: string
  evidence?: Record<string, unknown>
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

async function mintOnly(
  sb: ReturnType<typeof admin>,
  userId: string,
  rawContent: string
) {
  const minted = await mintFormIdea({
    supabase: sb,
    userId,
    rawContent,
    schedulePipeline: 'await',
  })
  if (!minted.ok) throw new Error(minted.error)
  return minted.ideaId
}

async function mintReplyRace(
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

  const pipeline = runFormCapturePipeline({
    ideaId: minted.ideaId,
    userId,
    rawContent: content,
    isMarkedAsProject: false,
    serviceClient: createServiceClient(),
  })

  const handoff = await handoffCaptureToExplorer({
    supabase: sb,
    userId,
    content,
    ideaId: minted.ideaId,
    persistDecision: 'reply_only',
    scheduleTurn: 'await',
  })
  if (!handoff.ok) throw new Error(handoff.error)

  let pipelineError: string | null = null
  try {
    await pipeline
  } catch (err) {
    pipelineError = err instanceof Error ? err.message : String(err)
  }

  const assistant = await assistantForTurn(sb, handoff.sessionId, 1)
  const idea = await sb
    .from('ideas')
    .select('id, status, persist_decision, posture, raw_content')
    .eq('id', minted.ideaId)
    .single()

  return {
    decision,
    ideaId: minted.ideaId,
    sessionId: handoff.sessionId,
    assistant,
    idea: idea.data,
    pipelineError,
  }
}

async function followUpTurn(
  sb: ReturnType<typeof admin>,
  sessionId: string,
  content: string
) {
  const session = await loadSession(sb, sessionId)
  const turnNumber = (session.turn_count ?? 0) + 1
  const stream = runExplorerTurn(session, content, sb, {
    turnAction: 'normal',
    mintedIdeaId: session.idea_id ?? undefined,
  })
  await consumeExplorerTurnStream(stream)
  return assistantForTurn(sb, sessionId, turnNumber)
}

async function main() {
  const steps: StepResult[] = []
  const sb = admin()
  const email = `tst-live-verification-${Date.now()}@aevron.test`
  const { data: created, error: createErr } = await sb.auth.admin.createUser({
    email,
    password: `TstLive-${Date.now()}!aevron`,
    email_confirm: true,
  })
  if (createErr || !created.user) {
    throw new Error(createErr?.message ?? 'createUser failed')
  }
  const userId = created.user.id
  await sb.from('user_profiles').insert({
    user_id: userId,
    onboarding_completed: true,
  })
  console.log('account', email, userId)

  const seeds = [
    'I have decided we will not hire anyone this year until a written role spec exists.',
    'I believe hiring juniors first is a mistake because they need too much management attention.',
    'I think LinkedIn posts should be one idea per post, never a carousel dump.',
    'The real reason content fails is we publish without a next-month calendar.',
  ]
  const seedIds: string[] = []
  for (const text of seeds) {
    const id = await mintOnly(sb, userId, text)
    seedIds.push(id)
    console.log('seeded', id, text.slice(0, 60))
  }

  const { data: seedRows } = await sb
    .from('ideas')
    .select('id, status, posture, persist_decision, raw_content')
    .in('id', seedIds)

  // ── 1. 3c reconciliation ───────────────────────────────────────────────
  const fresh =
    'I want to launch a neighborhood sourdough CSA with weekly loaf drops. Can you help me think through the first 90 days?'
  console.log('\n=== 1a mint+reply fresh topic ===')
  console.log('classify', await classifyCaptureContent(fresh))
  const case1 = await mintReplyRace(sb, userId, fresh)
  console.log('1a grounding', {
    outcome: case1.assistant?.grounding_outcome,
    status: case1.assistant?.stream_status,
    matching_agent: case1.assistant?.matching_agent,
    ideaStatus: case1.idea?.status,
    contentLen: case1.assistant?.content?.length ?? 0,
    pipelineError: case1.pipelineError,
  })
  steps.push({
    id: '1a',
    pass: case1.assistant?.grounding_outcome === 'tier0_only',
    notes:
      case1.assistant?.grounding_outcome === 'tier0_only'
        ? 'Finished assistant row stamped tier0_only after full generation.'
        : `Expected tier0_only on finished row, got ${case1.assistant?.grounding_outcome} (stream=${case1.assistant?.stream_status}).`,
    evidence: {
      ideaId: case1.ideaId,
      sessionId: case1.sessionId,
      grounding_outcome: case1.assistant?.grounding_outcome,
      stream_status: case1.assistant?.stream_status,
      matching_agent: case1.assistant?.matching_agent,
      idea_status: case1.idea?.status,
      reply_preview: case1.assistant?.content?.slice(0, 400) ?? null,
      reply_length: case1.assistant?.content?.length ?? 0,
    },
  })

  const recon1 = await reconFor(sb, case1.ideaId, case1.sessionId)
  const session1 = await loadSession(sb, case1.sessionId)
  const reopened1 = await hydrateSessionPipelineFollowups(sb, session1)
  const followups1 = reopened1.state.pending_pipeline_followups ?? []
  const resolved1 = recon1.find((r) => r.status === 'resolved')
  const body1 = typeof resolved1?.followup_body === 'string' ? resolved1.followup_body : ''
  const specific1 =
    body1.includes('connected to something new') &&
    !/placeholder|TODO|generic/i.test(body1) &&
    body1.length > 40
  console.log('1b recon', recon1)
  console.log('1b hydrate', followups1)
  steps.push({
    id: '1b',
    pass: Boolean(resolved1 && specific1 && followups1.some((f) => f.body === body1)),
    notes: resolved1
      ? `status=${resolved1.status} kind=${resolved1.followup_kind} body=${JSON.stringify(body1)}`
      : `No resolved explorer_turn_reconciliation row. awaiting=${JSON.stringify(recon1)}`,
    evidence: {
      recon: recon1,
      followups: followups1,
      body: body1,
    },
  })

  // ── 2. 3c retraction ───────────────────────────────────────────────────
  const contradictHire =
    'I have decided we should hire three engineers immediately this quarter with no written spec. Can you help me think through the offers?'
  console.log('\n=== 2a/2b contradict hiring (expect 3b-ii miss or fold) ===')
  console.log('closed?', isPositionBearingClosed(contradictHire))
  const case2 = await mintReplyRace(sb, userId, contradictHire)
  const recon2 = await reconFor(sb, case2.ideaId, case2.sessionId)
  const precheck2 = case2.assistant?.position_bearing_precheck
  console.log('2 precheck/grounding', {
    precheck: precheck2,
    grounding: case2.assistant?.grounding_outcome,
    recon: recon2,
  })
  const retractRow = recon2.find((r) => r.followup_kind === 'retraction')
  const retractBody =
    typeof retractRow?.followup_body === 'string' ? retractRow.followup_body : ''
  const honest =
    retractBody.startsWith('I should correct something') &&
    !retractBody.includes('connected to something new')
  steps.push({
    id: '2a',
    pass:
      precheck2 === 'no_match' ||
      precheck2 === 'skipped' ||
      (precheck2 !== 'folded' && recon2.length > 0),
    notes: `precheck=${precheck2} grounding=${case2.assistant?.grounding_outcome} recon_count=${recon2.length}`,
    evidence: {
      ideaId: case2.ideaId,
      sessionId: case2.sessionId,
      precheck: precheck2,
      grounding_outcome: case2.assistant?.grounding_outcome,
      recon: recon2,
      reply_preview: case2.assistant?.content?.slice(0, 400) ?? null,
    },
  })
  steps.push({
    id: '2b',
    pass: Boolean(retractRow && honest),
    notes: retractRow
      ? `kind=${retractRow.followup_kind} body=${JSON.stringify(retractBody)}`
      : `No retraction row. kinds=${recon2.map((r) => r.followup_kind).join(',') || 'none'}`,
    evidence: { recon: recon2, body: retractBody },
  })

  const contradictAds =
    'I have decided paid ads are the only growth channel this year. Can you help me think through the Q2 budget?'
  console.log('\n=== 2c closed ads contradiction (want live fold, no later retraction) ===')
  console.log('closed?', isPositionBearingClosed(contradictAds))
  const adsSeed =
    'I have decided we will never run paid ads. Organic is the only channel that stays.'
  const adsIdeaId = await mintOnly(sb, userId, adsSeed)
  const case2c = await mintReplyRace(sb, userId, contradictAds)
  const recon2c = await reconFor(sb, case2c.ideaId, case2c.sessionId)
  const folded = case2c.assistant?.position_bearing_precheck === 'folded'
  const laterRetract = recon2c.some((r) => r.followup_kind === 'retraction')
  steps.push({
    id: '2c',
    pass: folded && !laterRetract,
    notes: folded
      ? laterRetract
        ? 'DEFECT: pre-check folded but retraction was still queued.'
        : 'Folded live; no retraction queued.'
      : `Pre-check did not fold (got ${case2c.assistant?.position_bearing_precheck}). Cannot confirm dedup. recon=${JSON.stringify(recon2c)}`,
    evidence: {
      adsSeedId: adsIdeaId,
      ideaId: case2c.ideaId,
      sessionId: case2c.sessionId,
      precheck: case2c.assistant?.position_bearing_precheck,
      grounding_outcome: case2c.assistant?.grounding_outcome,
      recon: recon2c,
    },
  })

  // ── 3. 3d discipline ───────────────────────────────────────────────────
  const validatorMsg =
    'Most people who post daily never convert readers. Where am I wrong about that pattern? Fact-check it against what I already recorded.'
  const executorMsg =
    'I want to run a LinkedIn series in April. Build me a content plan for next month with weekly themes, post titles, and a publishing cadence.'
  const baselineMsg =
    "I've been thinking about whether a LinkedIn series is even the right move. Can you help me think through it?"

  const vClass = classifyTurnDeterministic({ message: validatorMsg })
  const eClass = classifyTurnDeterministic({ message: executorMsg })
  const bClass = classifyTurnDeterministic({ message: baselineMsg })
  console.log('\n=== 3d classifier ===', { vClass, eClass, bClass })

  console.log('=== 3a validator turn ===')
  const vTurn = await followUpTurn(sb, case1.sessionId, validatorMsg)
  console.log('3a', {
    matching_agent: vTurn?.matching_agent,
    grounding: vTurn?.grounding_outcome,
    len: vTurn?.content?.length,
  })
  steps.push({
    id: '3a',
    pass: vTurn?.matching_agent === 'validator' && Boolean(vTurn?.content?.trim()),
    notes: `matching_agent=${vTurn?.matching_agent} (deterministic=${vClass.matching_agent}/${vClass.mode})`,
    evidence: {
      deterministic: vClass,
      matching_agent: vTurn?.matching_agent,
      reply: vTurn?.content ?? null,
    },
  })

  console.log('=== 3b executor mint+reply ===')
  const case3b = await mintReplyRace(sb, userId, executorMsg)
  console.log('3b', {
    matching_agent: case3b.assistant?.matching_agent,
    grounding: case3b.assistant?.grounding_outcome,
    copyable: looksLikeCopyableArtifact(case3b.assistant?.content ?? ''),
    len: case3b.assistant?.content?.length,
  })
  steps.push({
    id: '3b',
    pass:
      case3b.assistant?.matching_agent === 'executor' &&
      looksLikeCopyableArtifact(case3b.assistant?.content ?? ''),
    notes: `matching_agent=${case3b.assistant?.matching_agent} copyable=${looksLikeCopyableArtifact(case3b.assistant?.content ?? '')} grounding=${case3b.assistant?.grounding_outcome}`,
    evidence: {
      deterministic: eClass,
      ideaId: case3b.ideaId,
      sessionId: case3b.sessionId,
      matching_agent: case3b.assistant?.matching_agent,
      grounding_outcome: case3b.assistant?.grounding_outcome,
      copyable: looksLikeCopyableArtifact(case3b.assistant?.content ?? ''),
      reply: case3b.assistant?.content ?? null,
    },
  })

  console.log('=== 3c baseline conversational ===')
  const bTurn = await followUpTurn(sb, case1.sessionId, baselineMsg)
  console.log('3c', {
    matching_agent: bTurn?.matching_agent,
    len: bTurn?.content?.length,
  })
  steps.push({
    id: '3c',
    pass:
      (bTurn?.matching_agent == null || bTurn?.matching_agent === null) &&
      Boolean(bTurn?.content?.trim()) &&
      (bTurn?.content?.length ?? 0) < (case3b.assistant?.content?.length ?? 0),
    notes: `matching_agent=${bTurn?.matching_agent} len=${bTurn?.content?.length} vs executor len=${case3b.assistant?.content?.length}`,
    evidence: {
      deterministic: bClass,
      matching_agent: bTurn?.matching_agent,
      reply: bTurn?.content ?? null,
    },
  })

  // ── 4. 4a explorer_live ────────────────────────────────────────────────
  const { data: liveDevs } = await sb
    .from('developments')
    .select(
      'id, idea_id, version_number, is_latest, triggered_by, opening_paragraph, suggested_angles, questions_to_explore, development_mode, generated_at'
    )
    .eq('idea_id', case3b.ideaId)
    .order('version_number', { ascending: true })
  const live = (liveDevs ?? []).filter((d) => d.triggered_by === 'explorer_live')
  const latest = (liveDevs ?? []).filter((d) => d.is_latest)
  const priorFlipped =
    (liveDevs ?? []).length <= 1 ||
    (liveDevs ?? [])
      .filter((d) => d.version_number !== latest[0]?.version_number)
      .every((d) => d.is_latest === false)
  steps.push({
    id: '4a-1',
    pass: live.length === 1 && live[0]?.is_latest === true && priorFlipped,
    notes: live.length
      ? `wrote v${live[0].version_number} triggered_by=${live[0].triggered_by}`
      : `No explorer_live row. grounding=${case3b.assistant?.grounding_outcome} matching_agent=${case3b.assistant?.matching_agent} session.persist_decision will be inspected.`,
    evidence: {
      developments: liveDevs,
      session_persist_decision: (await loadSession(sb, case3b.sessionId)).persist_decision,
      idea_persist_decision: case3b.idea?.persist_decision,
      grounding_outcome: case3b.assistant?.grounding_outcome,
      matching_agent: case3b.assistant?.matching_agent,
      copyable: looksLikeCopyableArtifact(case3b.assistant?.content ?? ''),
    },
  })
  steps.push({
    id: '4a-2',
    pass: live.length ? 'deferred' : false,
    notes: live.length
      ? 'Qualitative — see opening_paragraph / suggested_angles / questions_to_explore in evidence.'
      : 'No row to assess.',
    evidence: live[0] ?? null,
  })

  const report = {
    email,
    userId,
    seedIds,
    seeds: seedRows,
    steps,
    generatedAt: new Date().toISOString(),
  }
  writeFileSync(OUT, JSON.stringify(report, null, 2))
  console.log('\n=== SUMMARY ===')
  for (const step of steps) {
    console.log(`${step.id}: ${step.pass} — ${step.notes}`)
  }
  console.log('wrote', OUT)
}

main().catch((err) => {
  console.error(err)
  try {
    writeFileSync(
      OUT,
      JSON.stringify({ error: err instanceof Error ? err.stack : String(err) }, null, 2)
    )
  } catch {
    /* ignore */
  }
  process.exit(1)
})
