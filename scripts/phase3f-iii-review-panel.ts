/**
 * Phase 3f-iii — persistent extraction review panel.
 * Dedicated tst-* user only. No production thinkers.
 *
 *   PHASE5_E2E_BASE_URL=http://127.0.0.1:3000 npx tsx scripts/phase3f-iii-review-panel.ts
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
  const body = readFileSync('components/extraction-review/ExtractionReviewBody.tsx', 'utf8')
  assert(body.includes('Your conclusion'), 'review body must include thesis')
  assert(body.includes('Add to graph'), 'review body must include add')
  assert(body.includes('/api/exploration/outputs/approve'), 'review body must call approve')
  assert(!body.includes('sessionStorage'), 'review body must not use sessionStorage')
  assert(!body.includes('router.push'), 'review body must not navigate')
  assert(!body.includes('Session complete'), 'review body must not carry page chrome')
  assert(!body.includes('Return to dashboard'), 'review body must not carry page footer')

  const panel = readFileSync('components/extraction-review/ExtractionReviewPanel.tsx', 'utf8')
  assert(panel.includes('animations.dropdown'), 'panel must reuse bell dropdown animation')
  assert(panel.includes('mousedown'), 'panel must dismiss on outside click')
  assert(panel.includes("e.key === 'Escape'"), 'panel must dismiss on Escape')
  assert(panel.includes('520'), 'panel must be wider than the bell (520px)')

  const header = readFileSync(
    'app/exploration/[sessionId]/_components/SessionHeader.tsx',
    'utf8'
  )
  assert(header.includes('ExtractionReviewPanel'), 'SessionHeader must host the panel')
  assert(header.includes('Where did this session take you?'), 'closing prompt must stay')
  assert(!header.includes('router.push'), 'must not force-navigate after /end')

  const topbar = readFileSync('app/(main)/dashboard/_components/TopBar.tsx', 'utf8')
  assert(topbar.includes('ExtractionReviewInbox'), 'TopBar must host the inbox')
  assert(topbar.includes('topbar-notifications-dropdown'), 'bell implementation must stay')

  const card = readFileSync(
    'app/exploration/[sessionId]/summary/_components/ExtractionSummaryCard.tsx',
    'utf8'
  )
  assert(card.includes('sessionStorage'), 'summary card file left in place, unlinked')
  const summaryPage = readFileSync('app/exploration/[sessionId]/summary/page.tsx', 'utf8')
  assert(
    summaryPage.includes("redirect(`/exploration/${sessionId}`)"),
    'summary page must redirect to the session'
  )

  const approve = readFileSync('app/api/exploration/outputs/approve/route.ts', 'utf8')
  assert(approve.includes('approved_ideas'), 'approve contract unchanged')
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
): Promise<string> {
  const ideaInsert = await sb
    .from('ideas')
    .insert({
      user_id: userId,
      raw_content: `${label}: keep the sequence tight.`,
      status: 'tagged',
      persist_decision: 'mint',
    })
    .select('id')
    .single()
  if (ideaInsert.error || !ideaInsert.data) {
    throw new Error(ideaInsert.error?.message ?? 'idea insert failed')
  }

  const sessionInsert = await sb
    .from('exploration_sessions')
    .insert({
      user_id: userId,
      idea_id: ideaInsert.data.id,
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
      content: `${label} — start with people who already bought.`,
      turn_number: 1,
    },
    {
      session_id: sessionId,
      user_id: userId,
      role: 'assistant',
      content: 'Starting with existing customers is the tighter path.',
      turn_number: 1,
    },
  ])
  if (msgs.error) throw new Error(msgs.error.message)
  return sessionId
}

async function endSession(cookie: string, sessionId: string) {
  const res = await fetch(`${BASE_URL}/api/exploration/sessions/${sessionId}/end`, {
    method: 'POST',
    headers: { Cookie: cookie },
  })
  const body = await res.json().catch(() => null)
  assert(res.ok, `/end failed ${res.status}`)
  assert(body?.status === 'ending', 'end must return ending')
}

async function pollExtraction(
  cookie: string,
  sessionId: string,
  timeoutMs: number
): Promise<{ extraction: unknown; reviewed_at: string | null; waitedMs: number }> {
  const start = Date.now()
  let last: { extraction: unknown; reviewed_at: string | null } = {
    extraction: null,
    reviewed_at: null,
  }
  while (Date.now() - start < timeoutMs) {
    const res = await fetch(`${BASE_URL}/api/exploration/sessions/${sessionId}/extraction`, {
      headers: { Cookie: cookie },
    })
    assert(res.ok, `extraction GET ${res.status}`)
    last = (await res.json()) as { extraction: unknown; reviewed_at: string | null }
    if (last.extraction != null) {
      return { ...last, waitedMs: Date.now() - start }
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error('timed out waiting for extraction_output')
}

async function pending(cookie: string) {
  const res = await fetch(`${BASE_URL}/api/exploration/reviews/pending`, {
    headers: { Cookie: cookie },
  })
  assert(res.ok, `pending GET ${res.status}`)
  const data = (await res.json()) as { sessions: Array<{ id: string; ready: boolean }> }
  return data.sessions
}

async function uiCheck(cookieHeader: string, sessionId: string) {
  let chromium: typeof import('playwright').chromium
  try {
    ;({ chromium } = await import('playwright'))
  } catch {
    console.log('  ui: skip (playwright not importable)')
    return
  }

  const origin = new URL(BASE_URL)
  let browser
  try {
    browser = await chromium.launch({ headless: true })
  } catch (err) {
    console.log('  ui: skip (no chromium):', (err as Error).message.split('\n')[0])
    return
  }
  const context = await browser.newContext()
  await context.addCookies(
    cookieHeader.split('; ').map((pair) => {
      const eq = pair.indexOf('=')
      return {
        name: pair.slice(0, eq),
        value: pair.slice(eq + 1),
        domain: origin.hostname,
        path: '/',
      }
    })
  )
  const page = await context.newPage()

  await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'domcontentloaded', timeout: 30_000 })
  const inbox = page.getByRole('button', { name: 'Session review' })
  await inbox.waitFor({ timeout: 15_000 })
  await inbox.click()
  await page.getByText(/Your conclusion|Still capturing|Ready to review|Aevron is still capturing/i).first().waitFor({
    timeout: 15_000,
  })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
  const openPanel = page.getByText('Your conclusion')
  assert((await openPanel.count()) === 0, 'Escape must close the TopBar panel without reviewing')

  await page.goto(`${BASE_URL}/exploration/${sessionId}`, {
    waitUntil: 'domcontentloaded',
    timeout: 30_000,
  })
  const sessionTrigger = page.getByRole('button', { name: 'Session review' })
  await sessionTrigger.waitFor({ timeout: 15_000 })
  await sessionTrigger.click()
  await page.getByText(/Your conclusion|Aevron is still capturing/i).first().waitFor({
    timeout: 15_000,
  })

  await browser.close()
  console.log('  ui: TopBar inbox + SessionHeader panel ok')
}

async function main() {
  sourceAsserts()

  const sb = admin()
  const { error: colErr } = await sb
    .from('exploration_sessions')
    .select('extraction_reviewed_at')
    .limit(1)
  if (colErr) {
    throw new Error(
      `BLOCKED: apply supabase/migrations/095_extraction_reviewed_at.sql (${colErr.message})`
    )
  }

  const email = `tst-phase3f-iii-${Date.now()}@aevron.test`
  const { data: created, error: createErr } = await sb.auth.admin.createUser({
    email,
    password: `Tst3fiii-${Date.now()}!aevron`,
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
  const a = await seedSession(sb, userId, '3f-iii A')
  const b = await seedSession(sb, userId, '3f-iii B')

  await endSession(cookie, a)
  const firstExtract = await fetch(`${BASE_URL}/api/exploration/sessions/${a}/extraction`, {
    headers: { Cookie: cookie },
  })
  const firstBody = (await firstExtract.json()) as {
    extraction: unknown
    reviewed_at: string | null
  }
  console.log('  immediately after /end extraction=', firstBody.extraction == null ? 'null' : 'present')
  const afterA = await pollExtraction(cookie, a, 180_000)
  console.log('  session A extraction gap', `${afterA.waitedMs}ms`)
  assert(afterA.extraction != null, 'extraction must appear after processing')
  assert(afterA.reviewed_at == null, 'review stamp must not be set by extraction')

  await endSession(cookie, b)
  await pollExtraction(cookie, b, 180_000)

  const two = await pending(cookie)
  console.log('  pending after two ends', two.length, two.map((s) => s.id.slice(0, 8)))
  assert(two.length === 2, `expected 2 pending reviews, got ${two.length}`)
  assert(
    two.every((s) => s.ready),
    'both pending sessions should be ready after extraction'
  )

  const extractA = afterA.extraction as { new_ideas?: Array<{ content: string }> }
  const approved = (extractA.new_ideas ?? []).slice(0, 1).map((idea) => idea.content)
  const approveRes = await fetch(`${BASE_URL}/api/exploration/outputs/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ session_id: a, approved_ideas: approved }),
  })
  const approveBody = await approveRes.json().catch(() => null)
  console.log('  approve', approveRes.status, approveBody)
  assert(approveRes.ok, 'approve must succeed from the panel contract')

  const reviewRes = await fetch(`${BASE_URL}/api/exploration/sessions/${a}/review`, {
    method: 'POST',
    headers: { Cookie: cookie },
  })
  assert(reviewRes.ok, 'review stamp after confirm must succeed')

  const afterReview = await pending(cookie)
  assert(afterReview.length === 1, `expected 1 pending after confirm, got ${afterReview.length}`)
  assert(afterReview[0].id === b, 'the unreviewed session must remain pending')

  const stillB = await fetch(`${BASE_URL}/api/exploration/sessions/${b}/extraction`, {
    headers: { Cookie: cookie },
  })
  const stillBBody = (await stillB.json()) as { reviewed_at: string | null }
  assert(stillBBody.reviewed_at == null, 'dismiss/leave must not stamp the other session')

  await uiCheck(cookie, b)

  console.log('PASS phase 3f-iii review panel')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
