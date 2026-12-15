/**
 * Phase 5d verification: global pipeline processing indicator.
 * Dedicated tst user only.
 *
 *   PHASE5_E2E_BASE_URL=http://localhost:3001 npx tsx scripts/phase5d-processing-verify.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { chromium } from 'playwright'

config({ path: '.env.local' })

const BASE_URL = process.env.PHASE5_E2E_BASE_URL ?? 'http://localhost:3001'
const CAPTURE = `Phase 5d global thinking probe ${Date.now()}: a bakery CSA is a weekly commitment, not a one-off grocery run.`

type Cookie = { name: string; value: string }

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}

async function authCookies(userId: string): Promise<Cookie[]> {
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
      setAll: cookiesToSet => {
        for (const c of cookiesToSet) {
          const i = jar.findIndex(x => x.name === c.name)
          if (!c.value) {
            if (i >= 0) jar.splice(i, 1)
          } else if (i >= 0) {
            jar[i] = { name: c.name, value: c.value }
          } else {
            jar.push({ name: c.name, value: c.value })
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
  return jar
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

async function processingCount(page: import('playwright').Page): Promise<number> {
  return page.evaluate(() => {
    const btn = document.querySelector('[aria-label="Pipeline processing"]')
    if (!btn) return -1
    const badge = [...btn.querySelectorAll('div')].find(el => {
      const t = (el.textContent || '').trim()
      return t === '9+' || /^\d+$/.test(t)
    })
    if (!badge) return 0
    const t = (badge.textContent || '').trim()
    if (t === '9+') return 9
    return Number(t)
  })
}

async function sessionReviewCount(page: import('playwright').Page): Promise<number> {
  return page.evaluate(() => {
    const btn = document.querySelector('[aria-label^="Session review"]')
    if (!btn) return -1
    const badge = [...btn.querySelectorAll('div')].find(el => {
      const t = (el.textContent || '').trim()
      return t === '9+' || /^\d+$/.test(t)
    })
    if (!badge) return 0
    const t = (badge.textContent || '').trim()
    if (t === '9+') return 9
    return Number(t)
  })
}

async function seedPendingReview(
  sb: ReturnType<typeof admin>,
  userId: string
) {
  const idea = await sb
    .from('ideas')
    .insert({
      user_id: userId,
      raw_content: 'Phase 5d pending review seed',
      status: 'tagged',
      persist_decision: 'mint',
    })
    .select('id')
    .single()
  if (idea.error || !idea.data) throw new Error(idea.error?.message ?? 'seed idea')

  const session = await sb
    .from('exploration_sessions')
    .insert({
      user_id: userId,
      idea_id: idea.data.id,
      entry_angle: 'Phase 5d dual-badge session review',
      entry_type: 'question',
      status: 'completed',
      turn_count: 1,
      ended_at: new Date().toISOString(),
      extraction_output: {
        session_thesis: 'You named the CSA as a weekly commitment.',
        new_ideas: [],
        position_updates: [],
        resolved_contradictions: [],
        strengthened_edges: [],
        thinker_pattern_notes: [],
      },
      session_summary: 'You named the CSA as a weekly commitment.',
    })
    .select('id')
    .single()
  if (session.error || !session.data) throw new Error(session.error?.message ?? 'seed session')
}

async function main() {
  const sb = admin()
  const email = `tst-phase5d-${Date.now()}@aevron.test`
  const { data: created, error: createErr } = await sb.auth.admin.createUser({
    email,
    password: `Tst5d-${Date.now()}!aevron`,
    email_confirm: true,
  })
  if (createErr || !created.user) throw new Error(createErr?.message ?? 'createUser')
  const userId = created.user.id
  await sb.from('user_profiles').insert({
    user_id: userId,
    onboarding_completed: true,
    display_name: 'Tst',
  })
  await seedPendingReview(sb, userId)

  const jar = await authCookies(userId)
  const browser = await chromium.launch({
    headless: true,
    channel: 'chrome',
    args: ['--disable-gpu'],
  })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.addCookies(
    jar.map(c => ({
      name: c.name,
      value: c.value,
      domain: new URL(BASE_URL).hostname,
      path: '/',
    }))
  )
  const page = await context.newPage()

  try {
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await page.getByRole('button', { name: 'Pipeline processing' }).waitFor({ timeout: 20_000 })
    await page.getByRole('button', { name: /Session review/ }).waitFor({ timeout: 5_000 })

    const skip = page.getByRole('button', { name: /Skip/ })
    if (await skip.first().isVisible().catch(() => false)) {
      await skip.first().click()
    }

    await page.waitForFunction(
      () => {
        const btn = document.querySelector('[aria-label^="Session review"]')
        const badge = btn && [...btn.querySelectorAll('div')].some(el => /^\d/.test((el.textContent || '').trim()))
        return Boolean(badge)
      },
      undefined,
      { timeout: 20_000 }
    )
    assert((await processingCount(page)) === 0, 'expected empty processing badge at start')
    assert((await sessionReviewCount(page)) >= 1, 'seeded session review should already be pending')
    console.log('PASS distinct triggers; session review pending, processing empty')

    const box = page.getByPlaceholder(/Drop a raw thought/)
    await box.waitFor({ timeout: 20_000 })
    await box.fill(CAPTURE)
    await page.locator('button.capture-submit').click()

    await page.waitForFunction(
      () => {
        const btn = document.querySelector('[aria-label="Pipeline processing"]')
        return [...(btn?.querySelectorAll('div') ?? [])].some(el => {
          const t = (el.textContent || '').trim()
          return t === '9+' || /^\d+$/.test(t)
        })
      },
      undefined,
      { timeout: 45_000 }
    )
    assert((await processingCount(page)) >= 1, 'mint did not show in-flight badge')
    const dashThinking = await page.getByText(/AEVRON is thinking/).count()
    const reviewDuringFlight = await sessionReviewCount(page)
    assert(reviewDuringFlight >= 1, 'session review must stay pending while pipeline is in flight')
    console.log(
      `PASS mint shows global badge (dashboard pulse=${dashThinking > 0}, review=${reviewDuringFlight})`
    )

    await page.screenshot({ path: '/tmp/phase5d-dashboard-both-pending.png' })

    await page.getByRole('link', { name: 'Threads' }).click()
    await page.waitForURL(/\/threads/, { timeout: 20_000 })
    await page.getByRole('button', { name: 'Pipeline processing' }).waitFor({ timeout: 10_000 })
    const onThreads = await processingCount(page)
    assert(onThreads >= 1, `indicator vanished on threads, count=${onThreads}`)
    await page.getByRole('button', { name: 'Pipeline processing' }).click()
    await page.getByText(/bakery CSA|thinking on/i).first().waitFor({ timeout: 5_000 })
    const reviewStillThere = await page.getByRole('button', { name: /Session review/ }).count()
    assert(reviewStillThere === 1, 'Session review trigger missing beside processing')
    assert((await sessionReviewCount(page)) >= 1, 'session review badge missing on threads')
    await page.screenshot({ path: '/tmp/phase5d-threads-persisted.png' })
    console.log('PASS indicator persisted on /threads with distinct Session review sibling')

    await page.keyboard.press('Escape')
    await page.waitForFunction(
      () => {
        const btn = document.querySelector('[aria-label="Pipeline processing"]')
        const hasBadge = [...(btn?.querySelectorAll('div') ?? [])].some(el => {
          const t = (el.textContent || '').trim()
          return t === '9+' || /^\d+$/.test(t)
        })
        return !hasBadge
      },
      undefined,
      { timeout: 280_000 }
    )
    assert((await processingCount(page)) === 0, 'badge did not clear after processing')
    assert((await sessionReviewCount(page)) >= 1, 'clearing pipeline must not clear session review')
    await page.screenshot({ path: '/tmp/phase5d-threads-cleared.png' })
    console.log('PASS indicator cleared after pipeline completed; session review still pending')
    console.log('ALL PASS', { email })
  } finally {
    await browser.close()
    await sb.auth.admin.deleteUser(userId)
  }
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
