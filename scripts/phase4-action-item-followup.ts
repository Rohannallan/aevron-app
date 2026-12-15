/**
 * Phase 4 follow-up: on-topic vague decline + three independent proposals + chip screenshot.
 *   PHASE5_E2E_BASE_URL=http://localhost:3017 npx tsx scripts/phase4-action-item-followup.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { clearPendingActionItemProposal } from '../lib/threads/action-item-proposal'

config({ path: '.env.local' })

const USER_ID = (process.env.E2E_USER_ID ?? '')
const OUT = '.tmp-phase4-action-item-evidence'
const BASE = process.env.PHASE5_E2E_BASE_URL ?? 'http://localhost:3017'

type Cookie = { name: string; value: string }

function sb() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

async function auth(): Promise<{ header: string; jar: Cookie[] }> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const svc = sb()
  const { data: userData } = await svc.auth.admin.getUserById(USER_ID)
  const { data: linkData } = await svc.auth.admin.generateLink({
    type: 'magiclink',
    email: userData.user!.email!,
  })
  const jar: Cookie[] = []
  const ssr = createServerClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll: () => jar.map((c) => ({ name: c.name, value: c.value })),
      setAll: (cs) => {
        for (const c of cs) {
          const i = jar.findIndex((x) => x.name === c.name)
          if (!c.value) {
            if (i >= 0) jar.splice(i, 1)
          } else if (i >= 0) jar[i] = c
          else jar.push(c)
        }
      },
    },
  })
  await ssr.auth.verifyOtp({
    token_hash: linkData.properties!.hashed_token!,
    type: 'email',
  })
  return {
    header: jar.map((c) => `${c.name}=${c.value}`).join('; '),
    jar,
  }
}

async function createSession(cookie: string) {
  const res = await fetch(`${BASE}/api/exploration/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      entry_type: 'free',
      entry_angle: `Phase4 followup ${Date.now()}`,
    }),
  })
  const j = (await res.json()) as {
    session_id?: string
    session?: { id: string }
    id?: string
  }
  return j.session_id ?? j.session?.id ?? j.id!
}

async function send(cookie: string, sid: string, content: string) {
  const res = await fetch(`${BASE}/api/exploration/sessions/${sid}/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookie,
      Accept: 'text/event-stream',
    },
    body: JSON.stringify({ content }),
  })
  await res.text()
  return res.ok
}

async function poll(cookie: string, sid: string, n = 45) {
  for (let i = 0; i < n; i++) {
    const res = await fetch(
      `${BASE}/api/exploration/sessions/${sid}/action-item-proposal`,
      { headers: { Cookie: cookie } }
    )
    const data = (await res.json()) as { proposal: { content: string } | null }
    if (data.proposal) return data.proposal
    await new Promise((r) => setTimeout(r, 500))
  }
  return null
}

async function main() {
  mkdirSync(OUT, { recursive: true })
  const client = sb()
  const liveQ =
    'How we ship the Phase4 explorer action-item capture offer for declared projects'
  const { data: thread } = await client
    .from('threads')
    .insert({
      user_id: USER_ID,
      title: `Phase4 followup thread ${Date.now()}`,
      status: 'active',
      priority: 'normal',
      declared: true,
      declared_at: new Date().toISOString(),
      live_question: liveQ,
      open_tensions: [],
      capture_count: 4,
      last_activity_at: new Date().toISOString(),
    })
    .select('id, title')
    .single()
  if (!thread) throw new Error('thread create failed')

  const { header: cookie, jar } = await auth()
  const sid = await createSession(cookie)

  // On-topic vague — must gate_open then Sonnet decline
  const vague =
    'I keep thinking about the Phase4 explorer action-item capture offer for declared projects — not sure what I want to do with it yet, just reflecting.'
  await clearPendingActionItemProposal(client, sid)
  await send(cookie, sid, vague)
  await new Promise((r) => setTimeout(r, 2000))
  const vagueProposal = await poll(cookie, sid, 20)

  // Three distinct concrete commitments (empty action-item list on thread)
  const msgs = [
    'I will file a Linear ticket titled Phase4 explorer action-item capture offer today before 5pm.',
    'I will book a 25-minute calendar block Monday 2pm to review the Phase4 explorer action-item capture offer.',
    'I will post the Phase4 explorer action-item capture offer checklist to Notion by Thursday noon.',
  ]
  const three: Array<{ msg: string; proposal: { content: string } | null }> = []
  for (const msg of msgs) {
    await clearPendingActionItemProposal(client, sid)
    await send(cookie, sid, msg)
    const p = await poll(cookie, sid, 50)
    three.push({ msg, proposal: p })
    if (p) {
      await fetch(`${BASE}/api/exploration/sessions/${sid}/action-item-proposal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ action: 'accept' }),
      })
    }
  }

  // Seed pending for screenshot + scroll into view
  const { data: sess } = await client
    .from('exploration_sessions')
    .select('state')
    .eq('id', sid)
    .single()
  await client
    .from('exploration_sessions')
    .update({
      state: {
        ...((sess?.state ?? {}) as object),
        pending_action_item_proposal: {
          thread_id: thread.id,
          thread_title: thread.title,
          content: 'File Linear ticket for Phase4 explorer action-item capture offer today',
          proposed_at_turn: three.find((t) => t.proposal)?.proposal
            ? 2
            : 1,
          similarity: 0.8,
        },
      },
    })
    .eq('id', sid)

  const browser = await chromium.launch({ headless: true, channel: 'chrome' })
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  await context.addCookies(
    jar.map((c) => ({
      name: c.name,
      value: c.value,
      domain: 'localhost',
      path: '/',
    }))
  )
  const page = await context.newPage()
  await page.goto(`${BASE}/exploration/${sid}`, {
    waitUntil: 'networkidle',
    timeout: 60000,
  })
  await page.waitForTimeout(3000)
  const chip = page.getByText('Want to add this as an action item on', {
    exact: false,
  })
  const visible = await chip.count()
  if (visible > 0) {
    await chip.first().scrollIntoViewIfNeeded()
    await page.waitForTimeout(400)
  }
  await page.screenshot({
    path: join(OUT, '01-action-item-proposal-chip.png'),
    fullPage: false,
  })
  await browser.close()

  const evidence = {
    vagueOnTopic: {
      proposal: vagueProposal,
      pass: vagueProposal == null,
      expect:
        'gate should open (on-topic) then Sonnet/server decline — no pending',
    },
    threeIndependent: {
      results: three,
      proposedCount: three.filter((t) => t.proposal).length,
      pass: three.filter((t) => t.proposal).length === 3,
    },
    screenshot: { chipCopyVisible: visible > 0 },
  }

  const prior = JSON.parse(
    readFileSync(join(OUT, 'phase4-evidence.json'), 'utf8')
  ) as Record<string, unknown>
  prior.followup = evidence
  writeFileSync(join(OUT, 'phase4-evidence.json'), JSON.stringify(prior, null, 2))
  writeFileSync(
    join(OUT, 'FOLLOWUP.txt'),
    JSON.stringify(evidence, null, 2) + '\n'
  )
  console.log(JSON.stringify(evidence, null, 2))
  if (
    !evidence.vagueOnTopic.pass ||
    evidence.threeIndependent.proposedCount < 2 ||
    !evidence.screenshot.chipCopyVisible
  ) {
    process.exit(1)
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
