/**
 * Phase 4 root-cause confirmation + reliability:
 *   3 rounds × 3 concrete commitments after buffer/regenerate state_delta fix.
 *
 *   PHASE5_E2E_BASE_URL=http://localhost:3017 npx tsx scripts/phase4-three-shot-reliability.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { clearPendingActionItemProposal } from '../lib/threads/action-item-proposal'

config({ path: '.env.local' })

const USER = (process.env.E2E_USER_ID ?? '')
const BASE = process.env.PHASE5_E2E_BASE_URL ?? 'http://localhost:3017'
const OUT = '.tmp-phase4-action-item-evidence'
const ROUNDS = 3

type Cookie = { name: string; value: string }

function sb() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

async function auth(): Promise<string> {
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
  return jar.map((c) => `${c.name}=${c.value}`).join('; ')
}

async function createSession(cookie: string, label: string) {
  const res = await fetch(`${BASE}/api/exploration/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({
      entry_type: 'free',
      entry_angle: label,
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
  const body = await res.text()
  return { ok: res.ok, bodyPreview: body.slice(0, 200) }
}

async function poll(cookie: string, sid: string) {
  for (let i = 0; i < 55; i++) {
    const res = await fetch(
      `${BASE}/api/exploration/sessions/${sid}/action-item-proposal`,
      { headers: { Cookie: cookie } }
    )
    const data = (await res.json()) as {
      proposal: {
        content: string
        proposed_at_turn: number
        thread_id: string
      } | null
    }
    if (data.proposal) return data.proposal
    await new Promise((r) => setTimeout(r, 500))
  }
  return null
}

async function runRound(
  cookie: string,
  round: number
): Promise<{
  round: number
  sessionId: string
  threadId: string
  results: Array<{
    msg: string
    proposal: { content: string; proposed_at_turn: number } | null
  }>
  proposedCount: number
  pass: boolean
}> {
  const client = sb()
  const stamp = Date.now()
  const { data: thread } = await client
    .from('threads')
    .insert({
      user_id: USER,
      title: `Phase4 reliability r${round} ${stamp}`,
      status: 'active',
      priority: 'normal',
      declared: true,
      declared_at: new Date().toISOString(),
      live_question: `Reliability round ${round} independent explorer action-item proposals`,
      open_tensions: [],
      capture_count: 5,
      last_activity_at: new Date().toISOString(),
    })
    .select('id, title')
    .single()
  if (!thread) throw new Error(`round ${round} thread failed`)

  const sid = await createSession(
    cookie,
    `Phase4 reliability r${round} ${stamp}`
  )
  const msgs = [
    `For reliability round ${round} independent explorer action-item proposals, I will message Alex on Slack today by 4pm.`,
    `For reliability round ${round} independent explorer action-item proposals, I will update the shared spreadsheet tomorrow at noon.`,
    `For reliability round ${round} independent explorer action-item proposals, I will record a Loom walkthrough on Friday morning.`,
  ]
  const results: Array<{
    msg: string
    proposal: { content: string; proposed_at_turn: number } | null
  }> = []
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

  return {
    round,
    sessionId: sid,
    threadId: thread.id,
    results,
    proposedCount: results.filter((r) => r.proposal).length,
    pass: results.every((r) => r.proposal != null),
  }
}

async function main() {
  mkdirSync(OUT, { recursive: true })
  const cookie = await auth()
  const rounds = []
  for (let r = 1; r <= ROUNDS; r++) {
    console.log(`\n=== reliability round ${r}/${ROUNDS} ===`)
    const result = await runRound(cookie, r)
    rounds.push(result)
    console.log(
      JSON.stringify(
        {
          round: r,
          proposedCount: result.proposedCount,
          pass: result.pass,
          sessionId: result.sessionId,
        },
        null,
        2
      )
    )
  }

  const allPass = rounds.every((r) => r.pass)
  const evidence = {
    rootCause:
      'NOT token truncation. Turn 1 of three-shot retest hit verification_regenerate with short outputs (147→157 tokens) and no truncation log. Buffer/regenerate path assigned fullText=cleanText, which strips <state_delta> before Phase 4 parse — so action_item_proposal was dropped even though ACTION ITEM PROPOSAL remained in systemPromptParts on regenerate. Fix: retain rawText through buffer/regenerate; enqueue cleanText to client only.',
    fix: 'BufferedGenerationResult.rawText + appendVisibleNotesPreservingStateDelta; client enqueue uses parseStateDelta(fullText).cleanText',
    rounds,
    allPass,
    totalProposed: rounds.reduce((n, r) => n + r.proposedCount, 0),
    totalTurns: rounds.length * 3,
  }
  writeFileSync(
    join(OUT, 'phase4-reliability-after-regenerate-fix.json'),
    JSON.stringify(evidence, null, 2)
  )
  console.log('\n=== SUMMARY ===')
  console.log(JSON.stringify({ allPass, rounds: rounds.map((r) => ({ round: r.round, proposedCount: r.proposedCount, pass: r.pass })) }, null, 2))
  if (!allPass) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
