/**
 * Capture thread-detail target_date UI before/after Phase 3 removal.
 *   PHASE5_E2E_BASE_URL=http://127.0.0.1:3017 npx tsx scripts/phase3-target-date-screenshot.ts before|after
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

config({ path: '.env.local' })

const USER_ID = (process.env.E2E_USER_ID ?? '')
const OUT_DIR = '.tmp-phase3-pm-corrections-evidence'
const BASE_URL = process.env.PHASE5_E2E_BASE_URL ?? 'http://localhost:3017'
const mode = (process.argv[2] === 'after' ? 'after' : 'before') as
  | 'before'
  | 'after'

type Cookie = { name: string; value: string; options?: Record<string, unknown> }

function service() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

async function authCookies(): Promise<Cookie[]> {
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
  return jar
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true })
  const sb = service()
  const { data: thread, error } = await sb
    .from('threads')
    .insert({
      user_id: USER_ID,
      title: `Phase3 target_date UI ${mode} ${Date.now()}`,
      status: 'active',
      priority: 'normal',
      declared: true,
      declared_at: new Date().toISOString(),
      target_date: '2026-09-01',
      live_question: 'Screenshot probe',
      capture_count: 1,
      last_activity_at: new Date().toISOString(),
    })
    .select('id')
    .single()
  if (error || !thread) throw new Error(`insert: ${error?.message}`)

  const cookies = await authCookies()
  const browser = await chromium.launch({
    headless: true,
    channel: 'chrome',
  })
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
  })
  const host = new URL(BASE_URL).hostname
  await context.addCookies(
    cookies.map((c) => ({
      name: c.name,
      value: c.value,
      domain: host,
      path: '/',
    }))
  )
  const page = await context.newPage()
  await page.goto(`${BASE_URL}/threads?thread=${thread.id}`, {
    waitUntil: 'networkidle',
    timeout: 60000,
  })
  await page.waitForTimeout(1500)

  const targetDateInputs = await page.getByLabel('Target date').count()
  const targetDateLabels = await page
    .getByText('Target date', { exact: true })
    .count()
  const file =
    mode === 'before'
      ? '01-target-date-ui-BEFORE.png'
      : '02-target-date-ui-AFTER.png'
  await page.screenshot({ path: join(OUT_DIR, file), fullPage: false })

  const meta = {
    mode,
    threadId: thread.id,
    targetDateInputCount: targetDateInputs,
    targetDateLabelCount: targetDateLabels,
    screenshot: join(OUT_DIR, file),
    url: page.url(),
  }
  writeFileSync(
    join(OUT_DIR, `target-date-ui-${mode}.json`),
    JSON.stringify(meta, null, 2)
  )
  console.log(JSON.stringify(meta, null, 2))
  await browser.close()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
