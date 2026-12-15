/**
 * Confirm delivered threads are excluded from risk + activity-brief quiet/active
 * (and therefore from silence-synthesis nudges that read brief.active).
 *
 *   npx tsx scripts/phase1-delivered-exclusion-e2e.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { mkdirSync, writeFileSync } from 'node:fs'
import { buildThreadActivityBrief } from '../lib/threads/activity-brief'
import { computeThreadRisk } from '../lib/threads/risk'
import { markThreadDelivered } from '../lib/threads/pm'
import { THREAD_RISK_TENSION_AGE_DAYS_PLACEHOLDER } from '../lib/threads/risk'

config({ path: '.env.local' })

const USER_ID = (process.env.E2E_USER_ID ?? '')
const OUT = '.tmp-phase1-pm-evidence/delivered-exclusion.json'

async function main() {
  const sb = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )

  const tension = 'Unresolved delivery-exclusion probe tension'
  const oldIso = new Date(
    Date.now() - (THREAD_RISK_TENSION_AGE_DAYS_PLACEHOLDER + 5) * 24 * 60 * 60 * 1000
  ).toISOString()

  const { data: created, error: createErr } = await sb
    .from('threads')
    .insert({
      user_id: USER_ID,
      title: `PM delivered-exclusion probe ${Date.now()}`,
      status: 'active',
      priority: 'normal',
      declared: false,
      open_tensions: [tension],
      live_question: 'Will delivered exclusion hold?',
      capture_count: 1,
      // Old enough that inactivity would look "stalled" in the activity window
      last_activity_at: oldIso,
      synthesis_updated_at: oldIso,
    })
    .select('id')
    .single()
  if (createErr || !created) throw new Error(`create: ${createErr?.message}`)
  const threadId = created.id as string

  // Synthesis history so tension age resolves to the old timestamp
  const { error: synthErr } = await sb.from('thread_syntheses').insert({
    thread_id: threadId,
    user_id: USER_ID,
    open_tensions: [tension],
    resolved_fronts: [],
    live_question: 'Will delivered exclusion hold?',
    capture_count: 1,
    is_latest: true,
    created_at: oldIso,
  })
  if (synthErr) throw new Error(`synthesis insert: ${synthErr.message}`)

  const riskBefore = await computeThreadRisk(sb, threadId)
  if (!riskBefore?.atRisk) {
    throw new Error(
      `SETUP FAIL: expected atRisk=true while active (age=${riskBefore?.tensionAgeDays})`
    )
  }

  const briefBefore = await buildThreadActivityBrief(sb, USER_ID)
  const inActiveBefore = briefBefore.active.some((t) => t.thread_id === threadId)
  const inQuietBefore = briefBefore.quiet.some((t) => t.thread_id === threadId)
  // Old last_activity → should land in quiet (stalled attention), not active
  if (!inQuietBefore && !inActiveBefore) {
    throw new Error(
      'SETUP FAIL: probe missing from brief before deliver (expected quiet)'
    )
  }

  const delivered = await markThreadDelivered({
    supabase: sb,
    userId: USER_ID,
    threadId,
  })
  if (!delivered.ok) throw new Error(`mark delivered: ${delivered.error}`)

  const riskAfter = await computeThreadRisk(sb, threadId)
  const briefAfter = await buildThreadActivityBrief(sb, USER_ID)
  const inActiveAfter = briefAfter.active.some((t) => t.thread_id === threadId)
  const inQuietAfter = briefAfter.quiet.some((t) => t.thread_id === threadId)

  // Silence synthesis only receives brief.active (explorer.ts). If not in
  // active (or quiet), it cannot get a silence nudge.
  const silenceEligibleAfter = inActiveAfter

  const evidence = {
    threadId,
    tensionAgeDays: riskBefore.tensionAgeDays,
    placeholderDays: THREAD_RISK_TENSION_AGE_DAYS_PLACEHOLDER,
    before: {
      status: 'active',
      risk: riskBefore,
      inActive: inActiveBefore,
      inQuiet: inQuietBefore,
    },
    after: {
      status: 'delivered',
      risk: riskAfter,
      inActive: inActiveAfter,
      inQuiet: inQuietAfter,
      silenceEligible: silenceEligibleAfter,
    },
    pass: {
      riskSuppressed:
        riskAfter?.atRisk === false &&
        (riskAfter.reasons ?? []).includes('excluded_status_delivered'),
      notInActiveOrQuiet: !inActiveAfter && !inQuietAfter,
      notSilenceEligible: !silenceEligibleAfter,
    },
  }

  mkdirSync('.tmp-phase1-pm-evidence', { recursive: true })
  writeFileSync(OUT, JSON.stringify(evidence, null, 2))
  console.log(JSON.stringify(evidence, null, 2))

  const allPass =
    evidence.pass.riskSuppressed &&
    evidence.pass.notInActiveOrQuiet &&
    evidence.pass.notSilenceEligible
  if (!allPass) {
    throw new Error('FAIL: delivered exclusion checks did not all pass')
  }
  console.log('\nPASS: delivered excluded from risk + brief active/quiet + silence eligibility')

  // Cleanup probe
  await sb.from('thread_syntheses').delete().eq('thread_id', threadId)
  await sb.from('threads').delete().eq('id', threadId)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
