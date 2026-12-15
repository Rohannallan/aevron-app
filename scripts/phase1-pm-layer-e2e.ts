/**
 * Phase 1 PM layer verification — real DB + API evidence.
 *
 *   npx tsx scripts/phase1-pm-layer-e2e.ts
 *
 * Optionally with a running app for UI-path API checks:
 *   PHASE5_E2E_BASE_URL=http://127.0.0.1:3000 npx tsx scripts/phase1-pm-layer-e2e.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  computeThreadRisk,
  computeThreadRiskBatch,
} from '../lib/threads/risk'
import {
  addThreadActionItem,
  declareThread,
  listThreadActionItems,
  markThreadDelivered,
  setThreadActionItemDone,
  setThreadPriority,
  setThreadTargetDate,
} from '../lib/threads/pm'

config({ path: '.env.local' })

const USER_ID = (process.env.E2E_USER_ID ?? '')
const OUT_DIR = '.tmp-phase1-pm-evidence'
const BASE_URL = process.env.PHASE5_E2E_BASE_URL

type Cookie = { name: string; value: string; options?: Record<string, unknown> }

function service() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
  return createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

async function authCookieHeader(): Promise<string> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const svc = service()
  const { data: userData, error: userErr } =
    await svc.auth.admin.getUserById(USER_ID)
  if (userErr || !userData.user?.email) {
    throw new Error(`getUserById: ${userErr?.message}`)
  }
  const { data: linkData, error: linkErr } = await svc.auth.admin.generateLink({
    type: 'magiclink',
    email: userData.user.email,
  })
  if (linkErr || !linkData.properties?.hashed_token) {
    throw new Error(`generateLink: ${linkErr?.message}`)
  }
  const jar: Cookie[] = []
  const ssr = createServerClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => jar.map(({ name, value }) => ({ name, value })),
      setAll: (cookiesToSet) => {
        for (const c of cookiesToSet) {
          const i = jar.findIndex((x) => x.name === c.name)
          if (!c.value) {
            if (i >= 0) jar.splice(i, 1)
          } else if (i >= 0) {
            jar[i] = { name: c.name, value: c.value, options: c.options }
          } else {
            jar.push({ name: c.name, value: c.value, options: c.options })
          }
        }
      },
    },
  })
  const { error: otpErr } = await ssr.auth.verifyOtp({
    token_hash: linkData.properties.hashed_token,
    type: 'email',
  })
  if (otpErr) throw new Error(`verifyOtp: ${otpErr.message}`)
  if (jar.length === 0) throw new Error('no auth cookies')
  return jar.map((c) => `${c.name}=${c.value}`).join('; ')
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true })
  const sb = service()
  const evidence: Record<string, unknown> = {
    schema: {},
    gate: {},
    mutations: {},
    risk: [],
  }

  // ── Schema confirmation ────────────────────────────────────────────
  const { data: threadSample } = await sb
    .from('threads')
    .select('id, status, priority, target_date, declared, declared_at')
    .eq('user_id', USER_ID)
    .limit(1)
  evidence.schema = {
    note: 'status ALTERED in place (active|quiet|archived|delivered); declared added; no second status column',
    sampleRowKeys: threadSample?.[0] ? Object.keys(threadSample[0]) : [],
    sample: threadSample?.[0] ?? null,
  }

  // Always use a disposable probe thread — never mutate real thinker arcs
  const { data: created, error: createErr } = await sb
    .from('threads')
    .insert({
      user_id: USER_ID,
      title: `PM Phase1 probe ${Date.now()}`,
      status: 'active',
      priority: 'normal',
      declared: false,
    })
    .select('id, title, status, declared, priority, target_date')
    .single()
  if (createErr || !created) throw new Error(`create probe: ${createErr?.message}`)
  const testThreadId = created.id as string

  const beforeGate = await sb
    .from('threads')
    .select('id, declared, target_date, priority, status')
    .eq('id', testThreadId)
    .single()

  // Gate: target_date + action item MUST fail pre-declaration
  const preTarget = await setThreadTargetDate({
    supabase: sb,
    userId: USER_ID,
    threadId: testThreadId,
    targetDate: '2026-09-01',
  })
  const preAction = await addThreadActionItem({
    supabase: sb,
    userId: USER_ID,
    threadId: testThreadId,
    content: 'Should be blocked pre-declaration',
  })
  // Priority allowed pre-declaration
  const prePriority = await setThreadPriority({
    supabase: sb,
    userId: USER_ID,
    threadId: testThreadId,
    priority: 'high',
  })

  evidence.gate = {
    before: beforeGate.data,
    preDeclaration: {
      targetDate: preTarget,
      actionItem: preAction,
      priority: prePriority,
    },
  }

  if (preTarget.ok) throw new Error('FAIL: target_date allowed pre-declaration')
  if (preAction.ok) throw new Error('FAIL: action item allowed pre-declaration')
  if (!prePriority.ok) throw new Error(`FAIL: priority blocked: ${prePriority.error}`)

  // Declare
  const declared = await declareThread({
    supabase: sb,
    userId: USER_ID,
    threadId: testThreadId,
  })
  if (!declared.ok) throw new Error(`declare failed: ${declared.error}`)

  const afterDeclare = await sb
    .from('threads')
    .select('id, declared, declared_at, target_date, priority, status')
    .eq('id', testThreadId)
    .single()

  // Post-declaration: target date + action items work
  const postTarget = await setThreadTargetDate({
    supabase: sb,
    userId: USER_ID,
    threadId: testThreadId,
    targetDate: '2026-09-15',
  })
  if (!postTarget.ok) throw new Error(`target_date post-declare: ${postTarget.error}`)

  const added = await addThreadActionItem({
    supabase: sb,
    userId: USER_ID,
    threadId: testThreadId,
    content: 'Phase1 verify: ship PM gate evidence',
  })
  if (!added.ok || !added.data) throw new Error(`add action: ${added.error}`)

  const beforeComplete = await listThreadActionItems({
    supabase: sb,
    userId: USER_ID,
    threadId: testThreadId,
  })

  const completed = await setThreadActionItemDone({
    supabase: sb,
    userId: USER_ID,
    threadId: testThreadId,
    actionItemId: added.data.id,
    isDone: true,
  })
  if (!completed.ok) throw new Error(`complete action: ${completed.error}`)

  const afterComplete = await listThreadActionItems({
    supabase: sb,
    userId: USER_ID,
    threadId: testThreadId,
  })

  const afterMutations = await sb
    .from('threads')
    .select('id, declared, declared_at, target_date, priority, status')
    .eq('id', testThreadId)
    .single()

  // Mark delivered (separate from archive)
  const delivered = await markThreadDelivered({
    supabase: sb,
    userId: USER_ID,
    threadId: testThreadId,
  })
  if (!delivered.ok) throw new Error(`mark delivered: ${delivered.error}`)

  const afterDelivered = await sb
    .from('threads')
    .select('id, status, declared, priority, target_date')
    .eq('id', testThreadId)
    .single()

  evidence.mutations = {
    afterDeclare: afterDeclare.data,
    postTarget,
    actionItemBeforeComplete: beforeComplete.data,
    actionItemAfterComplete: afterComplete.data,
    afterMutations: afterMutations.data,
    delivered,
    afterDelivered: afterDelivered.data,
  }

  // ── Risk flag raw numbers for 3–5 real threads ─────────────────────
  const { data: riskThreads } = await sb
    .from('threads')
    .select('id, title, open_tensions, capture_count, status')
    .eq('user_id', USER_ID)
    .neq('status', 'archived')
    .order('capture_count', { ascending: false })
    .limit(8)

  const ids = (riskThreads ?? []).map((t) => t.id as string).slice(0, 5)
  const batch = await computeThreadRiskBatch(sb, ids)
  const riskRows = []
  for (const t of riskThreads ?? []) {
    if (!ids.includes(t.id as string)) continue
    const risk =
      batch.get(t.id as string) ?? (await computeThreadRisk(sb, t.id as string))
    riskRows.push({
      threadId: t.id,
      title: t.title,
      capture_count: t.capture_count,
      open_tensions_count: ((t.open_tensions as string[]) ?? []).length,
      tensionAgeDays: risk?.tensionAgeDays ?? null,
      oldestOpenTensionSince: risk?.oldestOpenTensionSince ?? null,
      pivotCount: risk?.pivotCount ?? null,
      resolvedTensionCount: risk?.resolvedTensionCount ?? null,
      pivotToResolutionRatio: risk?.pivotToResolutionRatio ?? null,
      atRisk: risk?.atRisk ?? false,
      reasons: risk?.reasons ?? [],
    })
  }
  evidence.risk = riskRows

  // Optional live API path
  if (BASE_URL) {
    const cookie = await authCookieHeader()
    // Use a fresh undeclared thread for API gate
    const { data: apiThread } = await sb
      .from('threads')
      .insert({
        user_id: USER_ID,
        title: `PM API gate ${Date.now()}`,
        status: 'active',
        declared: false,
      })
      .select('id')
      .single()
    if (!apiThread) throw new Error('api probe create failed')
    const tid = apiThread.id as string

    const blocked = await fetch(`${BASE_URL}/api/threads/${tid}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        action: 'action_item_add',
        content: 'API should block',
      }),
    })
    const blockedBody = await blocked.json()

    const declareRes = await fetch(`${BASE_URL}/api/threads/${tid}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ action: 'declare' }),
    })
    const declareBody = await declareRes.json()

    const allowed = await fetch(`${BASE_URL}/api/threads/${tid}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        action: 'action_item_add',
        content: 'API allowed post-declare',
      }),
    })
    const allowedBody = await allowed.json()

    evidence.api = {
      blockedStatus: blocked.status,
      blockedBody,
      declareStatus: declareRes.status,
      declareBody,
      allowedStatus: allowed.status,
      allowedBody,
    }

    // cleanup api probe
    await sb.from('threads').delete().eq('id', tid)
  }

  const outPath = join(OUT_DIR, 'phase1-pm-evidence.json')
  writeFileSync(outPath, JSON.stringify(evidence, null, 2))

  console.log('\n=== PHASE 1 PM VERIFICATION ===')
  console.log('Schema sample keys:', evidence.schema)
  console.log('\nGate (pre-declaration must fail target_date + action items):')
  console.log(JSON.stringify(evidence.gate, null, 2))
  console.log('\nMutations (declare → priority/target/action/delivered):')
  console.log(JSON.stringify(evidence.mutations, null, 2))
  console.log('\nRisk raw numbers (calibration corpus):')
  console.log(JSON.stringify(riskRows, null, 2))
  console.log(`\nWrote ${outPath}`)

  // cleanup: remove disposable delivered probe action items stay cascaded if we delete
  // Keep delivered thread for DB evidence; mark archived to declutter if desired — leave as delivered.
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
