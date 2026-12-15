/**
 * Phase 3f-i — End Session is non-blocking; extraction completes independently.
 * Dedicated tst-* user only. No production thinkers.
 *
 *   PHASE5_E2E_BASE_URL=http://127.0.0.1:3000 npx tsx scripts/phase3f-i-end-session-nonblocking.ts
 */
import { config } from 'dotenv'
import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'

config({ path: '.env.local' })

const BASE_URL = process.env.PHASE5_E2E_BASE_URL ?? 'http://127.0.0.1:3000'

type Cookie = { name: string; value: string; options?: Record<string, unknown> }

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}

function sourceAsserts() {
  const endSrc = readFileSync('app/api/exploration/sessions/[id]/end/route.ts', 'utf8')
  assert(endSrc.includes("from '@vercel/functions'"), 'end route must import waitUntil')
  assert(/waitUntil\(/.test(endSrc), 'extraction must be scheduled with waitUntil')
  assert(endSrc.includes("status: 'ending'"), 'end route must write/return ending')
  assert(
    /update\(\{[\s\S]*status: 'ending'/.test(endSrc),
    'end route must persist status=ending before returning'
  )
  assert(
    !/await runExtraction[\s\S]{0,200}return NextResponse\.json\(response/.test(endSrc),
    'request path must not await runExtraction before returning'
  )
  assert(
    endSrc.includes('void maybeWriteExplorerLiveFromSessionEnd'),
    'session-end write must stay fire-and-forget like Tagger'
  )
  assert(!endSrc.includes('await maybeWriteExplorerLiveFromSessionEnd'), 'must not await explorer_live')

  const headerSrc = readFileSync(
    'app/exploration/[sessionId]/_components/SessionHeader.tsx',
    'utf8'
  )
  assert(headerSrc.includes('Where did this session take you?'), 'closing prompt must stay')
  assert(!headerSrc.includes("router.push"), 'must not force-navigate after /end')
  assert(!headerSrc.includes('sessionStorage.setItem'), 'must not stash extraction for summary redirect')
  assert(headerSrc.includes('/moved'), 'moved signal still fires after /end')

  const movedSrc = readFileSync('app/api/exploration/sessions/[id]/moved/route.ts', 'utf8')
  assert(
    movedSrc.includes("session.status !== 'ending'"),
    'moved must accept ending (smaller change than queue-until-completed)'
  )

  const typesSrc = readFileSync('app/agents/explorer-types.ts', 'utf8')
  assert(typesSrc.includes("'ending'"), 'SessionStatus must include ending')

  const summarySrc = readFileSync('app/exploration/[sessionId]/summary/page.tsx', 'utf8')
  const transcriptSrc = readFileSync('app/exploration/[sessionId]/transcript/page.tsx', 'utf8')
  assert(
    summarySrc.includes("redirect(`/exploration/${sessionId}`)"),
    'summary page must redirect to the live session'
  )
  assert(
    !summarySrc.includes('ExtractionSummaryCard'),
    'summary page must not render the old card'
  )
  assert(
    transcriptSrc.includes("session.status !== 'completed'"),
    'transcript gate must still require completed'
  )
  console.log('  source contracts: ok')
}

async function authCookieForUser(userId: string): Promise<string> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
  const service = admin()
  const { data: userData, error: userErr } = await service.auth.admin.getUserById(userId)
  if (userErr || !userData.user?.email) throw new Error(`getUserById: ${userErr?.message}`)
  const { data: linkData, error: linkErr } = await service.auth.admin.generateLink({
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

async function seedSession(
  sb: ReturnType<typeof admin>,
  userId: string,
  label: string
): Promise<{ sessionId: string; ideaId: string }> {
  const ideaInsert = await sb
    .from('ideas')
    .insert({
      user_id: userId,
      raw_content: `${label}: keep the launch sequence tight even if the list is small.`,
      status: 'tagged',
      persist_decision: 'mint',
    })
    .select('id')
    .single()
  if (ideaInsert.error || !ideaInsert.data) {
    throw new Error(ideaInsert.error?.message ?? 'idea insert failed')
  }
  const ideaId = ideaInsert.data.id as string

  const sessionInsert = await sb
    .from('exploration_sessions')
    .insert({
      user_id: userId,
      idea_id: ideaId,
      entry_angle: `${label}: how should I sequence the launch?`,
      entry_type: 'question',
      status: 'active',
      turn_count: 1,
    })
    .select('id')
    .single()
  if (sessionInsert.error || !sessionInsert.data) {
    throw new Error(sessionInsert.error?.message ?? 'session insert failed')
  }
  const sessionId = sessionInsert.data.id as string

  const msgs = await sb.from('session_messages').insert([
    {
      session_id: sessionId,
      user_id: userId,
      role: 'user',
      content: 'I think the sequence should start with existing customers, then a public waitlist.',
      turn_number: 1,
    },
    {
      session_id: sessionId,
      user_id: userId,
      role: 'assistant',
      content:
        'Starting with people who already bought is the tighter path. The waitlist can wait until that first group has a reason to talk.',
      turn_number: 1,
    },
  ])
  if (msgs.error) throw new Error(msgs.error.message)
  return { sessionId, ideaId }
}

async function sessionRow(sb: ReturnType<typeof admin>, sessionId: string) {
  const { data, error } = await sb
    .from('exploration_sessions')
    .select('id, status, ended_at, session_moved, session_summary, extraction_output')
    .eq('id', sessionId)
    .single()
  if (error || !data) throw new Error(error?.message ?? 'session missing')
  return data
}

async function pollUntilCompleted(
  sb: ReturnType<typeof admin>,
  sessionId: string,
  timeoutMs: number
) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const row = await sessionRow(sb, sessionId)
    if (row.status === 'completed') {
      return { row, waitedMs: Date.now() - start }
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  const row = await sessionRow(sb, sessionId)
  throw new Error(`timed out waiting for completed; last status=${row.status}`)
}

async function main() {
  sourceAsserts()

  const sb = admin()
  const { error: probeErr } = await sb
    .from('exploration_sessions')
    .select('status')
    .eq('status', 'ending')
    .limit(1)
  if (probeErr) {
    throw new Error(
      `BLOCKED: apply supabase/migrations/094_exploration_session_status_ending.sql (${probeErr.message})`
    )
  }

  const email = `tst-phase3f-i-${Date.now()}@aevron.test`
  const password = `Tst3fi-${Date.now()}!aevron`
  const { data: created, error: createErr } = await sb.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  if (createErr || !created.user) throw new Error(createErr?.message ?? 'createUser failed')
  const userId = created.user.id
  await sb.from('user_profiles').insert({
    user_id: userId,
    onboarding_completed: true,
    display_name: 'Tessa',
  })
  console.log('  user', email)

  const cookie = await authCookieForUser(userId)
  const primary = await seedSession(sb, userId, '3f-i primary')
  const walkAway = await seedSession(sb, userId, '3f-i walkaway')

  const endStarted = Date.now()
  const endRes = await fetch(`${BASE_URL}/api/exploration/sessions/${primary.sessionId}/end`, {
    method: 'POST',
    headers: { Cookie: cookie },
  })
  const endMs = Date.now() - endStarted
  const endBody = (await endRes.json().catch(() => null)) as {
    session_id?: string
    status?: string
    error?: string
    extraction?: unknown
  } | null
  console.log('  /end', endRes.status, `${endMs}ms`, endBody)
  assert(endRes.ok, `/end failed: ${endRes.status} ${endBody?.error ?? ''}`)
  assert(endBody?.status === 'ending', 'response status must be ending')
  assert(endBody?.extraction === undefined, '/end must not wait for extraction payload')
  assert(endMs < 3000, `/end must return quickly, took ${endMs}ms`)

  const immediately = await sessionRow(sb, primary.sessionId)
  assert(immediately.status === 'ending', `expected ending immediately, got ${immediately.status}`)
  assert(immediately.ended_at, 'ended_at must be set when ending')

  const endingSummary = await fetch(`${BASE_URL}/exploration/${primary.sessionId}/summary`, {
    headers: { Cookie: cookie },
    redirect: 'manual',
  })
  const endingLocation = endingSummary.headers.get('location') ?? ''
  const endingBody = await endingSummary.text()
  const endingRedirected =
    (endingSummary.status === 307 ||
      endingSummary.status === 302 ||
      endingSummary.status === 303) &&
    endingLocation.includes(`/exploration/${primary.sessionId}`) &&
    !endingLocation.includes('/summary')
  const endingRscRedirect =
    endingSummary.status === 200 &&
    /NEXT_REDIRECT/.test(endingBody) &&
    endingBody.includes(`/exploration/${primary.sessionId}`) &&
    !endingBody.includes(`/exploration/${primary.sessionId}/summary`)
  console.log('  summary while ending', endingSummary.status, endingLocation || '(no location)')
  assert(
    endingRedirected || endingRscRedirect,
    `summary must bounce while ending, got ${endingSummary.status} ${endingLocation} ${endingBody.slice(0, 180)}`
  )

  const movedStarted = Date.now()
  const movedRes = await fetch(`${BASE_URL}/api/exploration/sessions/${primary.sessionId}/moved`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ moved: 'yes' }),
  })
  const movedMs = Date.now() - movedStarted
  const movedBody = await movedRes.json().catch(() => null)
  console.log('  /moved', movedRes.status, `${movedMs}ms`, movedBody)
  assert(movedRes.ok, `/moved failed while status=${immediately.status}`)

  const afterMoved = await sessionRow(sb, primary.sessionId)
  assert(afterMoved.session_moved === 'yes', 'moved yes must attach during ending')

  const stillEnding = afterMoved.status === 'ending'
  const { row: completed, waitedMs } = await pollUntilCompleted(sb, primary.sessionId, 180_000)
  console.log('  extraction gap', `${waitedMs}ms`, 'stillEndingAfterMoved=', stillEnding)
  assert(completed.status === 'completed', 'background extraction must write completed')
  assert(waitedMs >= 200 || stillEnding, 'ending→completed must be an observable gap, not the same moment as /end')

  const summaryRes = await fetch(`${BASE_URL}/exploration/${primary.sessionId}/summary`, {
    headers: { Cookie: cookie },
    redirect: 'manual',
  })
  const summaryLocation = summaryRes.headers.get('location') ?? ''
  const summaryBody = await summaryRes.text()
  const summaryRedirected =
    (summaryRes.status === 307 ||
      summaryRes.status === 302 ||
      summaryRes.status === 303) &&
    summaryLocation.includes(`/exploration/${primary.sessionId}`) &&
    !summaryLocation.includes('/summary')
  const summaryRscRedirect =
    summaryRes.status === 200 &&
    /NEXT_REDIRECT/.test(summaryBody) &&
    summaryBody.includes(`/exploration/${primary.sessionId}`) &&
    !summaryBody.includes(`/exploration/${primary.sessionId}/summary`)
  console.log('  summary once completed', summaryRes.status, summaryLocation)
  assert(
    summaryRedirected || summaryRscRedirect,
    `deprecated /summary must redirect to the session, got ${summaryRes.status} ${summaryLocation}`
  )
  const transcriptRes = await fetch(`${BASE_URL}/exploration/${primary.sessionId}/transcript`, {
    headers: { Cookie: cookie },
    redirect: 'manual',
  })
  const transcriptLocation = transcriptRes.headers.get('location') ?? ''
  console.log('  transcript once completed', transcriptRes.status, transcriptLocation)
  assert(
    transcriptRes.status === 200,
    `transcript gate must allow completed sessions, got ${transcriptRes.status} ${transcriptLocation}`
  )

  const walkRes = await fetch(`${BASE_URL}/api/exploration/sessions/${walkAway.sessionId}/end`, {
    method: 'POST',
    headers: { Cookie: cookie },
  })
  assert(walkRes.ok, 'walk-away /end failed')
  const walkImmediate = await sessionRow(sb, walkAway.sessionId)
  assert(walkImmediate.status === 'ending', 'walk-away session must be ending after /end')
  const walkDone = await pollUntilCompleted(sb, walkAway.sessionId, 180_000)
  assert(walkDone.row.status === 'completed', 'extraction must finish after the caller walked away')

  const again = await fetch(`${BASE_URL}/api/exploration/sessions/${primary.sessionId}/end`, {
    method: 'POST',
    headers: { Cookie: cookie },
  })
  assert(again.status === 409, `completed /end should 409, got ${again.status}`)

  console.log('PASS phase 3f-i end session is non-blocking')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
