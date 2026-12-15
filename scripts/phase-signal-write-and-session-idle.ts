/**
 * Signal developments write-shape + Explorer §6.1 idle session-end proposal.
 * Dedicated tst-* user only. No production thinkers.
 *
 *   PHASE5_E2E_BASE_URL=http://localhost:3001 npx tsx scripts/phase-signal-write-and-session-idle.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium, type Page } from 'playwright'
import {
  mapSignalOutputToDevelopmentColumns,
  runSignal,
  type SignalOutput,
} from '../app/agents/signal'
import { createManualThread } from '../lib/threads/create'
import { rebuildThreadSpine } from '../lib/threads/spine'
import {
  SESSION_IDLE_ABANDON_MS,
  SESSION_IDLE_PROPOSE_MS,
} from '../lib/exploration/session-idle'

config({ path: '.env.local' })

const BASE_URL = process.env.PHASE5_E2E_BASE_URL ?? 'http://localhost:3001'
const OUT = '.tmp-signal-idle-report.json'
const SHOT_DIR = '/tmp/signal-idle-verify'
const PROBE_PROPOSE_MS = 8_000
const PROBE_ABANDON_MS = 4_000

type Cookie = { name: string; value: string }
type Check = {
  id: string
  pass: boolean
  notes: string
  evidence?: Record<string, unknown>
}

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}

function dummyEmbedding(seed: number): string {
  const out: number[] = new Array(1536)
  for (let i = 0; i < 1536; i++) out[i] = Math.sin((seed + 1) * (i + 1) * 0.001)
  return `[${out.join(',')}]`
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

async function skipWalkthrough(page: Page) {
  const skip = page.getByRole('button', { name: /Skip/ })
  if (await skip.first().isVisible().catch(() => false)) {
    await skip.first().click()
  }
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function looksFlatAngles(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (!trimmed) return true
  return !trimmed.startsWith('{') && !trimmed.startsWith('[')
}

function sourceContracts(): Check[] {
  const signal = readFileSync('app/agents/signal.ts', 'utf8')
  const home = readFileSync(
    'app/(main)/threads/_components/ThreadsHomeClient.tsx',
    'utf8'
  )
  const header = readFileSync(
    'app/exploration/[sessionId]/_components/SessionHeader.tsx',
    'utf8'
  )
  const idle = readFileSync('lib/exploration/session-idle.ts', 'utf8')
  const hook = readFileSync('lib/exploration/use-session-idle-end.ts', 'utf8')
  const endRoute = readFileSync(
    'app/api/exploration/sessions/[id]/end/route.ts',
    'utf8'
  )
  return [
    {
      id: 'signal-no-nested-json-write',
      pass:
        signal.includes('mapSignalOutputToDevelopmentColumns') &&
        !signal.includes('JSON.stringify(anglesPayload)') &&
        !signal.includes('development_angles:') &&
        signal.includes('opening_paragraph: columns.opening_paragraph') &&
        signal.includes('questions_to_explore: columns.questions_to_explore'),
      notes: 'Signal writer maps to flat developments columns',
    },
    {
      id: 'thread-detail-unwrap-kept',
      pass:
        home.includes('asDevelopmentBlob') &&
        home.includes('JSON blob stuffed into suggested_angles (signal)') &&
        home.includes('visibleDevelopmentContent'),
      notes: 'thread-detail defensive unwrap remains for historical rows',
    },
    {
      id: 'idle-named-constants',
      pass:
        idle.includes('SESSION_IDLE_PROPOSE_MS = 5 * 60 * 1000') &&
        idle.includes('SESSION_IDLE_ABANDON_MS') &&
        idle.includes('client-side only') &&
        hook.includes('resolveSessionIdleProposeMs()') &&
        hook.includes('resolveSessionIdleAbandonMs()'),
      notes: 'idle thresholds are named constants; server sweep flagged as future',
    },
    {
      id: 'idle-reuses-closing-prompt-and-end',
      pass:
        header.includes('Where did this session take you?') &&
        header.includes("closingSource === 'idle'") &&
        header.includes('Keep going') &&
        header.includes('/end') &&
        header.includes('keepalive: true'),
      notes: 'idle reuses closing prompt; abandon/leave uses existing /end',
    },
    {
      id: 'end-route-still-nonblocking',
      pass:
        endRoute.includes('waitUntil') &&
        endRoute.includes("status: 'ending'"),
      notes: '3f-i /end path unchanged',
    },
  ]
}

async function main() {
  mkdirSync(SHOT_DIR, { recursive: true })
  const checks: Check[] = sourceContracts()
  const sb = admin()
  const stamp = Date.now()
  const email = `tst-signal-idle-${stamp}@aevron.test`
  const { data: created, error: createErr } = await sb.auth.admin.createUser({
    email,
    password: `TstSig-${stamp}!aevron`,
    email_confirm: true,
  })
  if (createErr || !created.user) throw new Error(createErr?.message ?? 'createUser')
  const userId = created.user.id
  await sb.from('user_profiles').insert({
    user_id: userId,
    onboarding_completed: true,
    display_name: 'TstSig',
  })

  try {
    const sample: SignalOutput = {
      pattern: 'You treat small lists as a reason to over-sequence.',
      implication: 'The launch plan is compensating for scarcity instead of using it.',
      blind_spot: 'What if the small list is the whole market that matters?',
      signal_type: 'reframes',
      reframes: [
        {
          idea_content: 'Keep the launch sequence tight.',
          reframe: 'Tight sequencing may be hiding that the list is already enough.',
          strength: 'strong',
        },
        {
          idea_content: 'Start with existing customers.',
          reframe: 'Existing customers are the sequence, not a prelude to a waitlist.',
          strength: 'moderate',
        },
        {
          idea_content: 'Public waitlist later.',
          reframe: 'The waitlist is optional once the first group has a reason to talk.',
          strength: 'weak',
        },
      ],
    }
    const mapped = mapSignalOutputToDevelopmentColumns(sample)
    checks.push({
      id: 'mapper-flat-shape',
      pass:
        mapped.opening_paragraph.includes('over-sequence') &&
        mapped.opening_paragraph.includes('scarcity') &&
        looksFlatAngles(mapped.suggested_angles) &&
        mapped.suggested_angles.split('\n\n').length === 3 &&
        mapped.questions_to_explore.length === 1 &&
        mapped.questions_to_explore[0] === sample.blind_spot,
      notes: 'mapper emits Developer-like columns',
      evidence: mapped,
    })

    const prior = await sb
      .from('ideas')
      .insert({
        user_id: userId,
        raw_content: `Signal prior ${stamp}: keep the launch sequence tight even if the list is small.`,
        status: 'tagged',
        persist_decision: 'mint',
        embedding: dummyEmbedding(1),
      })
      .select('id')
      .single()
    const signalIdea = await sb
      .from('ideas')
      .insert({
        user_id: userId,
        raw_content: `Signal observation ${stamp}: the waitlist is a delay tactic, not a channel.`,
        status: 'tagged',
        persist_decision: 'mint',
        embedding: dummyEmbedding(2),
      })
      .select('id')
      .single()
    if (!prior.data || !signalIdea.data) throw new Error('idea seed failed')
    const signalIdeaId = signalIdea.data.id as string

    let signalErr: string | null = null
    try {
      await runSignal(userId, signalIdeaId)
    } catch (err) {
      signalErr = err instanceof Error ? err.message : String(err)
    }

    const { data: liveDev } = await sb
      .from('developments')
      .select(
        'opening_paragraph, suggested_angles, questions_to_explore, triggered_by'
      )
      .eq('idea_id', signalIdeaId)
      .eq('triggered_by', 'signal')
      .order('generated_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    const liveAngles = liveDev?.suggested_angles
    checks.push({
      id: 'live-signal-flat-write',
      pass: Boolean(
        liveDev &&
          liveDev.triggered_by === 'signal' &&
          typeof liveDev.opening_paragraph === 'string' &&
          (liveDev.opening_paragraph as string).trim().length > 0 &&
          looksFlatAngles(liveAngles) &&
          !String(liveAngles).includes('development_angles') &&
          Array.isArray(liveDev.questions_to_explore)
      ),
      notes: liveDev
        ? `opening_len=${String(liveDev.opening_paragraph).length} angles_json=${String(liveAngles).trim().startsWith('{')}`
        : `no signal development row${signalErr ? ` (${signalErr})` : ''}`,
      evidence: liveDev ?? undefined,
    })

    const developerShape = await sb.from('developments').insert({
      idea_id: prior.data.id,
      opening_paragraph: 'Developer opening for contract comparison.',
      suggested_angles:
        'Angle one extends the frame.\n\nAngle two critiques it.\n\nAngle three finds a side door.',
      questions_to_explore: [
        'What would change if the list stayed small?',
        'Who is already waiting?',
        'What is the first conversation?',
        'What should not be sequenced?',
        'What would count as enough?',
      ],
      triggered_by: 'capture',
      version_number: 1,
      is_latest: false,
      generated_at: new Date().toISOString(),
    })
    const historical = await sb.from('developments').insert({
      idea_id: prior.data.id,
      suggested_angles: JSON.stringify({
        opening_paragraph: 'Legacy nested opening.',
        development_angles: [{ title: 'Old angle', description: 'nested' }],
        research_questions: ['Old question?'],
      }),
      triggered_by: 'signal',
      version_number: 2,
      is_latest: true,
      generated_at: new Date().toISOString(),
    })
    checks.push({
      id: 'historical-nested-row-still-insertable',
      pass: !historical.error,
      notes: historical.error?.message ?? 'old nested shape can still exist in DB',
    })
    checks.push({
      id: 'signal-matches-developer-column-types',
      pass: Boolean(
        liveDev &&
          !developerShape.error &&
          typeof liveDev.opening_paragraph === 'string' &&
          typeof liveDev.suggested_angles === 'string' &&
          looksFlatAngles(liveDev.suggested_angles) &&
          Array.isArray(liveDev.questions_to_explore)
      ),
      notes: 'Signal columns match Developer (text opening, blank-line angles, string[] questions)',
    })

    const thread = await createManualThread({
      supabase: sb,
      userId,
      title: `signal-shape ${stamp}`,
      ideaIds: [],
    })
    if (!thread.ok || !thread.threadId) throw new Error(thread.error ?? 'thread')
    const nowIso = new Date().toISOString()
    const mem = await sb.from('thread_memberships').insert([
      {
        user_id: userId,
        thread_id: thread.threadId,
        idea_id: signalIdeaId,
        position: 1,
        assignment_source: 'override',
        confirmed_by: 'explicit',
        confirmed_at: nowIso,
      },
      {
        user_id: userId,
        thread_id: thread.threadId,
        idea_id: prior.data.id,
        position: 2,
        assignment_source: 'override',
        confirmed_by: 'explicit',
        confirmed_at: nowIso,
      },
    ])
    if (mem.error) throw new Error(mem.error.message)
    const rebuilt = await rebuildThreadSpine(sb, userId, thread.threadId)
    if (!rebuilt.ok) throw new Error(rebuilt.error ?? 'rebuild spine')

    const ideaInsert = await sb
      .from('ideas')
      .insert({
        user_id: userId,
        raw_content: `Idle session idea ${stamp}: sequence the launch with people who already bought.`,
        status: 'tagged',
        persist_decision: 'mint',
      })
      .select('id')
      .single()
    const ideaId = ideaInsert.data!.id as string
    const sessionInsert = await sb
      .from('exploration_sessions')
      .insert({
        user_id: userId,
        idea_id: ideaId,
        entry_angle: `Idle ${stamp}: how should I sequence the launch?`,
        entry_type: 'question',
        status: 'active',
        turn_count: 1,
      })
      .select('id')
      .single()
    const sessionId = sessionInsert.data!.id as string
    await sb.from('session_messages').insert([
      {
        session_id: sessionId,
        user_id: userId,
        role: 'user',
        content: 'Start with existing customers.',
        turn_number: 1,
      },
      {
        session_id: sessionId,
        user_id: userId,
        role: 'assistant',
        content: 'That is the tighter path.',
        turn_number: 1,
      },
    ])

    const activeSession = await sb
      .from('exploration_sessions')
      .insert({
        user_id: userId,
        idea_id: ideaId,
        entry_angle: `Active ${stamp}: keep working`,
        entry_type: 'question',
        status: 'active',
        turn_count: 1,
      })
      .select('id')
      .single()
    const activeSessionId = activeSession.data!.id as string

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
    await context.addInitScript(
      ({ proposeMs, abandonMs }) => {
        ;(window as Window & {
          __AEVRON_SESSION_IDLE_PROPOSE_MS?: number
          __AEVRON_SESSION_IDLE_ABANDON_MS?: number
        }).__AEVRON_SESSION_IDLE_PROPOSE_MS = proposeMs
        ;(window as Window & {
          __AEVRON_SESSION_IDLE_ABANDON_MS?: number
        }).__AEVRON_SESSION_IDLE_ABANDON_MS = abandonMs
      },
      { proposeMs: PROBE_PROPOSE_MS, abandonMs: PROBE_ABANDON_MS }
    )
    const page = await context.newPage()

    try {
      const threadResponsePromise = page.waitForResponse(
        response =>
          response.url().includes(`/api/threads/${thread.threadId}`) &&
          response.request().method() === 'GET',
        { timeout: 30_000 }
      )
      await page.goto(`${BASE_URL}/threads?thread=${thread.threadId}`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      })
      await skipWalkthrough(page)
      const threadApi = await threadResponsePromise.catch(() => null)
      const threadApiOk = threadApi?.ok() ?? false
      const threadTitle = `signal-shape ${stamp}`
      const titleVisible = await page
        .getByText(threadTitle)
        .first()
        .isVisible({ timeout: 20_000 })
        .catch(() => false)
      if (!titleVisible) {
        const card = page.getByText(threadTitle)
        if (await card.count()) await card.first().click()
      }
      await page.getByText('Timeline').first().waitFor({ timeout: 20_000 }).catch(() => null)
      const pageText = await page.locator('main').innerText().catch(() => '')
      const openingSnippet =
        (liveDev?.opening_paragraph as string | undefined)?.slice(0, 40) ?? ''
      const openingVisible = openingSnippet
        ? await page
            .getByText(openingSnippet)
            .first()
            .isVisible({ timeout: 15_000 })
            .catch(() => false)
        : false
      const legacyOpeningVisible = await page
        .getByText('Legacy nested opening.')
        .first()
        .isVisible({ timeout: 8_000 })
        .catch(() => false)
      const legacyAngleVisible = await page
        .getByText('Old angle')
        .first()
        .isVisible()
        .catch(() => false)
      const nestedBlobVisible = await page.getByText('development_angles').count()
      checks.push({
        id: 'thread-detail-renders-new-signal-shape',
        pass: Boolean(liveDev?.opening_paragraph) && openingVisible && nestedBlobVisible === 0,
        notes: `openingVisible=${openingVisible} nestedBlobCount=${nestedBlobVisible} apiOk=${threadApiOk} titleVisible=${titleVisible}`,
        evidence: { pageText: pageText.slice(0, 800), apiStatus: threadApi?.status() ?? null },
      })
      checks.push({
        id: 'thread-detail-unwraps-historical-nested',
        pass: legacyOpeningVisible && legacyAngleVisible && nestedBlobVisible === 0,
        notes: `legacyOpening=${legacyOpeningVisible} legacyAngle=${legacyAngleVisible}`,
      })
      await page.screenshot({ path: `${SHOT_DIR}/01-thread-signal.png` })

      await page.goto(`${BASE_URL}/exploration/${sessionId}`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      })
      await skipWalkthrough(page)
      await page.getByRole('button', { name: /End Session/i }).waitFor({ timeout: 20_000 })
      const wiredPropose = await page.evaluate(
        () =>
          (window as Window & { __AEVRON_SESSION_IDLE_PROPOSE_MS?: number })
            .__AEVRON_SESSION_IDLE_PROPOSE_MS ?? null
      )
      checks.push({
        id: 'idle-probe-override-wired',
        pass: wiredPropose === PROBE_PROPOSE_MS,
        notes: `window override=${wiredPropose} production=${SESSION_IDLE_PROPOSE_MS}`,
      })
      const idlePrompt = page.locator('[data-closing-prompt][data-closing-source="idle"]')
      await idlePrompt.waitFor({ timeout: PROBE_PROPOSE_MS + 5_000 })
      const composerEnabled = await page.getByPlaceholder(/Think out loud/).isEnabled()
      checks.push({
        id: 'idle-proposes-closing-prompt',
        pass: (await idlePrompt.count()) === 1 && composerEnabled,
        notes: `composerEnabled=${composerEnabled}`,
      })
      await page.screenshot({ path: `${SHOT_DIR}/02-idle-prompt.png` })

      await page.getByRole('button', { name: 'Keep going' }).click()
      await idlePrompt.waitFor({ state: 'hidden', timeout: 10_000 })
      await page.getByPlaceholder(/Think out loud/).fill('I am still working on the sequence.')
      checks.push({
        id: 'idle-dismiss-resets-and-unblocks',
        pass: (await idlePrompt.count()) === 0,
        notes: 'Keep going hid the prompt; composer still usable',
      })

      await sleep(PROBE_PROPOSE_MS - 2_500)
      checks.push({
        id: 'idle-does-not-retrigger-immediately',
        pass: (await idlePrompt.count()) === 0,
        notes: 'activity reset the clock',
      })

      await idlePrompt.waitFor({ timeout: PROBE_PROPOSE_MS + 5_000 })
      await sleep(PROBE_ABANDON_MS + 2_000)
      let abandonedStatus: string | null = null
      for (let i = 0; i < 12; i++) {
        const { data: abandoned } = await sb
          .from('exploration_sessions')
          .select('status')
          .eq('id', sessionId)
          .maybeSingle()
        abandonedStatus = (abandoned?.status as string | undefined) ?? null
        if (abandonedStatus === 'ending' || abandonedStatus === 'completed') break
        await sleep(500)
      }
      const reviewVisible = await page
        .getByRole('button', { name: /Session review/i })
        .first()
        .isVisible()
        .catch(() => false)
      checks.push({
        id: 'idle-abandon-calls-end',
        pass:
          (abandonedStatus === 'ending' || abandonedStatus === 'completed') &&
          reviewVisible,
        notes: `status=${abandonedStatus} reviewVisible=${reviewVisible}`,
      })
      await page.screenshot({ path: `${SHOT_DIR}/03-abandoned.png` })

      await page.goto(`${BASE_URL}/exploration/${activeSessionId}`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      })
      await skipWalkthrough(page)
      await page.getByRole('button', { name: /End Session/i }).waitFor({ timeout: 20_000 })
      const composer = page.getByPlaceholder(/Think out loud/)
      for (let i = 0; i < 5; i++) {
        await sleep(2_000)
        await composer.click()
        await composer.pressSequentially('x', { delay: 20 })
      }
      const activePrompt = await page
        .locator('[data-closing-prompt][data-closing-source="idle"]')
        .count()
      const { data: stillActive } = await sb
        .from('exploration_sessions')
        .select('status')
        .eq('id', activeSessionId)
        .maybeSingle()
      checks.push({
        id: 'active-session-never-idles',
        pass: activePrompt === 0 && stillActive?.status === 'active',
        notes: `prompt=${activePrompt} status=${stillActive?.status}`,
      })
    } finally {
      await browser.close()
    }
  } finally {
    const report = {
      email,
      userId,
      generatedAt: new Date().toISOString(),
      proposeMs: SESSION_IDLE_PROPOSE_MS,
      abandonMs: SESSION_IDLE_ABANDON_MS,
      checks,
    }
    writeFileSync(OUT, JSON.stringify(report, null, 2))
    console.log('\n=== SIGNAL + IDLE CHECKS ===')
    for (const c of checks) {
      console.log(`${c.pass ? 'PASS' : 'FAIL'} ${c.id} — ${c.notes}`)
    }
    await sb.auth.admin.deleteUser(userId)
    console.log('wrote', OUT, 'deleted', email)
  }
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
