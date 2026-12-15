/**
 * Phase 3 PM corrections verification — real DB + risk inputs + completion_note.
 *
 *   npx tsx scripts/phase3-pm-corrections-e2e.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  computeThreadRisk,
  THREAD_RISK_PRIORITY_DECAY_DAYS_PLACEHOLDER,
  THREAD_RISK_TARGET_DATE_STALE_DAYS_PLACEHOLDER,
  THREAD_RISK_TARGET_DATE_WINDOW_DAYS_PLACEHOLDER,
} from '../lib/threads/risk'
import {
  declareThread,
  markThreadArchived,
  markThreadDelivered,
} from '../lib/threads/pm'

config({ path: '.env.local' })

const USER_ID = (process.env.E2E_USER_ID ?? '')
const OUT_DIR = '.tmp-phase3-pm-corrections-evidence'

function service() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
}

function daysFromNowYmd(days: number): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000)
  return d.toISOString().slice(0, 10)
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true })
  const sb = service()
  const evidence: Record<string, unknown> = {
    placeholders: {
      priorityDecayDays: THREAD_RISK_PRIORITY_DECAY_DAYS_PLACEHOLDER,
      targetWindowDays: THREAD_RISK_TARGET_DATE_WINDOW_DAYS_PLACEHOLDER,
      targetStaleDays: THREAD_RISK_TARGET_DATE_STALE_DAYS_PLACEHOLDER,
    },
    priorityDecay: {},
    targetDateUrgency: {},
    completionNote: {},
    targetDateSetterPath:
      'Declare flow: optional date on declare; one-shot Set target via declare+targetDate when already declared and missing date. Column kept. Standalone ongoing Target date date-input on detail REMOVED. API set_target_date still exists for programmatic use.',
    storageChoice:
      'threads.completion_note text — one terminal sentence per arc; satellite table would over-model a single note',
  }

  // ── A: priority decay ──────────────────────────────────────────────
  const staleDays = THREAD_RISK_PRIORITY_DECAY_DAYS_PLACEHOLDER + 1
  const { data: decayThread, error: decayErr } = await sb
    .from('threads')
    .insert({
      user_id: USER_ID,
      title: `Phase3 priority-decay probe ${Date.now()}`,
      status: 'active',
      priority: 'high',
      declared: false,
      open_tensions: [],
      last_activity_at: daysAgoIso(staleDays),
    })
    .select('id, priority, last_activity_at, status')
    .single()
  if (decayErr || !decayThread) {
    throw new Error(`decay insert: ${decayErr?.message}`)
  }

  const beforeDecay = await computeThreadRisk(sb, decayThread.id)
  // Control: same thread but recent activity should clear priority_decay
  await sb
    .from('threads')
    .update({ last_activity_at: new Date().toISOString() })
    .eq('id', decayThread.id)
  const afterFresh = await computeThreadRisk(sb, decayThread.id)
  // Restore stale for after confirmation
  await sb
    .from('threads')
    .update({ last_activity_at: daysAgoIso(staleDays) })
    .eq('id', decayThread.id)
  const afterStale = await computeThreadRisk(sb, decayThread.id)

  evidence.priorityDecay = {
    threadId: decayThread.id,
    staleDaysInjected: staleDays,
    before: {
      atRisk: beforeDecay?.atRisk,
      triggeredInputs: beforeDecay?.triggeredInputs,
      daysSinceActivity: beforeDecay?.daysSinceActivity,
      priority: beforeDecay?.priority,
      reasons: beforeDecay?.reasons,
    },
    controlFreshActivity: {
      atRisk: afterFresh?.atRisk,
      triggeredInputs: afterFresh?.triggeredInputs,
      daysSinceActivity: afterFresh?.daysSinceActivity,
    },
    afterRestoredStale: {
      atRisk: afterStale?.atRisk,
      triggeredInputs: afterStale?.triggeredInputs,
      daysSinceActivity: afterStale?.daysSinceActivity,
      reasons: afterStale?.reasons,
    },
    pass:
      beforeDecay?.triggeredInputs.includes('priority_decay') === true &&
      beforeDecay.atRisk === true &&
      afterFresh?.triggeredInputs.includes('priority_decay') !== true &&
      afterStale?.triggeredInputs.includes('priority_decay') === true,
  }

  // ── B: target_date urgency (distinct input) ────────────────────────
  const { data: targetThread, error: targetErr } = await sb
    .from('threads')
    .insert({
      user_id: USER_ID,
      title: `Phase3 target-date risk probe ${Date.now()}`,
      status: 'active',
      priority: 'normal', // not high — isolate from priority_decay
      declared: true,
      declared_at: new Date().toISOString(),
      target_date: daysFromNowYmd(3),
      open_tensions: [],
      last_activity_at: daysAgoIso(
        THREAD_RISK_TARGET_DATE_STALE_DAYS_PLACEHOLDER + 1
      ),
    })
    .select('id, priority, target_date, last_activity_at')
    .single()
  if (targetErr || !targetThread) {
    throw new Error(`target insert: ${targetErr?.message}`)
  }

  const targetRisk = await computeThreadRisk(sb, targetThread.id)

  // AND-gate negative: same close target_date, but recent activity → must NOT fire
  await sb
    .from('threads')
    .update({ last_activity_at: new Date().toISOString() })
    .eq('id', targetThread.id)
  const targetRiskRecent = await computeThreadRisk(sb, targetThread.id)

  evidence.targetDateUrgency = {
    threadId: targetThread.id,
    target_date: targetThread.target_date,
    risk: {
      atRisk: targetRisk?.atRisk,
      triggeredInputs: targetRisk?.triggeredInputs,
      daysUntilTarget: targetRisk?.daysUntilTarget,
      daysSinceActivity: targetRisk?.daysSinceActivity,
      priority: targetRisk?.priority,
      reasons: targetRisk?.reasons,
    },
    controlCloseTargetRecentActivity: {
      atRisk: targetRiskRecent?.atRisk,
      triggeredInputs: targetRiskRecent?.triggeredInputs,
      daysUntilTarget: targetRiskRecent?.daysUntilTarget,
      daysSinceActivity: targetRiskRecent?.daysSinceActivity,
      reasons: targetRiskRecent?.reasons,
    },
    pass:
      targetRisk?.triggeredInputs.includes('target_date_urgency') === true &&
      targetRisk.atRisk === true &&
      targetRisk.triggeredInputs.includes('priority_decay') !== true &&
      targetRiskRecent?.triggeredInputs.includes('target_date_urgency') !== true &&
      targetRiskRecent?.atRisk === false,
  }

  // ── C: completion_note gate + persistence ──────────────────────────
  const { data: deliverThread, error: deliverErr } = await sb
    .from('threads')
    .insert({
      user_id: USER_ID,
      title: `Phase3 completion-note probe ${Date.now()}`,
      status: 'active',
      priority: 'normal',
      declared: true,
      declared_at: new Date().toISOString(),
    })
    .select('id')
    .single()
  if (deliverErr || !deliverThread) {
    throw new Error(`deliver insert: ${deliverErr?.message}`)
  }

  const emptyAttempt = await markThreadDelivered({
    supabase: sb,
    userId: USER_ID,
    threadId: deliverThread.id,
    completionNote: '   ',
  })
  const missingAttempt = await markThreadDelivered({
    supabase: sb,
    userId: USER_ID,
    threadId: deliverThread.id,
    completionNote: '',
  })
  const sentence =
    'Shipped the Phase 3 completion-note gate with a persisted sentence.'
  const okAttempt = await markThreadDelivered({
    supabase: sb,
    userId: USER_ID,
    threadId: deliverThread.id,
    completionNote: sentence,
  })
  const { data: stored } = await sb
    .from('threads')
    .select('id, status, completion_note')
    .eq('id', deliverThread.id)
    .single()

  const { data: archiveThread } = await sb
    .from('threads')
    .insert({
      user_id: USER_ID,
      title: `Phase3 archive-note probe ${Date.now()}`,
      status: 'active',
      priority: 'normal',
    })
    .select('id')
    .single()
  const archiveEmpty = archiveThread
    ? await markThreadArchived({
        supabase: sb,
        userId: USER_ID,
        threadId: archiveThread.id,
        completionNote: '',
      })
    : { ok: false, error: 'no thread' }
  const archiveOk = archiveThread
    ? await markThreadArchived({
        supabase: sb,
        userId: USER_ID,
        threadId: archiveThread.id,
        completionNote: 'Superseded by a clearer framing — deliberate close.',
      })
    : { ok: false, error: 'no thread' }
  const { data: archivedStored } = archiveThread
    ? await sb
        .from('threads')
        .select('id, status, completion_note')
        .eq('id', archiveThread.id)
        .single()
    : { data: null }

  // Declare + optional target_date path
  const { data: declareThreadRow } = await sb
    .from('threads')
    .insert({
      user_id: USER_ID,
      title: `Phase3 declare+target probe ${Date.now()}`,
      status: 'active',
      priority: 'normal',
      declared: false,
    })
    .select('id')
    .single()
  const declareWithDate = declareThreadRow
    ? await declareThread({
        supabase: sb,
        userId: USER_ID,
        threadId: declareThreadRow.id,
        targetDate: '2026-10-15',
      })
    : { ok: false, error: 'no thread' }
  const { data: declaredStored } = declareThreadRow
    ? await sb
        .from('threads')
        .select('id, declared, target_date')
        .eq('id', declareThreadRow.id)
        .single()
    : { data: null }

  evidence.completionNote = {
    emptyBlocked: emptyAttempt,
    missingBlocked: missingAttempt,
    success: okAttempt,
    storedViaQuery: stored,
    archiveEmptyBlocked: archiveEmpty,
    archiveSuccess: archiveOk,
    archiveStoredViaQuery: archivedStored,
    declareWithTargetDate: {
      result: declareWithDate,
      stored: declaredStored,
    },
    pass:
      emptyAttempt.ok === false &&
      missingAttempt.ok === false &&
      okAttempt.ok === true &&
      stored?.status === 'delivered' &&
      stored?.completion_note === sentence &&
      archiveEmpty.ok === false &&
      archiveOk.ok === true &&
      archivedStored?.status === 'archived' &&
      typeof archivedStored?.completion_note === 'string' &&
      archivedStored.completion_note.length > 0 &&
      declareWithDate.ok === true &&
      declaredStored?.declared === true &&
      declaredStored?.target_date === '2026-10-15',
  }

  const outPath = join(OUT_DIR, 'phase3-corrections-evidence.json')
  writeFileSync(outPath, JSON.stringify(evidence, null, 2))
  console.log(JSON.stringify(evidence, null, 2))
  console.log(`\nWrote ${outPath}`)

  const allPass =
    (evidence.priorityDecay as { pass?: boolean }).pass === true &&
    (evidence.targetDateUrgency as { pass?: boolean }).pass === true &&
    (evidence.completionNote as { pass?: boolean }).pass === true
  if (!allPass) process.exit(1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
