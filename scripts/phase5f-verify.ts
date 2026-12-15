/**
 * Phase 5f end-to-end verification. Dedicated tst-* user only.
 *
 *   PHASE5_E2E_BASE_URL=http://localhost:3001 npx tsx scripts/phase5f-verify.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium, type Page } from 'playwright'
import { insertNotification } from '../lib/notifications/insert'
import { insertScopedContradictionNotifications } from '../lib/notifications/contradictions'
import {
  notificationHref,
  notificationLabel,
  notificationTier,
} from '../lib/notifications/presentation'
import { createManualThread } from '../lib/threads/create'
import { setThreadPriority } from '../lib/threads/pm'
import {
  hydrateSessionPipelineFollowups,
  reconcileExplorerTurnsForIdea,
} from '../lib/exploration/pipeline-reconciliation'

config({ path: '.env.local' })

const BASE_URL = process.env.PHASE5_E2E_BASE_URL ?? 'http://localhost:3001'
const OUT = '.tmp-phase5f-verify-report.json'
const SHOT_DIR = '/tmp/phase5f-verify'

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

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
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

function bellButton(page: Page) {
  return page.locator('button.btn-icon-press').filter({
    has: page.locator('path[d^="M18 8"]'),
  })
}

async function openBell(page: Page) {
  const bell = bellButton(page)
  await bell.waitFor({ timeout: 20_000 })
  await bell.click()
  await page.getByText('Brain activity').waitFor({ timeout: 10_000 })
}

async function closeBell(page: Page) {
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
}

async function unreadSnapshot(
  sb: ReturnType<typeof admin>,
  userId: string
) {
  const { data, error } = await sb
    .from('notifications')
    .select('id, type, is_read, message')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  const rows = data ?? []
  return {
    total: rows.length,
    unread: rows.filter(r => r.is_read !== true).length,
    read: rows.filter(r => r.is_read === true).length,
    byId: Object.fromEntries(rows.map(r => [r.id as string, r.is_read === true])),
    rows,
  }
}

async function seedPendingReview(
  sb: ReturnType<typeof admin>,
  userId: string
) {
  const idea = await sb
    .from('ideas')
    .insert({
      user_id: userId,
      raw_content: 'Phase 5f pending review seed',
      status: 'tagged',
      persist_decision: 'mint',
    })
    .select('id')
    .single()
  if (idea.error || !idea.data) throw new Error(idea.error?.message ?? 'seed review idea')
  const session = await sb
    .from('exploration_sessions')
    .insert({
      user_id: userId,
      idea_id: idea.data.id,
      entry_angle: 'Phase 5f dual-inbox session review',
      entry_type: 'question',
      status: 'completed',
      turn_count: 1,
      ended_at: new Date().toISOString(),
      extraction_output: {
        session_thesis: 'You named a weekly commitment.',
        new_ideas: [],
        position_updates: [],
        resolved_contradictions: [],
        strengthened_edges: [],
        thinker_pattern_notes: [],
      },
      session_summary: 'You named a weekly commitment.',
    })
    .select('id')
    .single()
  if (session.error || !session.data) {
    throw new Error(session.error?.message ?? 'seed review session')
  }
}

async function main() {
  mkdirSync(SHOT_DIR, { recursive: true })
  const checks: Check[] = []
  const sb = admin()
  const stamp = Date.now()
  const email = `tst-phase5f-${stamp}@aevron.test`
  const { data: created, error: createErr } = await sb.auth.admin.createUser({
    email,
    password: `Tst5f-${stamp}!aevron`,
    email_confirm: true,
  })
  if (createErr || !created.user) throw new Error(createErr?.message ?? 'createUser')
  const userId = created.user.id
  await sb.from('user_profiles').insert({
    user_id: userId,
    onboarding_completed: true,
    display_name: 'Tst5f',
  })

  try {
    const bad = await sb.from('notifications').insert({
      user_id: userId,
      type: 'pattern',
      message: 'should reject',
    })
    checks.push({
      id: 'schema-reject-pattern',
      pass: Boolean(bad.error),
      notes: bad.error
        ? `rejected pattern: ${bad.error.message}`
        : 'FAIL: pattern insert succeeded',
    })

    const ideaA = await sb
      .from('ideas')
      .insert({
        user_id: userId,
        raw_content: `Phase 5f idea A ${stamp}: sourdough CSA is a weekly commitment.`,
        status: 'tagged',
        persist_decision: 'mint',
      })
      .select('id')
      .single()
    const ideaB = await sb
      .from('ideas')
      .insert({
        user_id: userId,
        raw_content: `Phase 5f idea B ${stamp}: a one-off grocery run is enough.`,
        status: 'tagged',
        persist_decision: 'mint',
      })
      .select('id')
      .single()
    const ideaC = await sb
      .from('ideas')
      .insert({
        user_id: userId,
        raw_content: `Phase 5f idea C ${stamp}: hire without a spec this week.`,
        status: 'tagged',
        persist_decision: 'mint',
      })
      .select('id')
      .single()
    assert(ideaA.data && ideaB.data && ideaC.data, 'ideas')
    const ideaAId = ideaA.data.id as string
    const ideaBId = ideaB.data.id as string
    const ideaCId = ideaC.data.id as string

    const threadA = await createManualThread({
      supabase: sb,
      userId,
      title: `5f thread A ${stamp}`,
      ideaIds: [],
    })
    const threadB = await createManualThread({
      supabase: sb,
      userId,
      title: `5f thread B ${stamp}`,
      ideaIds: [],
    })
    assert(threadA.ok && threadA.threadId, threadA.error ?? 'thread A')
    assert(threadB.ok && threadB.threadId, threadB.error ?? 'thread B')
    const threadAId = threadA.threadId!
    const threadBId = threadB.threadId!

    await sb.from('thread_memberships').insert([
      {
        user_id: userId,
        thread_id: threadAId,
        idea_id: ideaAId,
        position: 1,
        assignment_source: 'override',
        confirmed_by: 'explicit',
        confirmed_at: new Date().toISOString(),
      },
      {
        user_id: userId,
        thread_id: threadAId,
        idea_id: ideaBId,
        position: 2,
        assignment_source: 'override',
        confirmed_by: 'explicit',
        confirmed_at: new Date().toISOString(),
      },
      {
        user_id: userId,
        thread_id: threadBId,
        idea_id: ideaCId,
        position: 1,
        assignment_source: 'override',
        confirmed_by: 'explicit',
        confirmed_at: new Date().toISOString(),
      },
    ])

    const pm = await setThreadPriority({
      supabase: sb,
      userId,
      threadId: threadAId,
      priority: 'high',
    })
    assert(pm.ok, pm.error ?? 'set priority')

    await insertScopedContradictionNotifications(
      sb,
      userId,
      [
        {
          sourceIdeaId: ideaAId,
          targetIdeaId: ideaBId,
          reason: 'Weekly CSA vs one-off grocery run.',
        },
      ],
      new Set()
    )
    await insertScopedContradictionNotifications(
      sb,
      userId,
      [
        {
          sourceIdeaId: ideaAId,
          targetIdeaId: ideaCId,
          reason: 'CSA commitment vs hiring without a spec.',
        },
      ],
      new Set()
    )

    await insertNotification(sb, {
      userId,
      type: 'new_development',
      message: `${stamp} development ready — 3 angles`,
      ideaId: ideaAId,
      threadId: threadAId,
    })
    await insertNotification(sb, {
      userId,
      type: 'new_version',
      message: `${stamp} updated this idea (v2)`,
      ideaId: ideaBId,
      developmentId: null,
    })
    await insertNotification(sb, {
      userId,
      type: 'new_development',
      message: `${stamp} thought you set aside is back.`,
      ideaId: ideaCId,
      payload: { kind: 'reactivation' },
    })

    const liveSession = await sb
      .from('exploration_sessions')
      .insert({
        user_id: userId,
        idea_id: ideaAId,
        entry_angle: 'Help me think through the CSA',
        entry_type: 'question',
        status: 'active',
        turn_count: 1,
        state: {},
      })
      .select('id')
      .single()
    assert(liveSession.data, liveSession.error?.message ?? 'session')
    const sessionId = liveSession.data.id as string

    await insertNotification(sb, {
      userId,
      type: 'explorer_session',
      message: 'An Explorer session ended.',
      ideaId: ideaAId,
      sessionId,
      payload: { turn_count: 1 },
    })

    await sb.from('thread_cross_links').insert({
      user_id: userId,
      source_thread_id: threadAId,
      target_thread_id: threadBId,
      trigger_idea_id: ideaAId,
    })
    await insertNotification(sb, {
      userId,
      type: 'cross_thread',
      message: 'A new thread was linked to an existing thread.',
      ideaId: ideaAId,
      threadId: threadAId,
      payload: {
        kind: 'link',
        source_thread_id: threadAId,
        target_thread_id: threadBId,
      },
    })

    const reconIdea = await sb
      .from('ideas')
      .insert({
        user_id: userId,
        raw_content: `Phase 5f recon ${stamp}: launch a pickle CSA next to the bread route.`,
        status: 'tagged',
      })
      .select('id')
      .single()
    const retractIdea = await sb
      .from('ideas')
      .insert({
        user_id: userId,
        raw_content: `Phase 5f retract ${stamp}: I will hire three engineers immediately.`,
        status: 'tagged',
      })
      .select('id')
      .single()
    assert(reconIdea.data && retractIdea.data, 'recon ideas')

    const reconSession = await sb
      .from('exploration_sessions')
      .insert({
        user_id: userId,
        idea_id: reconIdea.data.id,
        entry_angle: 'pickle CSA first 90 days',
        entry_type: 'question',
        status: 'active',
        turn_count: 1,
        state: {},
      })
      .select('id')
      .single()
    const retractSession = await sb
      .from('exploration_sessions')
      .insert({
        user_id: userId,
        idea_id: retractIdea.data.id,
        entry_angle: 'hiring compensation',
        entry_type: 'question',
        status: 'active',
        turn_count: 1,
        state: {},
      })
      .select('id')
      .single()
    assert(reconSession.data && retractSession.data, 'fan-out sessions')

    await sb.from('explorer_turn_reconciliation').insert([
      {
        user_id: userId,
        idea_id: reconIdea.data.id,
        session_id: reconSession.data.id,
        turn_number: 1,
        grounding_outcome: 'tier0_only',
        position_bearing_precheck: 'skipped',
        status: 'awaiting',
      },
      {
        user_id: userId,
        idea_id: retractIdea.data.id,
        session_id: retractSession.data.id,
        turn_number: 1,
        grounding_outcome: 'tier0_only',
        position_bearing_precheck: 'no_match',
        status: 'awaiting',
      },
    ])

    await sb.from('knowledge_graph_edges').insert({
      user_id: userId,
      source_idea_id: reconIdea.data.id,
      target_idea_id: ideaAId,
      relationship_type: 'similar',
      strength_score: 0.82,
      origin: 'connector',
      contradiction: false,
      insight: 'The pickle CSA can share the bread drop route.',
      insight_score: 0.8,
    })

    await reconcileExplorerTurnsForIdea({
      supabase: sb,
      userId,
      ideaId: reconIdea.data.id as string,
      contradiction: false,
    })
    await reconcileExplorerTurnsForIdea({
      supabase: sb,
      userId,
      ideaId: retractIdea.data.id as string,
      contradiction: true,
      contradictionReason: 'Hiring immediately contradicts waiting for a spec.',
    })

    const reconRow = await sb
      .from('explorer_turn_reconciliation')
      .select('status, followup_kind, followup_body, session_id')
      .eq('idea_id', reconIdea.data.id)
      .single()
    const retractRow = await sb
      .from('explorer_turn_reconciliation')
      .select('status, followup_kind, followup_body, session_id')
      .eq('idea_id', retractIdea.data.id)
      .single()
    const reconSessionHydrated = await sb
      .from('exploration_sessions')
      .select('*')
      .eq('id', reconSession.data.id)
      .single()
    const retractSessionHydrated = await sb
      .from('exploration_sessions')
      .select('*')
      .eq('id', retractSession.data.id)
      .single()
    const reconHydrated = await hydrateSessionPipelineFollowups(
      sb,
      reconSessionHydrated.data as never
    )
    const retractHydrated = await hydrateSessionPipelineFollowups(
      sb,
      retractSessionHydrated.data as never
    )
    const reconFollowups = reconHydrated.state.pending_pipeline_followups ?? []
    const retractFollowups = retractHydrated.state.pending_pipeline_followups ?? []

    const { data: evoRows } = await sb
      .from('notifications')
      .select('id, type, idea_id, session_id, payload, message, is_read')
      .eq('user_id', userId)
      .eq('type', 'thought_evolution')
    const reconNotif = (evoRows ?? []).find(r => r.idea_id === reconIdea.data!.id)
    const retractNotif = (evoRows ?? []).find(r => r.idea_id === retractIdea.data!.id)

    checks.push({
      id: 'fanout-reconciliation',
      pass:
        reconRow.data?.status === 'resolved' &&
        reconRow.data?.followup_kind === 'reconciliation' &&
        reconFollowups.some(f => f.kind === 'reconciliation') &&
        reconNotif?.type === 'thought_evolution' &&
        (reconNotif.payload as { kind?: string } | null)?.kind === 'reconciliation',
      notes: `recon status=${reconRow.data?.status} kind=${reconRow.data?.followup_kind} followups=${reconFollowups.length} notif=${reconNotif?.id ?? 'none'} payload=${JSON.stringify(reconNotif?.payload ?? null)}`,
      evidence: {
        reconRow: reconRow.data,
        followups: reconFollowups,
        notification: reconNotif,
      },
    })
    checks.push({
      id: 'fanout-retraction',
      pass:
        retractRow.data?.status === 'resolved' &&
        retractRow.data?.followup_kind === 'retraction' &&
        retractFollowups.some(f => f.kind === 'retraction') &&
        retractNotif?.type === 'thought_evolution' &&
        (retractNotif.payload as { kind?: string } | null)?.kind === 'retraction',
      notes: `retract status=${retractRow.data?.status} kind=${retractRow.data?.followup_kind} followups=${retractFollowups.length} notif=${retractNotif?.id ?? 'none'} payload=${JSON.stringify(retractNotif?.payload ?? null)}`,
      evidence: {
        retractRow: retractRow.data,
        followups: retractFollowups,
        notification: retractNotif,
      },
    })
    checks.push({
      id: 'fanout-neither-suppresses',
      pass:
        reconFollowups.length > 0 &&
        retractFollowups.length > 0 &&
        Boolean(reconNotif) &&
        Boolean(retractNotif),
      notes: 'same-session followups and notifications rows both present',
    })

    const { data: allNotifs } = await sb
      .from('notifications')
      .select('id, type, idea_id, thread_id, session_id, payload, message, is_read')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
    const typesPresent = new Set((allNotifs ?? []).map(n => n.type as string))
    const expectedTypes = [
      'new_development',
      'new_version',
      'contradiction',
      'cross_thread',
      'thought_evolution',
      'thread_formation',
      'thread_pm_update',
      'explorer_session',
    ]
    checks.push({
      id: 'writers-all-types',
      pass: expectedTypes.every(t => typesPresent.has(t)),
      notes: `present=${[...typesPresent].sort().join(',')} missing=${expectedTypes.filter(t => !typesPresent.has(t)).join(',') || 'none'}`,
      evidence: {
        rows: (allNotifs ?? []).map(n => ({
          id: n.id,
          type: n.type,
          thread_id: n.thread_id,
          session_id: n.session_id,
          payload: n.payload,
          message: n.message,
          is_read: n.is_read,
        })),
      },
    })

    const inThread = (allNotifs ?? []).find(
      n =>
        n.type === 'contradiction' &&
        (n.payload as { source_thread_id?: string; target_thread_id?: string } | null)
          ?.source_thread_id ===
          (n.payload as { target_thread_id?: string } | null)?.target_thread_id
    )
    const crossContradict = (allNotifs ?? []).find(
      n =>
        n.type === 'cross_thread' &&
        (n.payload as { kind?: string } | null)?.kind === 'contradiction'
    )
    checks.push({
      id: 'writer-in-thread-contradiction',
      pass: Boolean(inThread),
      notes: inThread
        ? `id=${inThread.id} payload=${JSON.stringify(inThread.payload)}`
        : 'no in-thread contradiction row',
      evidence: { inThread },
    })
    checks.push({
      id: 'writer-cross-thread-contradiction',
      pass: Boolean(crossContradict),
      notes: crossContradict
        ? `id=${crossContradict.id} payload=${JSON.stringify(crossContradict.payload)}`
        : 'no cross_thread contradiction row',
      evidence: { crossContradict },
    })
    const reactivation = (allNotifs ?? []).find(
      n =>
        n.type === 'new_development' &&
        (n.payload as { kind?: string } | null)?.kind === 'reactivation'
    )
    checks.push({
      id: 'reactivation-folded-new-development',
      pass: Boolean(reactivation),
      notes: reactivation
        ? `id=${reactivation.id} type=${reactivation.type} payload=${JSON.stringify(reactivation.payload)}`
        : 'reactivation fold missing',
      evidence: { reactivation },
    })

    const oldShapeDev = await sb.from('notifications').insert({
      user_id: userId,
      type: 'new_development',
      idea_id: ideaAId,
      message: `${stamp} regression old-shape development`,
    })
    const oldShapeVer = await sb.from('notifications').insert({
      user_id: userId,
      type: 'new_version',
      idea_id: ideaBId,
      message: `${stamp} regression old-shape version`,
    })
    const oldShapeContra = await sb.from('notifications').insert({
      user_id: userId,
      type: 'contradiction',
      idea_id: ideaAId,
      message: `${stamp} regression old-shape contradiction`,
    })
    checks.push({
      id: 'regression-old-shape-inserts',
      pass: !oldShapeDev.error && !oldShapeVer.error && !oldShapeContra.error,
      notes: `dev=${oldShapeDev.error?.message ?? 'ok'} version=${oldShapeVer.error?.message ?? 'ok'} contra=${oldShapeContra.error?.message ?? 'ok'}`,
    })

    await seedPendingReview(sb, userId)

    const jar = await authCookies(userId)
    const cookieHeader = jar.map(c => `${c.name}=${c.value}`).join('; ')

    const beforeGet = await unreadSnapshot(sb, userId)
    const getRes = await fetch(`${BASE_URL}/api/notifications`, {
      headers: { cookie: cookieHeader },
    })
    const getJson = (await getRes.json()) as {
      notifications: Array<{ id: string; type: string; is_read: boolean; message: string }>
    }
    const afterGet = await unreadSnapshot(sb, userId)
    checks.push({
      id: 'rls-get-does-not-mark-all',
      pass:
        getRes.ok &&
        beforeGet.unread === afterGet.unread &&
        beforeGet.unread > 0 &&
        afterGet.unread > 0,
      notes: `http=${getRes.status} fetched=${getJson.notifications?.length ?? 0} unread before=${beforeGet.unread} after=${afterGet.unread}`,
      evidence: {
        before: beforeGet.rows.map(r => ({ id: r.id, type: r.type, is_read: r.is_read })),
        after: afterGet.rows.map(r => ({ id: r.id, type: r.type, is_read: r.is_read })),
        fetchedTypes: (getJson.notifications ?? []).map(n => n.type),
      },
    })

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
      await page.goto(`${BASE_URL}/dashboard`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      })
      await skipWalkthrough(page)
      await bellButton(page).waitFor({ timeout: 20_000 })

      const beforeOpen = await unreadSnapshot(sb, userId)
      await openBell(page)
      await page.waitForTimeout(800)
      const afterOpen = await unreadSnapshot(sb, userId)
      await page.screenshot({ path: `${SHOT_DIR}/01-bell-open.png` })
      checks.push({
        id: 'rls-open-bell-does-not-mark-all',
        pass:
          beforeOpen.unread === afterOpen.unread &&
          afterOpen.unread > 0 &&
          afterOpen.read === beforeOpen.read,
        notes: `unread before open=${beforeOpen.unread} after open=${afterOpen.unread} read before=${beforeOpen.read} after=${afterOpen.read}`,
        evidence: {
          before: beforeOpen.byId,
          after: afterOpen.byId,
        },
      })

      const rendered = await page.evaluate(() => {
        const root = document.querySelector('.notif-scroll')
        if (!root) return []
        return [...root.querySelectorAll('p')].map(p => (p.textContent || '').trim()).filter(Boolean)
      })
      const expectedLabels = [
        'Development',
        'Contradiction',
        'Thought evolution',
        'New thread',
        'Thread update',
        'Cross-thread',
        'Explorer',
      ]
      checks.push({
        id: 'ui-per-category-labels',
        pass: expectedLabels.every(l => rendered.includes(l)),
        notes: `rendered labels/text sample=${JSON.stringify(rendered.slice(0, 40))}`,
        evidence: { rendered, expectedLabels },
      })
      const tierHeadings = await page.evaluate(() => {
        const root = document.querySelector('.notif-scroll')
        if (!root) return []
        return [...root.querySelectorAll('div')].map(el => (el.textContent || '').trim()).filter(t =>
          t === 'Needs a look' || t === 'Notable' || t === 'Routine'
        )
      })
      checks.push({
        id: 'ui-tier-headings',
        pass:
          tierHeadings.includes('Needs a look') &&
          tierHeadings.includes('Notable') &&
          tierHeadings.includes('Routine'),
        notes: `headings=${JSON.stringify([...new Set(tierHeadings)])}`,
      })

      const clickTarget = (allNotifs ?? []).find(n => n.type === 'thread_pm_update')
      assert(clickTarget, 'need pm notification to click')
      await page.locator('.notif-scroll').getByText('Thread priority set to high.').click()
      try {
        await page.waitForURL(/\/threads\?thread=/, { timeout: 10_000 })
      } catch {
        /* recorded below */
      }
      await page.waitForTimeout(200)
      const afterOneClick = await unreadSnapshot(sb, userId)
      const onlyThat = afterOneClick.byId[clickTarget.id as string] === true
      const othersStillUnread = afterOneClick.unread === afterOpen.unread - 1
      checks.push({
        id: 'rls-click-marks-only-one',
        pass: onlyThat && othersStillUnread && afterOneClick.unread > 0,
        notes: `clicked=${clickTarget.id} nowRead=${afterOneClick.byId[clickTarget.id as string]} unread ${afterOpen.unread}→${afterOneClick.unread} url=${page.url()}`,
        evidence: {
          clicked: clickTarget,
          after: afterOneClick.rows.map(r => ({ id: r.id, type: r.type, is_read: r.is_read })),
          url: page.url(),
        },
      })
      checks.push({
        id: 'route-thread-pm-update',
        pass: page.url().includes(`/threads?thread=${threadAId}`),
        notes: `url=${page.url()} expected thread=${threadAId}`,
      })

      const routes: Array<{
        id: string
        type: string
        message: string
        expect: (url: string) => boolean
      }> = [
        {
          id: 'route-thread-formation',
          type: 'thread_formation',
          message: 'A new thread was formed.',
          expect: url => url.includes('/threads?thread='),
        },
        {
          id: 'route-cross-thread',
          type: 'cross_thread',
          message: 'A new thread was linked to an existing thread.',
          expect: url =>
            url.includes(`/threads?thread=${threadAId}`) && url.includes(`also=${threadBId}`),
        },
        {
          id: 'route-explorer-session',
          type: 'explorer_session',
          message: 'An Explorer session ended.',
          expect: url => url.includes(`/exploration/${sessionId}`),
        },
        {
          id: 'route-thought-evolution',
          type: 'thought_evolution',
          message: 'A position was retracted after later evidence.',
          expect: url => url.includes('/exploration/'),
        },
        {
          id: 'route-contradiction',
          type: 'contradiction',
          message: 'Weekly CSA vs one-off grocery run.',
          expect: url => url.includes('/threads?thread=') || url.includes('filter=contradictions'),
        },
      ]

      for (const route of routes) {
        await page.goto(`${BASE_URL}/dashboard`, {
          waitUntil: 'domcontentloaded',
          timeout: 60_000,
        })
        await skipWalkthrough(page)
        await openBell(page)
        await page.locator('.notif-scroll').getByText(route.message).first().click()
        try {
          await page.waitForURL(url => url !== `${BASE_URL}/dashboard`, { timeout: 10_000 })
        } catch {
          /* keep current url */
        }
        const url = page.url()
        checks.push({
          id: route.id,
          pass: route.expect(url),
          notes: `url=${url}`,
        })
      }

      await page.goto(`${BASE_URL}/dashboard`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      })
      await skipWalkthrough(page)
      await openBell(page)
      const beforeDevClick = page.url()
      await page.getByText(`${stamp} development ready`).click()
      await page.waitForTimeout(700)
      const panelVisible = await page
        .getByText(/sourdough CSA is a weekly commitment/i)
        .first()
        .isVisible()
        .catch(() => false)
      checks.push({
        id: 'route-development-idea-panel',
        pass: panelVisible && page.url() === beforeDevClick,
        notes: `url=${page.url()} panelVisible=${panelVisible}`,
      })
      await page.keyboard.press('Escape')

      await page.goto(`${BASE_URL}/dashboard`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      })
      await skipWalkthrough(page)
      const beforeMarkAll = await unreadSnapshot(sb, userId)
      await openBell(page)
      await page.getByRole('button', { name: 'Mark all read' }).click()
      await page.waitForTimeout(800)
      const afterMarkAll = await unreadSnapshot(sb, userId)
      checks.push({
        id: 'rls-mark-all-read',
        pass: afterMarkAll.unread === 0 && afterMarkAll.total === beforeMarkAll.total,
        notes: `unread ${beforeMarkAll.unread}→${afterMarkAll.unread} total=${afterMarkAll.total}`,
        evidence: {
          beforeUnread: beforeMarkAll.unread,
          after: afterMarkAll.rows.map(r => ({ id: r.id, type: r.type, is_read: r.is_read })),
        },
      })
      await closeBell(page)

      await insertNotification(sb, {
        userId,
        type: 'thread_formation',
        message: `${stamp} leftover unread for distinctness`,
        threadId: threadAId,
      })

      await page.goto(`${BASE_URL}/graph`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      })
      await skipWalkthrough(page)
      const bellOnGraph = await bellButton(page).count()
      const reviewOnGraph = await page.getByRole('button', { name: /Session review/ }).count()
      const pipelineOnGraph = await page.getByRole('button', { name: 'Pipeline processing' }).count()
      await page.screenshot({ path: `${SHOT_DIR}/02-graph-topbar.png` })
      checks.push({
        id: 'bell-visible-on-graph',
        pass: bellOnGraph === 1,
        notes: `bell=${bellOnGraph} review=${reviewOnGraph} pipeline=${pipelineOnGraph} url=${page.url()}`,
      })

      await page.goto(`${BASE_URL}/threads`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      })
      await skipWalkthrough(page)
      const bellOnThreads = await bellButton(page).count()
      checks.push({
        id: 'bell-visible-on-threads',
        pass: bellOnThreads === 1,
        notes: `bell=${bellOnThreads} url=${page.url()}`,
      })

      await page.goto(`${BASE_URL}/dashboard`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      })
      await skipWalkthrough(page)
      const box = page.getByPlaceholder(/Drop a raw thought/)
      await box.waitFor({ timeout: 20_000 })
      await box.fill(
        `Phase 5f processing probe ${stamp}: a bakery CSA is a weekly commitment, not a one-off grocery run.`
      )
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
      const pipelineBtn = page.getByRole('button', { name: 'Pipeline processing' })
      const reviewBtn = page.getByRole('button', { name: /Session review/ })
      const bellBtn = bellButton(page)
      const pipelineBadge = await pipelineBtn.locator('div').filter({ hasText: /^\d+$|^9\+$/ }).first().textContent().catch(() => '0')
      const reviewBadge = await reviewBtn.locator('div').filter({ hasText: /^\d+$|^9\+$/ }).first().textContent().catch(() => '0')
      const bellBadge = await bellBtn.locator('div').filter({ hasText: /^\d+$|^9\+$/ }).first().textContent().catch(() => '0')
      const counts = {
        pipeline: (await pipelineBtn.count()) === 1,
        review: (await reviewBtn.count()) === 1,
        bell: (await bellBtn.count()) === 1,
        pipelineBadge: (pipelineBadge || '0').trim(),
        reviewBadge: (reviewBadge || '0').trim(),
        bellBadge: (bellBadge || '0').trim(),
      }
      await page.screenshot({ path: `${SHOT_DIR}/03-three-inboxes.png` })
      checks.push({
        id: 'three-inboxes-distinct',
        pass:
          counts.pipeline &&
          counts.review &&
          counts.bell &&
          counts.pipelineBadge !== '0' &&
          counts.reviewBadge !== '0',
        notes: JSON.stringify(counts),
        evidence: counts,
      })
    } finally {
      await browser.close()
    }

    const sample = (allNotifs ?? []).map(n => ({
      type: n.type,
      label: notificationLabel(n.type as never),
      tier: notificationTier(n as never),
      href: notificationHref(n as never),
    }))
    checks.push({
      id: 'presentation-map-sample',
      pass: sample.length > 0,
      notes: 'label/tier/href derived from live rows',
      evidence: { sample },
    })
  } finally {
    const report = {
      email,
      userId,
      generatedAt: new Date().toISOString(),
      checks,
    }
    writeFileSync(OUT, JSON.stringify(report, null, 2))
    console.log('\n=== PHASE 5f CHECKS ===')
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
