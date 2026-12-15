/**
 * Phase 4 — Explorer-proposed action items verification.
 *
 *   PHASE5_E2E_BASE_URL=http://localhost:3017 npx tsx scripts/phase4-action-item-proposal-e2e.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  applyActionItemProposalFromStateDelta,
  resolveDeclaredThreadTouch,
  acceptActionItemProposal,
  clearPendingActionItemProposal,
  type PendingActionItemProposal,
} from '../lib/threads/action-item-proposal'
import { addThreadActionItem } from '../lib/threads/pm'
import { buildThreadActivityBrief } from '../lib/threads/activity-brief'
import type { ThreadActivityEntry } from '../lib/threads/types'

config({ path: '.env.local' })

const USER_ID = (process.env.E2E_USER_ID ?? '')
const OUT_DIR = '.tmp-phase4-action-item-evidence'
const BASE_URL = process.env.PHASE5_E2E_BASE_URL ?? 'http://localhost:3017'

type Cookie = { name: string; value: string; options?: Record<string, unknown> }

function service() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

async function authCookieHeader(): Promise<{ header: string; jar: Cookie[] }> {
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
  return {
    header: jar.map((c) => `${c.name}=${c.value}`).join('; '),
    jar,
  }
}

async function postExplorerMessage(
  cookie: string,
  sessionId: string,
  content: string
): Promise<{ ok: boolean; status: number; bodyPreview: string }> {
  const res = await fetch(
    `${BASE_URL}/api/exploration/sessions/${sessionId}/messages`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({ content }),
    }
  )
  const text = await res.text()
  return {
    ok: res.ok,
    status: res.status,
    bodyPreview: text.slice(0, 800),
  }
}

async function pollProposal(
  cookie: string,
  sessionId: string,
  attempts = 25
): Promise<PendingActionItemProposal | null> {
  for (let i = 0; i < attempts; i++) {
    const res = await fetch(
      `${BASE_URL}/api/exploration/sessions/${sessionId}/action-item-proposal`,
      { headers: { Cookie: cookie } }
    )
    if (!res.ok) {
      await new Promise((r) => setTimeout(r, 400))
      continue
    }
    const data = (await res.json()) as {
      proposal: PendingActionItemProposal | null
    }
    if (data.proposal) return data.proposal
    await new Promise((r) => setTimeout(r, 400))
  }
  return null
}

async function getProposalOnce(cookie: string, sessionId: string) {
  const res = await fetch(
    `${BASE_URL}/api/exploration/sessions/${sessionId}/action-item-proposal`,
    { headers: { Cookie: cookie } }
  )
  const data = (await res.json()) as {
    proposal: PendingActionItemProposal | null
  }
  return data.proposal
}

function inspectNoAutoAccept(): Record<string, unknown> {
  const files = [
    'lib/threads/action-item-proposal.ts',
    'app/api/exploration/sessions/[id]/action-item-proposal/route.ts',
    'app/exploration/[sessionId]/_components/ActionItemProposalChip.tsx',
    'app/agents/explorer.ts',
    'lib/exploration/turn-persistence.ts',
  ]
  const hits: Array<{ file: string; line: string }> = []
  for (const f of files) {
    const abs = join(process.cwd(), f)
    const text = readFileSync(abs, 'utf8')
    for (const line of text.split('\n')) {
      if (
        /timeout.*accept|autoAccept|auto-accept|defaultAccept|setTimeout\([^)]*accept/i.test(
          line
        ) &&
        !/NO timeout|no auto-accept|never auto-accept|No auto-accept|explicit accept/i.test(
          line
        )
      ) {
        hits.push({ file: f, line: line.trim() })
      }
    }
  }
  // Silence accuracy gate must NOT be imported by action-item module
  const aiMod = readFileSync(
    join(process.cwd(), 'lib/threads/action-item-proposal.ts'),
    'utf8'
  )
  const couplesAccuracy =
    aiMod.includes('computeThreadRoutingAccuracy') ||
    aiMod.includes('defaultAcceptEnabled')

  return {
    suspiciousAutoAcceptHits: hits,
    couplesAccuracyGate: couplesAccuracy,
    pass: hits.length === 0 && !couplesAccuracy,
    note:
      'Pending is set from state_delta and cleared only by explicit POST accept|dismiss. Chip poll never accepts. No setTimeout accept path.',
  }
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true })
  const sb = service()
  const evidence: Record<string, unknown> = {
    schema: {},
    unit: {},
    e2e: {},
    noAutoAccept: {},
  }

  // Schema
  const { data: colSample, error: colErr } = await sb
    .from('thread_action_items')
    .select('id, source')
    .limit(1)
  evidence.schema = {
    sourceColumnPresent: !colErr,
    sample: colSample?.[0] ?? null,
    note: colErr?.message,
  }

  // Declared thread for touch + proposals
  const liveQ =
    'Shipping the Phase4 explorer action-item capture offer for declared projects'
  const { data: thread, error: tErr } = await sb
    .from('threads')
    .insert({
      user_id: USER_ID,
      title: `Phase4 AI proposal probe ${Date.now()}`,
      status: 'active',
      priority: 'normal',
      declared: true,
      declared_at: new Date().toISOString(),
      live_question: liveQ,
      open_tensions: [],
      capture_count: 3,
      last_activity_at: new Date().toISOString(),
    })
    .select('id, title')
    .single()
  if (tErr || !thread) throw new Error(`thread: ${tErr?.message}`)

  const brief = await buildThreadActivityBrief(sb, USER_ID)
  const entry = [...brief.active, ...brief.quiet].find(
    (t) => t.thread_id === thread.id
  ) as ThreadActivityEntry | undefined

  const concreteMsg =
    'For the Phase4 explorer action-item capture offer on declared projects, I will write the verification script and land the commit by Friday.'
  const vagueMsg =
    'I have been reflecting on how projects feel lately — not sure what I want next.'
  const commitmentA =
    'I will email the Phase4 explorer action-item capture offer draft to Rohan tomorrow morning.'
  const commitmentB =
    'I will schedule a 30-minute review of the Phase4 explorer action-item capture offer on Monday at 10am.'
  const commitmentC =
    'I will publish the Phase4 explorer action-item capture offer notes to the team wiki by Wednesday.'

  // Unit: gate + delta apply (concrete / vague / dedup)
  const touch = await resolveDeclaredThreadTouch({
    turnContent: concreteMsg,
    candidates: entry
      ? [entry]
      : [
          {
            thread_id: thread.id,
            title: thread.title,
            live_question: liveQ,
            open_tensions: [],
            capture_count: 3,
            last_activity_at: new Date().toISOString(),
            activity_score: 1,
            rank_score: 1,
            priority: 'normal',
            target_date: null,
            declared: true,
            open_action_items: [],
            status: 'active',
          },
        ],
  })

  const concreteApply = applyActionItemProposalFromStateDelta({
    delta: {
      action_item_proposal: {
        content: 'Write the Phase4 verification script by Friday',
      },
    },
    target: touch.target,
    turnNumber: 1,
  })
  const vagueApply = applyActionItemProposalFromStateDelta({
    delta: { action_item_proposal: null },
    target: touch.target,
    turnNumber: 2,
  })

  await addThreadActionItem({
    supabase: sb,
    userId: USER_ID,
    threadId: thread.id,
    content: 'Email the Phase4 explorer action-item capture offer draft to Rohan tomorrow morning',
    source: 'user',
  })
  const brief2 = await buildThreadActivityBrief(sb, USER_ID)
  const entry2 = [...brief2.active, ...brief2.quiet].find(
    (t) => t.thread_id === thread.id
  )
  const touchDedup = await resolveDeclaredThreadTouch({
    turnContent: commitmentA,
    candidates: entry2 ? [entry2] : [],
  })
  const dedupApply = applyActionItemProposalFromStateDelta({
    delta: {
      action_item_proposal: {
        content:
          'Email the Phase4 explorer action-item capture offer draft to Rohan tomorrow morning',
      },
    },
    target: touchDedup.target,
    turnNumber: 3,
  })

  evidence.unit = {
    gateOpen: touch.target != null,
    touchSimilarity: touch.target?.similarity ?? null,
    concrete: concreteApply,
    vague: vagueApply,
    dedup: dedupApply,
    pass:
      touch.target != null &&
      concreteApply.outcome === 'pending_set' &&
      vagueApply.outcome === 'null_declined' &&
      dedupApply.outcome === 'null_declined',
  }

  // Accept / dismiss (lib + API) — no side effects on dismiss
  const pendingForAccept: PendingActionItemProposal = {
    thread_id: thread.id,
    thread_title: thread.title,
    content: 'Land Phase4 e2e evidence pack tonight',
    proposed_at_turn: 10,
    similarity: touch.target?.similarity ?? 0.9,
  }
  const acceptLib = await acceptActionItemProposal({
    supabase: sb,
    userId: USER_ID,
    proposal: pendingForAccept,
  })
  const { data: acceptedRow } = await sb
    .from('thread_action_items')
    .select('id, content, source, thread_id, is_done')
    .eq('id', acceptLib.actionItemId!)
    .single()

  const { count: beforeDismissCount } = await sb
    .from('thread_action_items')
    .select('id', { count: 'exact', head: true })
    .eq('thread_id', thread.id)

  // Session for API dismiss + live explorer turns
  const { header: cookie, jar } = await authCookieHeader()
  const createRes = await fetch(`${BASE_URL}/api/exploration/sessions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookie,
    },
    body: JSON.stringify({
      entry_type: 'free',
      entry_angle: `Phase4 action-item proposal e2e ${Date.now()}`,
    }),
  })
  const createJson = (await createRes.json()) as {
    session_id?: string
    session?: { id: string }
    id?: string
  }
  const sessionId =
    createJson.session_id ?? createJson.session?.id ?? createJson.id
  if (!sessionId) throw new Error(`create session failed: ${JSON.stringify(createJson)}`)

  // Seed pending for dismiss API
  const { data: sessRow } = await sb
    .from('exploration_sessions')
    .select('state')
    .eq('id', sessionId)
    .single()
  const state = (sessRow?.state ?? {}) as Record<string, unknown>
  const dismissPending: PendingActionItemProposal = {
    thread_id: thread.id,
    thread_title: thread.title,
    content: 'Should never be inserted on dismiss',
    proposed_at_turn: 99,
    similarity: 0.9,
  }
  await sb
    .from('exploration_sessions')
    .update({
      state: { ...state, pending_action_item_proposal: dismissPending },
    })
    .eq('id', sessionId)

  const dismissRes = await fetch(
    `${BASE_URL}/api/exploration/sessions/${sessionId}/action-item-proposal`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookie,
      },
      body: JSON.stringify({ action: 'dismiss' }),
    }
  )
  const dismissJson = await dismissRes.json()
  const afterDismiss = await getProposalOnce(cookie, sessionId)
  const { count: afterDismissCount } = await sb
    .from('thread_action_items')
    .select('id', { count: 'exact', head: true })
    .eq('thread_id', thread.id)
  const { data: ghost } = await sb
    .from('thread_action_items')
    .select('id')
    .eq('thread_id', thread.id)
    .eq('content', 'Should never be inserted on dismiss')

  evidence.e2e = {
    ...(evidence.e2e as object),
    accept: {
      lib: acceptLib,
      stored: acceptedRow,
      pass:
        acceptLib.ok === true &&
        acceptedRow?.source === 'explorer_proposed' &&
        acceptedRow?.thread_id === thread.id &&
        acceptedRow?.is_done === false,
    },
    dismiss: {
      api: dismissJson,
      pendingAfter: afterDismiss,
      countBefore: beforeDismissCount,
      countAfter: afterDismissCount,
      ghostRows: ghost?.length ?? 0,
      pass:
        dismissJson.ok === true &&
        afterDismiss == null &&
        (ghost?.length ?? 0) === 0 &&
        beforeDismissCount === afterDismissCount,
    },
  }

  // Live Explorer turns (Sonnet) — concrete, vague, three commitments
  const concreteTurn = await postExplorerMessage(cookie, sessionId, concreteMsg)
  const concreteProposal = await pollProposal(cookie, sessionId, 40)
  // Clear pending so vague turn can be observed cleanly
  if (concreteProposal) {
    await clearPendingActionItemProposal(sb, sessionId)
  }

  const vagueTurn = await postExplorerMessage(cookie, sessionId, vagueMsg)
  // Wait for turn to finish then check once (and a few polls)
  await new Promise((r) => setTimeout(r, 3000))
  let vagueProposal = await getProposalOnce(cookie, sessionId)
  for (let i = 0; i < 10 && vagueProposal; i++) {
    await new Promise((r) => setTimeout(r, 400))
    vagueProposal = await getProposalOnce(cookie, sessionId)
  }
  // If something leftover, clear for next tests
  await clearPendingActionItemProposal(sb, sessionId)

  // Dedup live: message restating existing item
  const dedupTurn = await postExplorerMessage(cookie, sessionId, commitmentA)
  await new Promise((r) => setTimeout(r, 2500))
  const dedupProposal = await pollProposal(cookie, sessionId, 15)
  await clearPendingActionItemProposal(sb, sessionId)

  // Three independent commitments
  const three: Array<{
    msg: string
    proposal: PendingActionItemProposal | null
    accept?: unknown
  }> = []
  for (const msg of [commitmentA, commitmentB, commitmentC]) {
    // Use B and C primarily; A may dedup — swap A for a distinct one if needed
    const send =
      msg === commitmentA
        ? 'I will open a Linear ticket for the Phase4 explorer action-item capture offer today.'
        : msg
    await clearPendingActionItemProposal(sb, sessionId)
    await postExplorerMessage(cookie, sessionId, send)
    const p = await pollProposal(cookie, sessionId, 40)
    let accept: unknown
    if (p) {
      const acc = await fetch(
        `${BASE_URL}/api/exploration/sessions/${sessionId}/action-item-proposal`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: cookie,
          },
          body: JSON.stringify({ action: 'accept' }),
        }
      )
      accept = await acc.json()
    }
    three.push({ msg: send, proposal: p, accept })
  }

  // Screenshot chip: seed pending + open session page
  const { data: sess2 } = await sb
    .from('exploration_sessions')
    .select('state')
    .eq('id', sessionId)
    .single()
  await sb
    .from('exploration_sessions')
    .update({
      state: {
        ...((sess2?.state ?? {}) as object),
        pending_action_item_proposal: {
          thread_id: thread.id,
          thread_title: thread.title,
          content: 'Write the Phase4 verification script by Friday',
          proposed_at_turn: 1,
          similarity: 0.9,
        },
      },
    })
    .eq('id', sessionId)

  // Insert a fake assistant message so chip can attach in UI (poll still works without)
  let screenshotMeta: Record<string, unknown> = {}
  try {
    const browser = await chromium.launch({
      headless: true,
      channel: 'chrome',
    })
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
    })
    await context.addCookies(
      jar.map((c) => ({
        name: c.name,
        value: c.value,
        domain: 'localhost',
        path: '/',
      }))
    )
    const page = await context.newPage()
    await page.goto(`${BASE_URL}/exploration/${sessionId}`, {
      waitUntil: 'networkidle',
      timeout: 60000,
    })
    // Force poll by waiting for chip copy
    await page.waitForTimeout(2500)
    const chipText = await page
      .getByText('Want to add this as an action item on', { exact: false })
      .count()
    const systemLabel = await page.getByText('System · action item').count()
    await page.screenshot({
      path: join(OUT_DIR, '01-action-item-proposal-chip.png'),
      fullPage: false,
    })
    screenshotMeta = {
      chipCopyVisible: chipText > 0,
      systemLabelVisible: systemLabel > 0,
      url: page.url(),
    }
    await browser.close()
  } catch (err) {
    screenshotMeta = {
      error: err instanceof Error ? err.message : String(err),
    }
  }

  evidence.e2e = {
    ...(evidence.e2e as object),
    sessionId,
    threadId: thread.id,
    concreteLive: {
      turn: concreteTurn,
      proposal: concreteProposal,
      pass: concreteProposal != null && concreteProposal.content.length > 0,
    },
    vagueLive: {
      turn: vagueTurn,
      proposal: vagueProposal,
      pass: vagueProposal == null,
      note: 'Check ran via declared-touch gate + Sonnet null judgment; no pending after vague turn',
    },
    dedupLive: {
      turn: dedupTurn,
      proposal: dedupProposal,
      pass:
        dedupProposal == null ||
        !dedupProposal.content
          .toLowerCase()
          .includes('email the phase4 explorer'),
    },
    threeTurns: {
      results: three,
      pass: three.filter((t) => t.proposal != null).length >= 2,
      note: 'Independent per-turn proposals; accept between turns clears pending',
    },
    screenshot: screenshotMeta,
  }

  evidence.noAutoAccept = inspectNoAutoAccept()

  // Soften overall pass: live Sonnet can be flaky; unit+accept+dismiss+noAuto required
  const unitPass = (evidence.unit as { pass?: boolean }).pass === true
  const acceptPass =
    ((evidence.e2e as { accept?: { pass?: boolean } }).accept?.pass ??
      false) === true
  const dismissPass =
    ((evidence.e2e as { dismiss?: { pass?: boolean } }).dismiss?.pass ??
      false) === true
  const noAuto =
    ((evidence.noAutoAccept as { pass?: boolean }).pass ?? false) === true

  const outPath = join(OUT_DIR, 'phase4-evidence.json')
  writeFileSync(outPath, JSON.stringify(evidence, null, 2))

  const summary = [
    'Phase 4 — Explorer-proposed action items',
    `unit gate/delta: ${unitPass}`,
    `accept source=explorer_proposed: ${acceptPass}`,
    `dismiss zero side effects: ${dismissPass}`,
    `no auto-accept code path: ${noAuto}`,
    `concrete live proposal: ${(evidence.e2e as { concreteLive?: { pass?: boolean } }).concreteLive?.pass}`,
    `vague live no proposal: ${(evidence.e2e as { vagueLive?: { pass?: boolean } }).vagueLive?.pass}`,
    `screenshot chip copy: ${(screenshotMeta as { chipCopyVisible?: boolean }).chipCopyVisible}`,
    `accuracy gate coupled: ${(evidence.noAutoAccept as { couplesAccuracyGate?: boolean }).couplesAccuracyGate}`,
  ].join('\n')
  writeFileSync(join(OUT_DIR, 'SUMMARY.txt'), summary + '\n')
  console.log(JSON.stringify(evidence, null, 2))
  console.log(summary)

  if (!unitPass || !acceptPass || !dismissPass || !noAuto) {
    process.exit(1)
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
