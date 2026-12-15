import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { writeFileSync, mkdirSync } from 'node:fs'
import { computeThreadRiskBatch } from '../lib/threads/risk'

config({ path: '.env.local' })

const USER_ID = (process.env.E2E_USER_ID ?? '')

async function main() {
  const sb = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )

  // Restore thread mutated by earlier verification probe
  await sb
    .from('thread_action_items')
    .delete()
    .eq('thread_id', '00000000-0000-4000-8000-000000000001')
  await sb
    .from('threads')
    .update({
      status: 'active',
      declared: false,
      declared_at: null,
      target_date: null,
      priority: 'normal',
    })
    .eq('id', '00000000-0000-4000-8000-000000000001')

  const { data: restored } = await sb
    .from('threads')
    .select('id, status, declared, priority, target_date')
    .eq('id', '00000000-0000-4000-8000-000000000001')
    .single()
  console.log('restored', restored)

  const { data: threads } = await sb
    .from('threads')
    .select(
      'id, title, capture_count, open_tensions, status, last_activity_at'
    )
    .eq('user_id', USER_ID)
    .neq('status', 'archived')
    .neq('status', 'delivered')
    .order('last_activity_at', { ascending: false })
    .limit(30)

  const { data: pivots } = await sb
    .from('thread_centroid_moves')
    .select('thread_id')
    .eq('user_id', USER_ID)
    .eq('direction', 'pivot')
  const { data: resolved } = await sb
    .from('thread_memberships')
    .select('thread_id')
    .eq('user_id', USER_ID)
    .not('resolved_tension', 'is', null)

  console.log(
    'threads',
    threads?.length,
    'pivot rows',
    pivots?.length,
    'resolved rows',
    resolved?.length
  )

  const pivotIds = [
    ...new Set((pivots ?? []).map((p) => p.thread_id as string)),
  ]
  const resolvedIds = [
    ...new Set((resolved ?? []).map((r) => r.thread_id as string)),
  ]
  const openIds = (threads ?? [])
    .filter((t) => ((t.open_tensions as string[]) ?? []).length > 0)
    .map((t) => t.id as string)
  const noneIds = (threads ?? [])
    .filter((t) => ((t.open_tensions as string[]) ?? []).length === 0)
    .map((t) => t.id as string)

  // Varied sample: open tensions, no tensions, pivots, resolutions
  const sampleIds = [
    ...openIds.slice(0, 2),
    ...noneIds.slice(0, 1),
    ...pivotIds.slice(0, 2),
    ...resolvedIds.slice(0, 2),
  ]
  const unique = [...new Set(sampleIds)].slice(0, 5)
  // pad from recent if thin
  for (const t of threads ?? []) {
    if (unique.length >= 5) break
    if (!unique.includes(t.id as string)) unique.push(t.id as string)
  }

  const batch = await computeThreadRiskBatch(sb, unique)
  const rows = unique.map((id) => {
    const t = (threads ?? []).find((x) => x.id === id)
    const r = batch.get(id)
    return {
      threadId: id,
      title: t?.title ?? '(title not in recent window)',
      capture_count: t?.capture_count ?? null,
      open_tensions_count: ((t?.open_tensions as string[]) ?? []).length,
      tensionAgeDays: r?.tensionAgeDays ?? null,
      oldestOpenTensionSince: r?.oldestOpenTensionSince ?? null,
      pivotCount: r?.pivotCount ?? null,
      resolvedTensionCount: r?.resolvedTensionCount ?? null,
      pivotToResolutionRatio: r?.pivotToResolutionRatio ?? null,
      atRisk: r?.atRisk ?? false,
      reasons: r?.reasons ?? [],
    }
  })

  mkdirSync('.tmp-phase1-pm-evidence', { recursive: true })
  writeFileSync(
    '.tmp-phase1-pm-evidence/risk-calibration-sample.json',
    JSON.stringify(rows, null, 2)
  )
  console.log(JSON.stringify(rows, null, 2))
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
