/**
 * Phase 4 — three independent proposals retest after stronger instruction.
 *   PHASE5_E2E_BASE_URL=http://localhost:3017 npx tsx scripts/phase4-three-shot-retest.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { chromium } from 'playwright'
import { readFileSync, writeFileSync } from 'node:fs'
import { clearPendingActionItemProposal } from '../lib/threads/action-item-proposal'

config({ path: '.env.local' })

const USER = (process.env.E2E_USER_ID ?? '')
const BASE = process.env.PHASE5_E2E_BASE_URL ?? 'http://localhost:3017'
const OUT = '.tmp-phase4-action-item-evidence'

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
  const { data: userData } = await svc.auth.admin.getUserById(USER)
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
      entry_angle: `Phase4 three-shot ${Date.now()}`,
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
}

async function poll(cookie: string, sid: string) {
  for (let i = 0; i < 50; i++) {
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
  const client = sb()
  const { data: thread } = await client
    .from('threads')
    .insert({
      user_id: USER,
      title: `Phase4 three-shot ${Date.now()}`,
      status: 'active',
      priority: 'normal',
      declared: true,
      declared_at: new Date().toISOString(),
      live_question:
        'Three-shot verification of independent explorer action-item proposals',
      open_tensions: [],
      capture_count: 5,
      last_activity_at: new Date().toISOString(),
    })
    .select('id, title')
    .single()
  if (!thread) throw new Error('thread failed')

  const { header: cookie, jar } = await auth()
  const sid = await createSession(cookie)
  const msgs = [
    'For the three-shot verification of independent explorer action-item proposals, I will message Alex on Slack today by 4pm.',
    'For the three-shot verification of independent explorer action-item proposals, I will update the shared spreadsheet tomorrow at noon.',
    'For the three-shot verification of independent explorer action-item proposals, I will record a Loom walkthrough on Friday morning.',
  ]
  const results: Array<{ msg: string; proposal: { content: string } | null }> =
    []
  for (const msg of msgs) {
    await clearPendingActionItemProposal(client, sid)
    await send(cookie, sid, msg)
    const p = await poll(cookie, sid)
    results.push({ msg, proposal: p })
    if (p) {
      await fetch(
        `${BASE}/api/exploration/sessions/${sid}/action-item-proposal`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify({ action: 'accept' }),
        }
      )
    }
  }

  const { data: sess } = await client
    .from('exploration_sessions')
    .select('state, turn_count')
    .eq('id', sid)
    .single()
  const turn = Math.max(1, Number(sess?.turn_count ?? 1))
  await client
    .from('exploration_sessions')
    .update({
      state: {
        ...((sess?.state ?? {}) as object),
        pending_action_item_proposal: {
          thread_id: thread.id,
          thread_title: thread.title,
          content: 'Record a Loom walkthrough on Friday morning',
          proposed_at_turn: turn,
          similarity: 0.85,
        },
      },
    })
    .eq('id', sid)

  const browser = await chromium.launch({ headless: true, channel: 'chrome' })
  const context = await browser.newContext({
    viewport: { width: 1100, height: 900 },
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
  await page.goto(`${BASE}/exploration/${sid}`, {
    waitUntil: 'networkidle',
    timeout: 60000,
  })
  await page.waitForTimeout(3500)
  const loc = page.getByText('Want to add this as an action item on', {
    exact: false,
  })
  const n = await loc.count()
  if (n > 0) await loc.first().scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${OUT}/01-action-item-proposal-chip.png` })
  await browser.close()

  const out = {
    threadId: thread.id,
    sessionId: sid,
    results,
    proposedCount: results.filter((r) => r.proposal).length,
    pass: results.every((r) => r.proposal != null),
    chipVisible: n > 0,
  }
  const prior = JSON.parse(
    readFileSync(`${OUT}/phase4-evidence.json`, 'utf8')
  ) as Record<string, unknown>
  prior.threeShotRetest = out
  writeFileSync(`${OUT}/phase4-evidence.json`, JSON.stringify(prior, null, 2))
  console.log(JSON.stringify(out, null, 2))
  if (!out.pass) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
