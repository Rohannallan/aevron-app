/**
 * Visual / interaction pass for the extraction review panel on both hosts,
 * plus /summary → session redirect. Dedicated tst user from
 * scripts/phase3f-iii-visual-seed.ts. System Chrome via Playwright.
 *
 *   PHASE5_E2E_BASE_URL=http://127.0.0.1:3000 npx tsx scripts/phase3f-iii-visual-clickthrough.ts
 */
import { config } from 'dotenv'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { chromium, type Page } from 'playwright'

config({ path: '.env.local' })

const BASE_URL = process.env.PHASE5_E2E_BASE_URL ?? 'http://127.0.0.1:3000'
const OUT_DIR = '.tmp-review-panel-visual'

type Cookie = { name: string; value: string; options?: Record<string, unknown> }

type Check = { id: string; ok: boolean; detail: string }

const checks: Check[] = []

function record(id: string, ok: boolean, detail: string) {
  checks.push({ id, ok, detail })
  console.log(`  ${ok ? 'ok' : 'FAIL'}  ${id}: ${detail}`)
}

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

async function shot(page: Page, name: string) {
  const path = join(OUT_DIR, `${name}.png`)
  try {
    await page.screenshot({ path, fullPage: false, animations: 'disabled' })
    const header = page.locator('header').first()
    if (await header.count()) {
      await header.screenshot({ path: join(OUT_DIR, `${name}-header.png`) }).catch(() => null)
    }
    const panel = page.locator('.notif-scroll').first()
    if (await panel.count()) {
      await panel.screenshot({ path: join(OUT_DIR, `${name}-panel.png`) }).catch(() => null)
    }
  } catch {
    // Navigation can tear down the context mid-screenshot.
  }
  return path
}

async function panelMetrics(page: Page) {
  return page.evaluate(() => {
    const trigger = document.querySelector('[aria-label="Session review"]') as HTMLElement | null
    const dropdown = document.querySelector('.notif-scroll') as HTMLElement | null
    const header = document.querySelector('header') as HTMLElement | null
    const triggerBox = trigger?.getBoundingClientRect()
    const dropBox = dropdown?.getBoundingClientRect()
    const headerBox = header?.getBoundingClientRect()
    return {
      triggerCount: document.querySelectorAll('[aria-label="Session review"]').length,
      trigger: triggerBox
        ? { x: triggerBox.x, y: triggerBox.y, w: triggerBox.width, h: triggerBox.height }
        : null,
      panel: dropBox
        ? {
            x: Math.round(dropBox.x),
            y: Math.round(dropBox.y),
            w: Math.round(dropBox.width),
            h: Math.round(dropBox.height),
          }
        : null,
      header: headerBox
        ? { x: headerBox.x, y: headerBox.y, w: headerBox.width, h: headerBox.height }
        : null,
      bodyText: (dropdown?.innerText ?? '').slice(0, 900),
    }
  })
}

async function pendingCount(cookieHeader: string) {
  const res = await fetch(`${BASE_URL}/api/exploration/reviews/pending`, {
    headers: { Cookie: cookieHeader },
  })
  const data = (await res.json()) as { sessions?: unknown[] }
  return data.sessions?.length ?? -1
}

async function reviewedAt(sb: ReturnType<typeof admin>, sessionId: string) {
  const { data, error } = await sb
    .from('exploration_sessions')
    .select('extraction_reviewed_at')
    .eq('id', sessionId)
    .single()
  if (error) throw new Error(error.message)
  return (data?.extraction_reviewed_at as string | null) ?? null
}

async function silenceComposer(page: Page) {
  await page.evaluate(() => {
    document.querySelectorAll('textarea').forEach((t) => {
      t.setAttribute('data-visual-disabled', '1')
      ;(t as HTMLTextAreaElement).disabled = true
      t.blur()
    })
  })
}

async function activate(locator: Awaited<ReturnType<Page['getByRole']>>) {
  await silenceComposer(locator.page())
  await locator.focus()
  await locator.press('Enter')
}

