/**
 * Phase 3c verification: grounding_outcome stamp, race-lost reconciliation,
 * late-contradiction retraction. Dedicated tst-* user only.
 *
 *   npx tsx scripts/phase3c-grounding-reconciliation.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'

config({ path: '.env.local' })

process.env.THREADS_CLASSIFY_ENABLED = 'false'
process.env.NEXT_PUBLIC_APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'http://127.0.0.1:9'
process.env.CRON_SECRET = process.env.CRON_SECRET || 'phase3c-verify'

import { runUnifiedCapture } from '../lib/capture/unified-entry'
import { runFormCapturePipeline } from '../lib/agents/capture-pipeline'
import { createServiceClient } from '../lib/supabase/service'
import {
  groundingOutcomeFromTier1,
  hydrateSessionPipelineFollowups,
  positionBearingPrecheckFromMatches,
  reconcileExplorerTurnsForIdea,
} from '../lib/exploration/pipeline-reconciliation'
import { isPositionBearingClosed } from '../lib/capture/position-bearing'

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

async function assistantRow(sb: ReturnType<typeof admin>, sessionId: string) {
  const { data, error } = await sb
    .from('session_messages')
    .select('id, role, turn_number, grounding_outcome, position_bearing_precheck, content')
    .eq('session_id', sessionId)
    .eq('role', 'assistant')
    .eq('turn_number', 1)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data
}

async function awaitingRow(
  sb: ReturnType<typeof admin>,
  ideaId: string,
  sessionId: string
) {
  const { data, error } = await sb
    .from('explorer_turn_reconciliation')
    .select('*')
    .eq('idea_id', ideaId)
    .eq('session_id', sessionId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data
}

async function main() {
  assert(
    groundingOutcomeFromTier1(null, 'caught') === 'not_applicable',
    'null mint → not_applicable'
  )
  assert(
    groundingOutcomeFromTier1('idea', 'caught') === 'tier1_caught',
    'caught → tier1_caught'
  )
  assert(
    groundingOutcomeFromTier1('idea', 'timeout') === 'tier0_only',
    'timeout → tier0_only'
  )
  assert(
    groundingOutcomeFromTier1('idea', 'empty') === 'tier0_only',
    'empty → tier0_only'
  )
  assert(positionBearingPrecheckFromMatches(false, 0) === 'skipped', 'heuristic off → skipped')
  assert(positionBearingPrecheckFromMatches(true, 0) === 'no_match', 'heuristic on 0 → no_match')
  assert(positionBearingPrecheckFromMatches(true, 2) === 'folded', 'matches → folded')
  console.log('PASS mapping')

  const openText =
    'I wonder if hiring is the right move this quarter. Can you help me think through it?'
  assert(!isPositionBearingClosed(openText), 'open phrasing must skip 3b-ii')

  const sb = admin()
  const { error: colErr } = await sb
    .from('session_messages')
    .select('grounding_outcome, position_bearing_precheck')
    .limit(1)
  if (colErr) {
    throw new Error(
      `BLOCKED: apply supabase/migrations/092_explorer_turn_reconciliation.sql (${colErr.message})`
    )
  }

  const email = `tst-phase3c-${Date.now()}@aevron.test`
  const { data: created, error: createErr } = await sb.auth.admin.createUser({
    email,
    password: `Tst3c-${Date.now()}!aevron`,
    email_confirm: true,
  })
  if (createErr || !created.user) throw new Error(createErr?.message ?? 'createUser failed')
  const userId = created.user.id
  await sb.from('user_profiles').insert({
    user_id: userId,
    onboarding_completed: true,
  })
  console.log('user', email, userId)

  const mintReply =
    'I want to create a campaign for January. Can you help me think through it?'

  // ── 3c-i caught ──────────────────────────────────────────────────────────
  const peer = await sb
    .from('ideas')
    .insert({
      user_id: userId,
      raw_content:
        'January campaign for returning customers using email plus a landing page.',
      status: 'tagged',
    })
    .select('id')
    .single()
  if (peer.error || !peer.data) throw new Error(peer.error?.message ?? 'peer insert failed')

  const caught = await runUnifiedCapture({
    supabase: sb,
    userId,
    rawContent: mintReply,
    schedulePipeline: 'none',
    scheduleTurn: 'none',
  })
  assert(caught.ok && caught.ideaId, `caught mint failed: ${JSON.stringify(caught)}`)

  const edge = await sb.from('knowledge_graph_edges').insert({
    source_idea_id: caught.ideaId,
    target_idea_id: peer.data.id,
    user_id: userId,
    relationship_type: 'similar',
    strength_score: 0.91,
    origin: 'tagger',
  })
  if (edge.error) throw new Error(edge.error.message)

  const { handoffCaptureToExplorer } = await import('../lib/capture/explorer-handoff')
  const caughtHandoff = await handoffCaptureToExplorer({
    supabase: sb,
    userId,
    content: mintReply,
    ideaId: caught.ideaId,
    persistDecision: 'reply_only',
    scheduleTurn: 'await',
  })
  assert(caughtHandoff.ok, `caught handoff failed: ${JSON.stringify(caughtHandoff)}`)
  const caughtAssistant = await assistantRow(sb, caughtHandoff.sessionId)
  console.log('caught assistant', caughtAssistant)
  assert(
    caughtAssistant?.grounding_outcome === 'tier1_caught',
    `expected tier1_caught, got ${caughtAssistant?.grounding_outcome}`
  )
  const caughtAwaiting = await awaitingRow(sb, caught.ideaId!, caughtHandoff.sessionId)
  assert(!caughtAwaiting, 'caught turn must not insert awaiting reconciliation')
  console.log('PASS 3c-i caught')

  // ── 3c-i timeout + 3c-ii ─────────────────────────────────────────────────
  const lost = await runUnifiedCapture({
    supabase: sb,
    userId,
    rawContent: mintReply.replace('January', 'March'),
    schedulePipeline: 'none',
    scheduleTurn: 'none',
  })
  assert(lost.ok && lost.ideaId, `timeout mint failed: ${JSON.stringify(lost)}`)

  const lostHandoff = await handoffCaptureToExplorer({
    supabase: sb,
    userId,
    content: mintReply.replace('January', 'March'),
    ideaId: lost.ideaId,
    persistDecision: 'reply_only',
    scheduleTurn: 'await',
    tier1WaitMs: 1,
  })
  assert(lostHandoff.ok, `timeout handoff failed: ${JSON.stringify(lostHandoff)}`)
  const lostAssistant = await assistantRow(sb, lostHandoff.sessionId)
  console.log('timeout assistant', lostAssistant)
  assert(
    lostAssistant?.grounding_outcome === 'tier0_only',
    `expected tier0_only, got ${lostAssistant?.grounding_outcome}`
  )
  const lostAwaiting = await awaitingRow(sb, lost.ideaId!, lostHandoff.sessionId)
  assert(lostAwaiting?.status === 'awaiting', 'timeout must queue awaiting reconciliation')
  console.log('PASS 3c-i timeout')

  await runFormCapturePipeline({
    ideaId: lost.ideaId!,
    userId,
    rawContent: mintReply.replace('January', 'March'),
    isMarkedAsProject: false,
    serviceClient: createServiceClient(),
  })

  const afterPipeline = await awaitingRow(sb, lost.ideaId!, lostHandoff.sessionId)
  console.log('after pipeline', {
    status: afterPipeline?.status,
    kind: afterPipeline?.followup_kind,
    body: afterPipeline?.followup_body,
  })

  if (afterPipeline?.status !== 'resolved') {
    // Tagger may not have linked the March idea to the January peer. Seed a
    // connection and invoke the same Connector completion hook.
    await sb.from('knowledge_graph_edges').insert({
      source_idea_id: lost.ideaId,
      target_idea_id: peer.data.id,
      user_id: userId,
      relationship_type: 'similar',
      strength_score: 0.84,
      origin: 'tagger',
      insight: 'Both are campaign timing bets on the same customer motion.',
      insight_score: 0.72,
    })
    await reconcileExplorerTurnsForIdea({
      supabase: sb,
      userId,
      ideaId: lost.ideaId!,
    })
  }

  const recon = await awaitingRow(sb, lost.ideaId!, lostHandoff.sessionId)
  assert(recon?.status === 'resolved', 'reconciliation did not resolve')
  assert(recon?.followup_kind === 'reconciliation', `kind ${recon?.followup_kind}`)
  assert(
    typeof recon?.followup_body === 'string' &&
      recon.followup_body.includes('connected to something new'),
    `unexpected reconciliation body: ${recon?.followup_body}`
  )

  const { data: lostSession } = await sb
    .from('exploration_sessions')
    .select('*')
    .eq('id', lostHandoff.sessionId)
    .single()
  const reopened = await hydrateSessionPipelineFollowups(sb, lostSession as never)
  assert(
    reopened.state.pending_pipeline_followups?.some((f) => f.kind === 'reconciliation'),
    'reopen hydrate missing reconciliation followup'
  )
  console.log('PASS 3c-ii reconciliation', recon.followup_body)

  // ── 3c-iii retraction: 3b-ii miss ────────────────────────────────────────
  const retractMint = await runUnifiedCapture({
    supabase: sb,
    userId,
    rawContent: openText,
    schedulePipeline: 'none',
    scheduleTurn: 'none',
  })
  assert(retractMint.ok && retractMint.ideaId, `retract mint failed: ${JSON.stringify(retractMint)}`)

  const retractHandoff = await handoffCaptureToExplorer({
    supabase: sb,
    userId,
    content: openText,
    ideaId: retractMint.ideaId,
    persistDecision: 'reply_only',
    scheduleTurn: 'await',
    tier1WaitMs: 1,
  })
  assert(retractHandoff.ok, `retract handoff failed: ${JSON.stringify(retractHandoff)}`)
  const retractAssistant = await assistantRow(sb, retractHandoff.sessionId)
  console.log('retract assistant', retractAssistant)
  assert(retractAssistant?.grounding_outcome === 'tier0_only', 'retract turn must be race-lost')
  assert(
    retractAssistant?.position_bearing_precheck === 'skipped',
    `expected skipped precheck, got ${retractAssistant?.position_bearing_precheck}`
  )

  const closedPeer = await sb
    .from('ideas')
    .insert({
      user_id: userId,
      raw_content: 'I have decided remote hiring never works for this team.',
      status: 'connected',
      posture: 'closed',
    })
    .select('id')
    .single()
  if (closedPeer.error || !closedPeer.data) {
    throw new Error(closedPeer.error?.message ?? 'closed peer insert failed')
  }

  await sb.from('knowledge_graph_edges').insert({
    source_idea_id: retractMint.ideaId,
    target_idea_id: closedPeer.data.id,
    user_id: userId,
    relationship_type: 'similar',
    strength_score: 0.8,
    origin: 'connector',
    contradiction: true,
    contradiction_reason: 'You already closed the door on remote hiring.',
  })

  await reconcileExplorerTurnsForIdea({
    supabase: sb,
    userId,
    ideaId: retractMint.ideaId!,
    contradiction: true,
    contradictionReason: 'You already closed the door on remote hiring.',
  })

  const retract = await awaitingRow(sb, retractMint.ideaId!, retractHandoff.sessionId)
  assert(retract?.followup_kind === 'retraction', `expected retraction, got ${retract?.followup_kind}`)
  assert(
    typeof retract?.followup_body === 'string' &&
      retract.followup_body.includes('I should correct something'),
    `unexpected retraction body: ${retract?.followup_body}`
  )
  assert(
    retract.followup_kind !== 'reconciliation',
    'retraction must be distinct from reconciliation'
  )
  console.log('PASS 3c-iii retraction', retract.followup_body)

  // Folded pre-check is not a miss — no retraction.
  const foldedIdea = await sb
    .from('ideas')
    .insert({
      user_id: userId,
      raw_content: 'Folded precheck sentinel. Can you help me think through it?',
      status: 'raw',
    })
    .select('id')
    .single()
  const foldedSession = lostHandoff.sessionId
  const { error: foldedInsertErr } = await sb.from('explorer_turn_reconciliation').insert({
    user_id: userId,
    idea_id: foldedIdea.data!.id,
    session_id: foldedSession,
    turn_number: 9,
    grounding_outcome: 'tier0_only',
    position_bearing_precheck: 'folded',
    status: 'awaiting',
  })
  if (foldedInsertErr) throw new Error(foldedInsertErr.message)
  await sb.from('knowledge_graph_edges').insert({
    source_idea_id: foldedIdea.data!.id,
    target_idea_id: closedPeer.data.id,
    user_id: userId,
    relationship_type: 'similar',
    strength_score: 0.8,
    origin: 'connector',
    contradiction: true,
    contradiction_reason: 'Should not retract — live reply already had this.',
  })
  await reconcileExplorerTurnsForIdea({
    supabase: sb,
    userId,
    ideaId: foldedIdea.data!.id,
    contradiction: true,
    contradictionReason: 'Should not retract — live reply already had this.',
  })
  const foldedRow = await sb
    .from('explorer_turn_reconciliation')
    .select('status, followup_kind, followup_body')
    .eq('idea_id', foldedIdea.data!.id)
    .maybeSingle()
  assert(
    foldedRow.data?.followup_kind !== 'retraction',
    `folded precheck should not retract, got ${foldedRow.data?.followup_kind}`
  )
  console.log('PASS 3c-iii folded skip', foldedRow.data)

  console.log('\nALL PASS', { user: email, caught: caughtHandoff.sessionId, lost: lostHandoff.sessionId, retract: retractHandoff.sessionId })
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
