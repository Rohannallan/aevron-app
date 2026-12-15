/**
 * Phase 5f — reuse the 3c forced-race-loss setup, then confirm thought_evolution
 * fan-out into notifications. Dedicated tst-* user (the original live-verification
 * account is gone).
 *
 *   npx tsx scripts/phase5f-race-loss-fanout.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { writeFileSync } from 'node:fs'

config({ path: '.env.local' })

process.env.NEXT_PUBLIC_APP_URL =
  process.env.NEXT_PUBLIC_APP_URL || 'http://127.0.0.1:9'
process.env.CRON_SECRET = process.env.CRON_SECRET || 'phase5f-race-loss'

import { mintFormIdea } from '../lib/capture/mint-form-idea'
import { runFormCapturePipeline } from '../lib/agents/capture-pipeline'
import { createServiceClient } from '../lib/supabase/service'
import { handoffCaptureToExplorer } from '../lib/capture/explorer-handoff'
import { classifyCaptureContent } from '../lib/capture/persist-decision'
import { hydrateSessionPipelineFollowups } from '../lib/exploration/pipeline-reconciliation'
import { MINT_REPLY_TIER1_GROUNDING_WAIT_MS } from '../lib/capture/tier1-grounding'
import type { ExplorationSession } from '../app/agents/explorer-types'

const OUT = '.tmp-phase5f-race-loss-fanout.json'
const FORCE_TIER1_WAIT_MS = 0

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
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

async function loadSession(sb: ReturnType<typeof admin>, sessionId: string) {
  const { data, error } = await sb
    .from('exploration_sessions')
    .select('*')
    .eq('id', sessionId)
    .single()
  if (error || !data) throw new Error(error?.message ?? 'session missing')
  return data as ExplorationSession
}

async function mintReplyForcedLoss(
  sb: ReturnType<typeof admin>,
  userId: string,
  content: string
) {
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
  const session = await loadSession(sb, handoff.sessionId)
  const reopened = await hydrateSessionPipelineFollowups(sb, session)
  const { data: notifs } = await sb
    .from('notifications')
    .select('id, type, idea_id, session_id, payload, message, is_read')
    .eq('user_id', userId)
    .eq('type', 'thought_evolution')
    .eq('idea_id', minted.ideaId)

  return {
    classify: await classifyCaptureContent(content),
    ideaId: minted.ideaId,
    sessionId: handoff.sessionId,
    pipelineError,
    reconAfterPipeline: afterPipeline,
    followups: reopened.state.pending_pipeline_followups ?? [],
    thoughtEvolution: notifs ?? [],
  }
}

async function main() {
  if (MINT_REPLY_TIER1_GROUNDING_WAIT_MS !== 2_500) {
    throw new Error(`production wait mutated: ${MINT_REPLY_TIER1_GROUNDING_WAIT_MS}`)
  }
  const sb = admin()
  const stamp = Date.now()
  const email = `tst-phase5f-raceloss-${stamp}@aevron.test`
  const { data: created, error: createErr } = await sb.auth.admin.createUser({
    email,
    password: `Tst5f-${stamp}!aevron`,
    email_confirm: true,
  })
  if (createErr || !created.user) throw new Error(createErr?.message ?? 'createUser')
  const userId = created.user.id
  await sb.from('user_profiles').insert({
    user_id: userId,
    onboarding_completed: true,
    display_name: 'Tst5fRace',
  })

  try {
    const seedClosed =
      'I have decided we will not hire anyone this year until a written role spec exists. Can you help me think through the spec?'
    const seeded = await mintFormIdea({
      supabase: sb,
      userId,
      rawContent: seedClosed,
      schedulePipeline: 'none',
    })
    if (!seeded.ok) throw new Error(seeded.error)
    await runFormCapturePipeline({
      ideaId: seeded.ideaId,
      userId,
      rawContent: seedClosed,
      isMarkedAsProject: false,
      serviceClient: createServiceClient(),
    })

    const fresh =
      'I want to launch a weekend fermented-pickle CSA that drops jars next to the bread route. Can you help me think through the first 90 days?'
    console.log('\n=== TEST 1 reconciliation ===')
    const case1 = await mintReplyForcedLoss(sb, userId, fresh)
    const resolved1 = case1.reconAfterPipeline.find(r => r.status === 'resolved')
    console.log('1', {
      kinds: case1.reconAfterPipeline.map(r => r.followup_kind),
      followups: case1.followups.map(f => f.kind),
      thoughtEvolution: case1.thoughtEvolution,
      pipelineError: case1.pipelineError,
    })

    const contradictHire =
      'I have decided to extend an offer to a senior backend person this week, spec or no spec. Can you help me think through compensation?'
    console.log('\n=== TEST 2 retraction ===')
    const case2 = await mintReplyForcedLoss(sb, userId, contradictHire)
    const retractRow = case2.reconAfterPipeline.find(r => r.followup_kind === 'retraction')
    console.log('2', {
      kinds: case2.reconAfterPipeline.map(r => r.followup_kind),
      followups: case2.followups.map(f => f.kind),
      thoughtEvolution: case2.thoughtEvolution,
      pipelineError: case2.pipelineError,
    })

    const report = {
      email,
      userId,
      productionWaitMs: MINT_REPLY_TIER1_GROUNDING_WAIT_MS,
      case1: {
        ideaId: case1.ideaId,
        sessionId: case1.sessionId,
        recon: case1.reconAfterPipeline.map(r => ({
          status: r.status,
          kind: r.followup_kind,
        })),
        followupKinds: case1.followups.map(f => f.kind),
        notifications: case1.thoughtEvolution,
        pass:
          resolved1?.followup_kind === 'reconciliation' &&
          case1.followups.some(f => f.kind === 'reconciliation') &&
          case1.thoughtEvolution.some(
            n => (n.payload as { kind?: string } | null)?.kind === 'reconciliation'
          ),
      },
      case2: {
        ideaId: case2.ideaId,
        sessionId: case2.sessionId,
        recon: case2.reconAfterPipeline.map(r => ({
          status: r.status,
          kind: r.followup_kind,
        })),
        followupKinds: case2.followups.map(f => f.kind),
        notifications: case2.thoughtEvolution,
        pass:
          Boolean(retractRow) &&
          case2.followups.some(f => f.kind === 'retraction') &&
          case2.thoughtEvolution.some(
            n => (n.payload as { kind?: string } | null)?.kind === 'retraction'
          ),
      },
      generatedAt: new Date().toISOString(),
    }
    writeFileSync(OUT, JSON.stringify(report, null, 2))
    console.log('\n=== FAN-OUT ===')
    console.log('reconciliation', report.case1.pass, JSON.stringify(report.case1))
    console.log('retraction', report.case2.pass, JSON.stringify(report.case2))
    console.log('wrote', OUT)
  } finally {
    await sb.auth.admin.deleteUser(userId)
    console.log('deleted', email)
  }
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