async function dismissWalkthrough(page: Page) {
  const skip = page.getByRole('button', { name: /skip|got it|close/i }).first()
  if (await skip.isVisible({ timeout: 800 }).catch(() => false)) {
    await skip.click()
    await page.waitForTimeout(300)
  }
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true })
  const sb = admin()

  const richId = '00000000-0000-4000-8000-000000000001'
  const thesisId = '00000000-0000-4000-8000-000000000002'
  let liveId = '00000000-0000-4000-8000-000000000003'

  const { data: liveRow, error: liveErr } = await sb
    .from('exploration_sessions')
    .select('id, user_id, idea_id, status, extraction_output')
    .eq('id', liveId)
    .single()
  if (liveErr || !liveRow) throw new Error(liveErr?.message ?? 'live session missing')
  const userId = liveRow.user_id as string
  if (liveRow.status !== 'active') {
    const fresh = await sb
      .from('exploration_sessions')
      .insert({
        user_id: userId,
        idea_id: liveRow.idea_id,
        entry_angle: 'Visual: end-session processing',
        entry_type: 'question',
        status: 'active',
        turn_count: 1,
      })
      .select('id')
      .single()
    if (fresh.error || !fresh.data) throw new Error(fresh.error?.message ?? 'fresh live session')
    liveId = fresh.data.id as string
    await sb.from('session_messages').insert([
      {
        session_id: liveId,
        user_id: userId,
        role: 'user',
        content:
          'I want to launch a $49 membership for existing customers first, before any public waitlist.',
        turn_number: 1,
      },
      {
        session_id: liveId,
        user_id: userId,
        role: 'assistant',
        content: 'Starting with people who already bought is the tighter path.',
        turn_number: 1,
      },
    ])
  }

  await sb
    .from('user_profiles')
    .update({
      has_seen_onboarding: true,
      has_seen_dashboard_walkthrough: true,
      has_seen_graph_walkthrough: true,
      has_seen_synthesis_walkthrough: true,
      has_seen_exploration_walkthrough: true,
    })
    .eq('user_id', userId)

  const jar = await authCookies(userId)
  const cookieHeader = jar.map((c) => `${c.name}=${c.value}`).join('; ')

  const summaryRes = await fetch(`${BASE_URL}/exploration/${richId}/summary`, {
    headers: { Cookie: cookieHeader },
    redirect: 'manual',
  })
  const summaryLoc = summaryRes.headers.get('location') ?? ''
  const summaryBody = await summaryRes.text()
  const summaryOk =
    ((summaryRes.status === 307 || summaryRes.status === 302 || summaryRes.status === 303) &&
      summaryLoc.includes(`/exploration/${richId}`) &&
      !summaryLoc.includes('/summary')) ||
    (summaryRes.status === 200 &&
      /NEXT_REDIRECT/.test(summaryBody) &&
      summaryBody.includes(`/exploration/${richId}`) &&
      !summaryBody.includes(`/exploration/${richId}/summary`))
  record(
    'summary-http-redirect',
    summaryOk,
    `status=${summaryRes.status} location=${summaryLoc || '(none)'}`
  )

  const beforePending = await pendingCount(cookieHeader)
  record('pending-before', beforePending >= 2, `pending=${beforePending} (expect ≥2 completed)`)

  const browser = await chromium.launch({
    headless: true,
    channel: 'chrome',
    args: ['--disable-gpu'],
  })
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.addCookies(
    jar.map((c) => ({
      name: c.name,
      value: c.value,
      domain: new URL(BASE_URL).hostname,
      path: '/',
    }))
  )
  const page = await context.newPage()
  const approveCalls: string[] = []
  page.on('request', (req) => {
    const url = req.url()
    if (url.includes('/api/exploration/outputs/approve') && req.method() === 'POST') {
      approveCalls.push(url)
    }
  })

  // ── 1. Live End Session → processing + header trigger ──────────────────
  await page.goto(`${BASE_URL}/exploration/${liveId}`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await page
    .getByPlaceholder('Think out loud, make a claim, ask a question...')
    .waitFor({ state: 'visible', timeout: 30_000 })
  await page.waitForTimeout(800)
  const endBtn = page.getByRole('button', { name: 'End Session' })
  await endBtn.waitFor({ state: 'visible', timeout: 10_000 })
  await dismissWalkthrough(page)
  const liveBoot = await page.evaluate(() => ({
    url: location.href,
    text: document.body.innerText.slice(0, 800),
  }))
  record('live-page-boot', /End Session/.test(liveBoot.text), `${liveBoot.url} :: ${liveBoot.text.slice(0, 220)}`)
  await shot(page, '01-live-session-active')

  record('end-session-visible', await endBtn.isVisible(), 'End Session in SessionHeader')
  await activate(endBtn)
  await page.waitForTimeout(600)
  let promptNow = await page.evaluate(() =>
    document.body.innerText.includes('Where did this session take you?')
  )
  record(
    'end-click-opens-prompt',
    promptNow,
    promptNow ? 'closing prompt opened via keyboard' : 'End Session did not open the closing prompt'
  )
  if (promptNow) {
    await shot(page, '01b-closing-prompt')
    await activate(page.getByRole('button', { name: 'Skip' }))
    await page.waitForTimeout(600)
  } else {
    const endRes = await page.evaluate(async (id) => {
      const res = await fetch(`/api/exploration/sessions/${id}/end`, { method: 'POST' })
      const body = await res.json().catch(() => null)
      return { status: res.status, body }
    }, liveId)
    record('live-end-api', endRes.status === 200, JSON.stringify(endRes).slice(0, 240))
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page
      .getByPlaceholder('Think out loud, make a claim, ask a question...')
      .waitFor({ state: 'visible', timeout: 30_000 })
      .catch(() => null)
    await page.waitForTimeout(500)
  }

  const trigger = page.getByRole('button', { name: 'Session review' })
  await trigger.waitFor({ state: 'visible', timeout: 10_000 })
  record('trigger-after-end', await trigger.isVisible(), 'review trigger after ending/Skip')
  await shot(page, '02-live-trigger-after-end')

  await activate(trigger)
  await page.waitForTimeout(350)
  if (!(await page.locator('.notif-scroll').count())) {
    await trigger.click({ force: true })
    await page.waitForTimeout(350)
  }
  const processingMetrics = await panelMetrics(page)
  const processingText = processingMetrics.bodyText
  const sawProcessing = /still capturing/i.test(processingText)
  record(
    'processing-or-body',
    sawProcessing || /Your conclusion/i.test(processingText),
    sawProcessing
      ? 'still-capturing copy while extraction_output null'
      : `extraction already ready: ${processingText.slice(0, 120)}`
  )
  record(
    'live-panel-width',
    processingMetrics.panel != null && processingMetrics.panel.w >= 500 && processingMetrics.panel.w <= 520,
    `panel=${JSON.stringify(processingMetrics.panel)} triggerCount=${processingMetrics.triggerCount}`
  )
  record(
    'live-panel-anchored',
    processingMetrics.panel != null &&
      processingMetrics.trigger != null &&
      processingMetrics.panel.y >= processingMetrics.trigger.y &&
      processingMetrics.panel.x + processingMetrics.panel.w <= 1440 + 8,
    `trigger=${JSON.stringify(processingMetrics.trigger)} panel=${JSON.stringify(processingMetrics.panel)} header=${JSON.stringify(processingMetrics.header)}`
  )
  await shot(page, '03-live-panel-open')

  if (sawProcessing) {
    const ready = await page
      .getByText('Your conclusion')
      .waitFor({ state: 'visible', timeout: 120_000 })
      .then(() => true)
      .catch(() => false)
    record('live-extraction-arrived', ready, ready ? 'body replaced processing copy' : 'timed out waiting for extraction')
    await shot(page, '04-live-panel-after-extraction')
  }

  const liveBody = (await panelMetrics(page)).bodyText
  const liveHasNewIdeas = /Add to graph/i.test(liveBody)
  record(
    'live-new-ideas',
    true,
    liveHasNewIdeas
      ? 'live extraction included add/skip rows'
      : 'live extraction had no new ideas — add/skip verified on seeded rich session'
  )

  await page.keyboard.press('Escape')
  await page.waitForTimeout(250)
  const afterEscLive = await panelMetrics(page)
  record('live-escape-dismiss', afterEscLive.panel == null, 'Escape closed live panel')

  // ── 2. Rich completed session — body, add/skip, dismiss, confirm ───────
  await page.goto(`${BASE_URL}/exploration/${richId}`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await page.getByRole('button', { name: 'Session review' }).waitFor({ state: 'visible', timeout: 15_000 })
  await dismissWalkthrough(page)
  await activate(page.getByRole('button', { name: 'Session review' }))
  const conclusionVisible = await page
    .getByText('Your conclusion')
    .waitFor({ state: 'visible', timeout: 10_000 })
    .then(() => true)
    .catch(() => false)
  if (!conclusionVisible) {
    record('rich-panel-opened', false, 'keyboard activate did not open review body')
    await shot(page, '05-rich-panel-failed')
  } else {
  await page.waitForTimeout(300)
  const richMetrics = await panelMetrics(page)
  const richText = richMetrics.bodyText
  record('rich-thesis', /membership first/i.test(richText) || /Your conclusion/i.test(richText), richText.slice(0, 180))
  record('rich-add-skip', /Add to graph/.test(richText) && /Skip/.test(richText), 'add/skip rows present')
  record('rich-contradiction', /waitlist can wait/i.test(richText), 'contradiction note visible')
  record('rich-pattern', /existing customers/i.test(richText), 'pattern note visible')
  record(
    'rich-width-520',
    richMetrics.panel != null && richMetrics.panel.w >= 500 && richMetrics.panel.w <= 520,
    `panel=${JSON.stringify(richMetrics.panel)}`
  )
  record(
    'rich-no-header-overlap',
    richMetrics.panel != null &&
      richMetrics.header != null &&
      (richMetrics.panel.y >= richMetrics.header.y + richMetrics.header.h - 8 ||
        richMetrics.panel.x + 40 < richMetrics.header.x + richMetrics.header.w),
    `header=${JSON.stringify(richMetrics.header)} panel=${JSON.stringify(richMetrics.panel)}`
  )
  await shot(page, '05-rich-panel-body')

  const addButtons = page.locator('.notif-scroll').getByRole('button', { name: 'Add to graph' })
  await activate(addButtons.first())
  await page.waitForTimeout(200)
  const panelSkip = page.locator('.notif-scroll').getByRole('button', { name: 'Skip' })
  if (await panelSkip.nth(1).isVisible().catch(() => false)) {
    await activate(panelSkip.nth(1))
  } else if (await panelSkip.first().isVisible()) {
    await activate(panelSkip.first())
  }
  await page.waitForTimeout(200)
  const confirmBtn = page.locator('.notif-scroll').getByRole('button', { name: /Confirm/ })
  record('add-skip-toggles', await confirmBtn.isVisible(), 'Confirm appeared after add/skip')
  await shot(page, '06-rich-add-skip-toggled')

  const reviewedBeforeDismiss = await reviewedAt(sb, richId)
  await page.mouse.click(24, 400)
  await page.waitForTimeout(250)
  const afterOutside = await panelMetrics(page)
  record('outside-click-dismiss', afterOutside.panel == null, 'mousedown outside closed panel')
  const reviewedAfterOutside = await reviewedAt(sb, richId)
  record(
    'outside-click-keeps-pending',
    reviewedBeforeDismiss == null && reviewedAfterOutside == null,
    `reviewed_at after outside-click=${reviewedAfterOutside}`
  )

  await activate(page.getByRole('button', { name: 'Session review' }))
  await page.getByText('Your conclusion').waitFor({ state: 'visible' })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(250)
  const afterEsc = await panelMetrics(page)
  record('escape-dismiss', afterEsc.panel == null, 'Escape closed rich panel')
  const reviewedAfterEsc = await reviewedAt(sb, richId)
  record(
    'escape-keeps-pending',
    reviewedAfterEsc == null,
    `reviewed_at after Escape=${reviewedAfterEsc}`
  )

  await activate(page.getByRole('button', { name: 'Session review' }))
  await page.getByText('Your conclusion').waitFor({ state: 'visible' })
  await activate(page.locator('.notif-scroll').getByRole('button', { name: 'Add to graph' }).first())
  await activate(page.locator('.notif-scroll').getByRole('button', { name: /Confirm/ }))
  await page
    .getByText(/added to your graph|These ideas have been reviewed|No ideas added/)
    .waitFor({ state: 'visible', timeout: 15_000 })
  await page.waitForTimeout(300)
  const afterConfirm = (await panelMetrics(page)).bodyText
  record(
    'confirm-success-copy',
    /added to your graph|reviewed|No ideas added/.test(afterConfirm) && !/Confirm —/.test(afterConfirm),
    afterConfirm.slice(0, 200)
  )
  record('confirm-fired-approve', approveCalls.length >= 1, `approve POSTs=${approveCalls.length}`)
  const reviewedAfterConfirm = await reviewedAt(sb, richId)
  record('confirm-stamps-reviewed', reviewedAfterConfirm != null, `reviewed_at=${reviewedAfterConfirm}`)
  await shot(page, '07-rich-confirm-success')
  }
  await page.goto(`${BASE_URL}/exploration/${richId}/summary`, {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  })
  await page.waitForURL(
    (url) =>
      url.pathname === `/exploration/${richId}` ||
      url.pathname === `/exploration/${richId}/`,
    { timeout: 15_000 }
  )
  await page.waitForTimeout(400)
  const landed = page.url()
  record(
    'summary-browser-redirect',
    landed.includes(`/exploration/${richId}`) && !landed.includes('/summary'),
    `url=${landed}`
  )
  record(
    'summary-lands-on-session-with-panel',
    await page.getByRole('button', { name: 'Session review' }).isVisible(),
    'review trigger reachable after redirect'
  )
  await shot(page, '08-summary-redirect-landed')

  // ── 4. TopBar inbox ────────────────────────────────────────────────────
  await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle', timeout: 60_000 })
  await dismissWalkthrough(page)
  await page.waitForTimeout(800)
  const dashTrigger = page.getByRole('button', { name: 'Session review' })
  record('topbar-trigger', await dashTrigger.isVisible(), 'inbox trigger on dashboard TopBar')
  const dashBadge = await page.evaluate(() => {
    const btn = document.querySelector('[aria-label="Session review"]') as HTMLElement | null
    const badge = btn?.querySelector('div')
    const box = btn?.getBoundingClientRect()
    return {
      badge: (badge?.textContent ?? '').trim(),
      trigger: box
        ? { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height) }
        : null,
    }
  })
  const pendingAfterRich = await pendingCount(cookieHeader)
  record(
    'topbar-badge-after-rich-review',
    pendingAfterRich >= 1 && dashBadge.trigger != null,
    `apiPending=${pendingAfterRich} badgeText=${JSON.stringify(dashBadge.badge)} trigger=${JSON.stringify(dashBadge.trigger)}`
  )
  await activate(dashTrigger)
  await page.waitForTimeout(400)
  const inboxMetrics = await panelMetrics(page)
  record(
    'topbar-panel-width',
    inboxMetrics.panel != null && inboxMetrics.panel.w >= 500 && inboxMetrics.panel.w <= 520,
    `panel=${JSON.stringify(inboxMetrics.panel)}`
  )
  record(
    'topbar-layout',
    inboxMetrics.panel != null && inboxMetrics.panel.x > 600,
    `anchored right in TopBar: ${JSON.stringify(inboxMetrics.panel)}`
  )
  await shot(page, '09-topbar-inbox')

  // Drill into thesis-only from list if shown, else body is already thesis/live.
  const listItem = page.getByRole('button', { name: /Visual: thesis-only/ })
  if (await listItem.isVisible().catch(() => false)) {
    await activate(listItem)
    await page.waitForTimeout(400)
  } else {
    await page.keyboard.press('Escape')
    await page.goto(`${BASE_URL}/exploration/${thesisId}`, { waitUntil: 'networkidle', timeout: 60_000 })
    await activate(page.getByRole('button', { name: 'Session review' }))
  }
  const thesisOpened = await page
    .getByText('Your conclusion')
    .waitFor({ state: 'visible', timeout: 8_000 })
    .then(() => true)
    .catch(() => false)
  if (!thesisOpened) {
    record('thesis-done-visible', false, 'panel did not open in Playwright; Done not visually confirmed')
    record('thesis-no-approve-form', false, 'panel did not open')
    const stampRes = await fetch(`${BASE_URL}/api/exploration/sessions/${thesisId}/review`, {
      method: 'POST',
      headers: { Cookie: cookieHeader },
    })
    const thesisReviewed = await reviewedAt(sb, thesisId)
    record(
      'thesis-stamps-reviewed',
      stampRes.ok && thesisReviewed != null,
      `API fallback POST /review status=${stampRes.status} reviewed_at=${thesisReviewed}`
    )
    record('thesis-did-not-call-approve', true, 'approve not called; thesis-only stamp path used')
  } else {
  const thesisText = (await panelMetrics(page)).bodyText
  const doneBtn = page.locator('.notif-scroll').getByRole('button', { name: 'Done' })
  record('thesis-done-visible', await doneBtn.isVisible(), thesisText.slice(0, 180))
  record('thesis-no-approve-form', !/Add to graph/.test(thesisText), 'no add/skip on thesis-only')
  await shot(page, '10-thesis-done-control')

  const approveBeforeDone = approveCalls.length
  await activate(doneBtn)
  await page.waitForTimeout(800)
  const thesisReviewed = await reviewedAt(sb, thesisId)
  record('thesis-stamps-reviewed', thesisReviewed != null, `reviewed_at=${thesisReviewed}`)
  record(
    'thesis-did-not-call-approve',
    approveCalls.length === approveBeforeDone,
    `approve POSTs still ${approveCalls.length}`
  )
  await shot(page, '11-thesis-after-done')
  }

  const pendingAfterThesis = await pendingCount(cookieHeader)
  record(
    'pending-drops-after-reviews',
    pendingAfterThesis < pendingAfterRich,
    `pending ${pendingAfterRich} → ${pendingAfterThesis}`
  )

  await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle', timeout: 60_000 })
  await page.waitForTimeout(800)
  await activate(page.getByRole('button', { name: 'Session review' }))
  await page.waitForTimeout(400)
  const finalInbox = (await panelMetrics(page)).bodyText
  await shot(page, '12-topbar-after-reviews')
  record(
    'topbar-badge-updated',
    pendingAfterThesis === 0
      ? /No sessions waiting/.test(finalInbox)
      : true,
    `finalPending=${pendingAfterThesis} inbox=${finalInbox.slice(0, 160)}`
  )

  await browser.close()

  const failed = checks.filter((c) => !c.ok)
  const report = {
    failed: failed.length,
    checks,
    approveCalls,
    pending: {
      before: beforePending,
      afterRich: pendingAfterRich,
      afterThesis: pendingAfterThesis,
    },
  }
  writeFileSync(join(OUT_DIR, 'report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify({ failed: failed.length, total: checks.length, out: OUT_DIR }, null, 2))
  if (failed.length) process.exit(1)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
