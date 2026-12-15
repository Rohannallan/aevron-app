/**
 * Part B AND-gate negative: close target_date + recent activity must NOT
 * trigger target_date_urgency.
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { readFileSync, writeFileSync } from 'node:fs'
import {
  computeThreadRisk,
  THREAD_RISK_TARGET_DATE_STALE_DAYS_PLACEHOLDER,
  THREAD_RISK_TARGET_DATE_WINDOW_DAYS_PLACEHOLDER,
} from '../lib/threads/risk'

config({ path: '.env.local' })

const USER = (process.env.E2E_USER_ID ?? '')
const EVIDENCE =
  '.tmp-phase3-pm-corrections-evidence/phase3-corrections-evidence.json'

async function main() {
  const sb = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
  const target = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)
  const { data: t, error } = await sb
    .from('threads')
    .insert({
      user_id: USER,
      title: `Phase3 target_date AND-gate negative ${Date.now()}`,
      status: 'active',
      priority: 'normal',
      declared: true,
      declared_at: new Date().toISOString(),
      target_date: target,
      open_tensions: [],
      last_activity_at: new Date().toISOString(),
    })
    .select('id, target_date, last_activity_at, priority')
    .single()
  if (error || !t) throw new Error(error?.message ?? 'insert failed')

  const risk = await computeThreadRisk(sb, t.id)
  const out = {
    threadId: t.id,
    target_date: t.target_date,
    last_activity_at: t.last_activity_at,
    placeholders: {
      window: THREAD_RISK_TARGET_DATE_WINDOW_DAYS_PLACEHOLDER,
      stale: THREAD_RISK_TARGET_DATE_STALE_DAYS_PLACEHOLDER,
    },
    daysUntilTarget: risk?.daysUntilTarget ?? null,
    daysSinceActivity: risk?.daysSinceActivity ?? null,
    triggeredInputs: risk?.triggeredInputs ?? [],
    atRisk: risk?.atRisk ?? null,
    reasons: risk?.reasons ?? [],
    pass:
      risk != null &&
      risk.daysUntilTarget != null &&
      risk.daysUntilTarget <= THREAD_RISK_TARGET_DATE_WINDOW_DAYS_PLACEHOLDER &&
      risk.daysSinceActivity != null &&
      risk.daysSinceActivity < THREAD_RISK_TARGET_DATE_STALE_DAYS_PLACEHOLDER &&
      !risk.triggeredInputs.includes('target_date_urgency') &&
      risk.atRisk === false,
  }

  const evidence = JSON.parse(readFileSync(EVIDENCE, 'utf8'))
  evidence.targetDateUrgency = {
    ...evidence.targetDateUrgency,
    controlCloseTargetRecentActivity: out,
  }
  writeFileSync(EVIDENCE, JSON.stringify(evidence, null, 2))
  console.log(JSON.stringify(out, null, 2))
  if (!out.pass) process.exit(1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
