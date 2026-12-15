/**
 * Phase 5g — threads management shell, user split, bulk assign, inline PM.
 * Dedicated tst-* user only. No production thinkers.
 *
 *   PHASE5_E2E_BASE_URL=http://localhost:3001 npx tsx scripts/phase5g-threads-manage.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@supabase/ssr'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium, type Page } from 'playwright'
import { createManualThread } from '../lib/threads/create'
import { acceptForkProposal, splitThreadAtPosition } from '../lib/threads/fork'
import { addIdeasToThread } from '../lib/threads/manage'
import {
  declareThread,
  setThreadPriority,
  setThreadTargetDate,
} from '../lib/threads/pm'
import { rebuildThreadSpine } from '../lib/threads/spine'

config({ path: '.env.local' })

const BASE_URL = process.env.PHASE5_E2E_BASE_URL ?? 'http://localhost:3001'
const OUT = '.tmp-phase5g-threads-manage-report.json'
const SHOT_DIR = '/tmp/phase5g-threads-manage'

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
  for (let i = 0; i < 1536; i++) {
    out[i] = Math.sin((seed + 1) * (i + 1) * 0.001)
  }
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

async function insertIdea(
  sb: ReturnType<typeof admin>,
  userId: string,
  content: string,
  seed?: number
) {
  const row: Record<string, unknown> = {
    user_id: userId,
    raw_content: content,
    status: 'tagged',
    persist_decision: 'mint',
  }
  if (seed != null) row.embedding = dummyEmbedding(seed)
  const { data, error } = await sb.from('ideas').insert(row).select('id').single()
  if (error || !data) throw new Error(error?.message ?? 'insert idea')
  return data.id as string
}

async function attach(
  sb: ReturnType<typeof admin>,
  userId: string,
  threadId: string,
  ideaIds: string[]
) {
  const now = new Date().toISOString()
  const { error } = await sb.from('thread_memberships').insert(
    ideaIds.map((ideaId, i) => ({
      user_id: userId,
      thread_id: threadId,
      idea_id: ideaId,
      position: i + 1,
      assignment_source: 'override',
      confirmed_by: 'explicit',
      confirmed_at: now,
    }))
  )
  if (error) throw new Error(error.message)
  const rebuilt = await rebuildThreadSpine(sb, userId, threadId)
  if (!rebuilt.ok) throw new Error(rebuilt.error ?? 'rebuild spine')
}

async function memberships(
  sb: ReturnType<typeof admin>,
  threadId: string
): Promise<Array<{ idea_id: string; position: number }>> {
  const { data, error } = await sb
    .from('thread_memberships')
    .select('idea_id, position')
    .eq('thread_id', threadId)
    .order('position', { ascending: true })
  if (error) throw new Error(error.message)
  return (data ?? []).map(row => ({
    idea_id: row.idea_id as string,
    position: row.position as number,
  }))
}

function sourceContracts(): Check[] {
  const fork = readFileSync('lib/threads/fork.ts', 'utf8')
  const route = readFileSync('app/api/threads/[threadId]/route.ts', 'utf8')
  const home = readFileSync(
    'app/(main)/threads/_components/ThreadsHomeClient.tsx',
    'utf8'
  )
  const manage = readFileSync(
    'app/(main)/threads/_components/ThreadsManageClient.tsx',
    'utf8'
  )
  const modals = readFileSync(
    'app/(main)/threads/_components/thread-modals.tsx',
    'utf8'
  )
  const pm = readFileSync('lib/threads/pm.ts', 'utf8')
  return [
    {
      id: 'contract-shared-split-core',
      pass:
        fork.includes('export async function executeThreadSplit') &&
        fork.includes('await executeThreadSplit({') &&
        fork.includes("source: 'fork'") &&
        fork.includes("source: 'user_split'"),
      notes: 'acceptForkProposal and user split share executeThreadSplit',
    },
    {
      id: 'contract-split-action-not-fork-accept',
      pass:
        route.includes("action === 'split'") &&
        route.includes('splitThreadAtPosition') &&
        route.includes("action === 'fork_accept'"),
      notes: 'user split is a new PATCH action; fork_accept remains',
    },
    {
      id: 'contract-modals-reused',
      pass:
        home.includes("from './thread-modals'") &&
        manage.includes("from './thread-modals'") &&
        modals.includes('export function CreateThreadModal') &&
        modals.includes('export function MergeThreadModal') &&
        modals.includes("fetch('/api/threads'") &&
        home.includes("fetch('/api/threads/merge'") &&
        manage.includes("fetch('/api/threads/merge'"),
      notes: 'Create/Merge modals reused from thread-modals in home and manage',
    },
    {
      id: 'contract-pm-untouched-signatures',
      pass:
        pm.includes('export async function setThreadPriority') &&
        pm.includes('export async function setThreadTargetDate') &&
        pm.includes('export async function markThreadDelivered') &&
        pm.includes('export async function markThreadArchived') &&
        manage.includes("action: 'set_priority'") &&
        manage.includes("action: 'set_target_date'"),
      notes: 'inline PM calls existing PATCH actions; pm.ts signatures remain',
    },
    {
      id: 'contract-manage-route',
      pass:
        home.includes("router.push('/threads/manage')") &&
        manage.includes('data-threads-manage') &&
        manage.includes('data-manage-split') &&
        manage.includes('data-bulk-assign'),
      notes: 'dedicated /threads/manage destination with split and bulk assign',
    },
  ]
}

async function main() {
  mkdirSync(SHOT_DIR, { recursive: true })
  const checks: Check[] = sourceContracts()
  const sb = admin()
  const stamp = Date.now()
  const email = `tst-phase5g-${stamp}@aevron.test`
  const { data: created, error: createErr } = await sb.auth.admin.createUser({
    email,
    password: `Tst5g-${stamp}!aevron`,
    email_confirm: true,
  })
  if (createErr || !created.user) throw new Error(createErr?.message ?? 'createUser')
  const userId = created.user.id
  await sb.from('user_profiles').insert({
    user_id: userId,
    onboarding_completed: true,
    display_name: 'Tst5g',
  })

  try {
    const apiStay = await insertIdea(sb, userId, `5g api stay ${stamp}`)
    const apiMove1 = await insertIdea(sb, userId, `5g api move1 ${stamp}`)
    const apiMove2 = await insertIdea(sb, userId, `5g api move2 ${stamp}`)
    const apiSplit = await createManualThread({
      supabase: sb,
      userId,
      title: `5g-api-split ${stamp}`,
      ideaIds: [],
    })
    if (!apiSplit.ok || !apiSplit.threadId) throw new Error(apiSplit.error ?? 'api split thread')
    await attach(sb, userId, apiSplit.threadId, [apiStay, apiMove1, apiMove2])

    const apiResult = await splitThreadAtPosition({
      supabase: sb,
      userId,
      threadId: apiSplit.threadId,
      splitPosition: 2,
      newTitle: `Split from 5g-api-split ${stamp}`,
    })
    checks.push({
      id: 'api-user-split-ok',
      pass: apiResult.ok === true && Boolean(apiResult.ok && apiResult.newThreadId),
      notes: apiResult.ok
        ? `new=${apiResult.newThreadId} moved=${apiResult.movedIdeaIds.length}`
        : apiResult.error ?? 'split failed',
    })
    if (apiResult.ok) {
      const orig = await memberships(sb, apiSplit.threadId)
      const neu = await memberships(sb, apiResult.newThreadId)
      const { data: newThread } = await sb
        .from('threads')
        .select('id, title')
        .eq('id', apiResult.newThreadId)
        .maybeSingle()
      const { data: link } = await sb
        .from('thread_cross_links')
        .select('id, source_thread_id, target_thread_id, trigger_idea_id')
        .eq('source_thread_id', apiResult.newThreadId)
        .eq('target_thread_id', apiSplit.threadId)
        .maybeSingle()
      checks.push({
        id: 'api-user-split-memberships',
        pass:
          orig.length === 1 &&
          orig[0]?.idea_id === apiStay &&
          neu.map(m => m.idea_id).join(',') === `${apiMove1},${apiMove2}`,
        notes: `orig=${orig.map(m => m.idea_id).join(',')} new=${neu.map(m => m.idea_id).join(',')}`,
        evidence: { orig, neu },
      })
      checks.push({
        id: 'api-user-split-thread-object',
        pass:
          newThread?.id === apiResult.newThreadId &&
          (newThread?.title as string) === `Split from 5g-api-split ${stamp}`,
        notes: `title=${newThread?.title ?? 'missing'}`,
      })
      checks.push({
        id: 'api-user-split-cross-link',
        pass:
          Boolean(link) &&
          (link?.trigger_idea_id as string) === apiMove1,
        notes: link
          ? `link ${link.source_thread_id} → ${link.target_thread_id}`
          : 'missing cross_link',
      })
    }

    const forkStay = await insertIdea(sb, userId, `5g fork stay ${stamp}`)
    const forkPivot = await insertIdea(sb, userId, `5g fork pivot ${stamp}`)
    const forkTail = await insertIdea(sb, userId, `5g fork tail ${stamp}`)
    const forkThread = await createManualThread({
      supabase: sb,
      userId,
      title: `5g-fork ${stamp}`,
      ideaIds: [],
    })
    if (!forkThread.ok || !forkThread.threadId) throw new Error(forkThread.error ?? 'fork thread')
    await attach(sb, userId, forkThread.threadId, [forkStay, forkPivot, forkTail])
    const { error: propErr } = await sb.from('thread_fork_proposals').insert({
      user_id: userId,
      thread_id: forkThread.threadId,
      first_pivot_idea_id: forkPivot,
      first_pivot_position: 2,
      pivot_count: 2,
      status: 'pending',
    })
    if (propErr) throw new Error(propErr.message)
    const forkAccept = await acceptForkProposal({
      supabase: sb,
      userId,
      threadId: forkThread.threadId,
    })
    const forkOrig = await memberships(sb, forkThread.threadId)
    const forkNew = forkAccept.ok ? await memberships(sb, forkAccept.newThreadId) : []
    const { data: forkProposal } = await sb
      .from('thread_fork_proposals')
      .select('status, new_thread_id')
      .eq('thread_id', forkThread.threadId)
      .maybeSingle()
    const { data: forkLink } = forkAccept.ok
      ? await sb
          .from('thread_cross_links')
          .select('id')
          .eq('source_thread_id', forkAccept.newThreadId)
          .eq('target_thread_id', forkThread.threadId)
          .maybeSingle()
      : { data: null }
    checks.push({
      id: 'system-fork-accept-still-works',
      pass:
        forkAccept.ok === true &&
        forkOrig.length === 1 &&
        forkOrig[0]?.idea_id === forkStay &&
        forkNew.map(m => m.idea_id).join(',') === `${forkPivot},${forkTail}` &&
        forkProposal?.status === 'accepted' &&
        Boolean(forkLink),
      notes: forkAccept.ok
        ? `proposal=${forkProposal?.status} new=${forkAccept.newThreadId}`
        : forkAccept.error ?? 'fork failed',
    })

    const uiStay = await insertIdea(sb, userId, `5g ui stay ${stamp}`)
    const uiCut = await insertIdea(sb, userId, `5g ui cut ${stamp} UNIQUECUT`)
    const uiTail = await insertIdea(sb, userId, `5g ui tail ${stamp}`)
    const uiSplit = await createManualThread({
      supabase: sb,
      userId,
      title: `5g-ui-split ${stamp}`,
      ideaIds: [],
    })
    if (!uiSplit.ok || !uiSplit.threadId) throw new Error(uiSplit.error ?? 'ui split thread')
    await attach(sb, userId, uiSplit.threadId, [uiStay, uiCut, uiTail])

    const mergeSrcIdea = await insertIdea(sb, userId, `5g merge src ${stamp}`)
    const mergeTgtIdea = await insertIdea(sb, userId, `5g merge tgt ${stamp}`)
    const mergeSrc = await createManualThread({
      supabase: sb,
      userId,
      title: `5g-merge-src ${stamp}`,
      ideaIds: [],
    })
    const mergeTgt = await createManualThread({
      supabase: sb,
      userId,
      title: `5g-merge-tgt ${stamp}`,
      ideaIds: [],
    })
    if (!mergeSrc.ok || !mergeSrc.threadId) throw new Error(mergeSrc.error ?? 'merge src')
    if (!mergeTgt.ok || !mergeTgt.threadId) throw new Error(mergeTgt.error ?? 'merge tgt')
    await attach(sb, userId, mergeSrc.threadId, [mergeSrcIdea])
    await attach(sb, userId, mergeTgt.threadId, [mergeTgtIdea])

    const pmIdea = await insertIdea(sb, userId, `5g pm ${stamp}`, 11)
    const pmThread = await createManualThread({
      supabase: sb,
      userId,
      title: `5g-pm ${stamp}`,
      ideaIds: [],
    })
    if (!pmThread.ok || !pmThread.threadId) throw new Error(pmThread.error ?? 'pm thread')
    await attach(sb, userId, pmThread.threadId, [pmIdea])

    const u1 = await insertIdea(sb, userId, `5g unthreaded one ${stamp} UNIQUEU1`, 21)
    const u2 = await insertIdea(sb, userId, `5g unthreaded two ${stamp} UNIQUEU2`, 22)

    const declared = await declareThread({
      supabase: sb,
      userId,
      threadId: pmThread.threadId,
      targetDate: '2026-12-01',
    })
    const prio = await setThreadPriority({
      supabase: sb,
      userId,
      threadId: pmThread.threadId,
      priority: 'low',
    })
    const date = await setThreadTargetDate({
      supabase: sb,
      userId,
      threadId: pmThread.threadId,
      targetDate: '2026-12-15',
    })
    checks.push({
      id: 'pm-lib-mutations-still-work',
      pass: declared.ok && prio.ok && date.ok,
      notes: `declare=${declared.ok} priority=${prio.ok} date=${date.ok}`,
    })

    const bulkProbe = await addIdeasToThread({
      supabase: sb,
      userId,
      threadId: pmThread.threadId,
      ideaIds: [u1],
    })
    checks.push({
      id: 'add-path-accepts-unthreaded',
      pass: bulkProbe.ok && (bulkProbe.attached ?? 0) >= 1,
      notes: `attached=${bulkProbe.attached} skipped=${bulkProbe.skipped}`,
    })
    if (bulkProbe.ok && (bulkProbe.attached ?? 0) >= 1) {
      await sb.from('thread_memberships').delete().eq('idea_id', u1)
      await rebuildThreadSpine(sb, userId, pmThread.threadId)
    }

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
      await page.goto(`${BASE_URL}/threads`, {
        waitUntil: 'domcontentloaded',
        timeout: 60_000,
      })
      await skipWalkthrough(page)
      const manageLink = page.getByRole('button', { name: 'Manage' })
      await manageLink.waitFor({ timeout: 20_000 })
      checks.push({
        id: 'home-has-manage-entry',
        pass: (await manageLink.count()) === 1,
        notes: 'Manage button on /threads header',
      })
      await manageLink.click()
      await page.waitForURL(/\/threads\/manage/, { timeout: 20_000 })
      await page.locator('[data-threads-manage]').waitFor({ timeout: 20_000 })
      await page.screenshot({ path: `${SHOT_DIR}/01-manage.png` })

      const newBtn = page.locator('[data-manage-new-thread]')
      const mergeBtn = page.locator('[data-manage-merge]')
      checks.push({
        id: 'manage-hosts-merge-and-new',
        pass: (await newBtn.count()) === 1 && (await mergeBtn.count()) === 1,
        notes: `new=${await newBtn.count()} merge=${await mergeBtn.count()}`,
      })

      await newBtn.click()
      const createDlg = page.getByRole('dialog', { name: 'Create thread' })
      await createDlg.waitFor({ timeout: 10_000 })
      await page.getByPlaceholder('e.g. Training sessions').fill(`5g-created ${stamp}`)
      await page.getByRole('button', { name: 'Create thread' }).click()
      await page.getByText(`5g-created ${stamp}`).waitFor({ timeout: 15_000 })
      const { data: createdRow } = await sb
        .from('threads')
        .select('id, title')
        .eq('user_id', userId)
        .eq('title', `5g-created ${stamp}`)
        .maybeSingle()
      checks.push({
        id: 'manage-new-thread-writes',
        pass: Boolean(createdRow?.id),
        notes: createdRow ? `id=${createdRow.id}` : 'created thread missing',
      })

      await page.locator(`[data-thread-row="${mergeSrc.threadId}"] [data-thread-title]`).click()
      await page.locator(`[data-thread-row="${mergeSrc.threadId}"][data-focused="true"]`).waitFor({
        timeout: 10_000,
      })
      await mergeBtn.click()
      const mergeDlg = page.getByRole('dialog', { name: 'Merge threads' })
      await mergeDlg.waitFor({ timeout: 10_000 })
      await mergeDlg.locator('select').selectOption(mergeTgt.threadId!)
      await page.screenshot({ path: `${SHOT_DIR}/02-merge-modal.png` })
      await mergeDlg.getByRole('button', { name: 'Merge' }).click()
      await mergeDlg.waitFor({ state: 'hidden', timeout: 15_000 })
      await page.waitForTimeout(1500)
      const { data: srcAfter } = await sb
        .from('threads')
        .select('status')
        .eq('id', mergeSrc.threadId)
        .maybeSingle()
      const mergeMembers = await memberships(sb, mergeTgt.threadId)
      const mergeMoved =
        srcAfter?.status === 'archived' ||
        mergeMembers.some(m => m.idea_id === mergeSrcIdea)
      checks.push({
        id: 'manage-merge-writes',
        pass: mergeMoved,
        notes: `srcStatus=${srcAfter?.status} tgtMembers=${mergeMembers.length}`,
      })

      const splitRow = page.locator(`[data-thread-row="${uiSplit.threadId}"]`)
      await splitRow.scrollIntoViewIfNeeded()
      await splitRow.locator('[data-manage-split]').click()
      const splitDlg = page.getByRole('dialog', { name: 'Split thread' })
      await splitDlg.waitFor({ timeout: 15_000 })
      await page.getByText('UNIQUECUT').waitFor({ timeout: 15_000 })
      await splitDlg.getByRole('button', { name: /split from here/i }).first().click()
      await splitDlg.getByRole('button', { name: 'Split thread' }).click()
      await page.waitForTimeout(2500)
      await page.screenshot({ path: `${SHOT_DIR}/03-after-split.png` })
      const uiOrig = await memberships(sb, uiSplit.threadId)
      const { data: uiNew } = await sb
        .from('threads')
        .select('id, title')
        .eq('user_id', userId)
        .eq('title', `Split from 5g-ui-split ${stamp}`)
        .maybeSingle()
      const uiNewMembers = uiNew ? await memberships(sb, uiNew.id as string) : []
      const { data: uiLink } = uiNew
        ? await sb
            .from('thread_cross_links')
            .select('id')
            .eq('source_thread_id', uiNew.id)
            .eq('target_thread_id', uiSplit.threadId)
            .maybeSingle()
        : { data: null }
      checks.push({
        id: 'ui-user-split-memberships',
        pass:
          uiOrig.length === 1 &&
          uiOrig[0]?.idea_id === uiStay &&
          uiNewMembers.map(m => m.idea_id).join(',') === `${uiCut},${uiTail}`,
        notes: `orig=${uiOrig.map(m => m.idea_id).join(',')} new=${uiNewMembers.map(m => m.idea_id).join(',')}`,
      })
      checks.push({
        id: 'ui-user-split-thread-and-link',
        pass: Boolean(uiNew?.id) && Boolean(uiLink),
        notes: uiNew ? `new=${uiNew.id} title=${uiNew.title}` : 'new thread missing',
      })

      await page.getByText('UNIQUEU1').scrollIntoViewIfNeeded()
      await page.getByText('UNIQUEU2').scrollIntoViewIfNeeded()
      await page.locator('[data-unthreaded-row]').filter({ hasText: 'UNIQUEU1' }).locator('input[type="checkbox"]').check()
      await page.locator('[data-unthreaded-row]').filter({ hasText: 'UNIQUEU2' }).locator('input[type="checkbox"]').check()
      await page.locator('[data-bulk-assign]').click()
      const assignDlg = page.getByRole('dialog', { name: 'Assign to thread' })
      await assignDlg.waitFor({ timeout: 15_000 })
      await assignDlg.getByText('Looking up matches').waitFor({ state: 'hidden', timeout: 20_000 }).catch(() => {})
      const selects = assignDlg.locator('select:not([disabled])')
      await selects.first().waitFor({ timeout: 15_000 })
      await page.waitForFunction(
        (threadId) => {
          const nodes = [...document.querySelectorAll('[aria-label="Assign to thread"] select')]
          return nodes.filter(el => !(el as HTMLSelectElement).disabled).every(el =>
            [...(el as HTMLSelectElement).options].some(opt => opt.value === threadId)
          )
        },
        pmThread.threadId,
        { timeout: 15_000 }
      )
      const count = await selects.count()
      for (let i = 0; i < count; i++) {
        await selects.nth(i).selectOption(pmThread.threadId!)
      }
      await assignDlg.getByRole('button', { name: 'Assign selected' }).click()
      await page.waitForTimeout(3000)
      const { data: bulkMem } = await sb
        .from('thread_memberships')
        .select('idea_id')
        .eq('thread_id', pmThread.threadId)
        .in('idea_id', [u1, u2])
      checks.push({
        id: 'bulk-assign-memberships',
        pass: (bulkMem ?? []).length === 2,
        notes: `attached=${(bulkMem ?? []).map(r => r.idea_id).join(',')}`,
      })

      const pmRow = page.locator(`[data-thread-row="${pmThread.threadId}"]`)
      await pmRow.scrollIntoViewIfNeeded()
      await pmRow.getByLabel(/Priority/).selectOption('high')
      await page.waitForTimeout(1200)
      const dateInput = pmRow.getByLabel(/Target date/)
      await dateInput.fill('2026-09-30')
      await dateInput.blur()
      await page.waitForTimeout(1200)
      const { data: pmAfter } = await sb
        .from('threads')
        .select('priority, target_date, status')
        .eq('id', pmThread.threadId)
        .maybeSingle()
      checks.push({
        id: 'inline-pm-patches',
        pass:
          pmAfter?.priority === 'high' &&
          (pmAfter?.target_date as string | null) === '2026-09-30',
        notes: `priority=${pmAfter?.priority} date=${pmAfter?.target_date}`,
      })

      await page.getByRole('button', { name: 'high', exact: true }).click()
      await page.waitForTimeout(400)
      const visibleHigh = await page.locator('[data-thread-row]').count()
      const pmVisible = await pmRow.count()
      checks.push({
        id: 'filter-by-priority',
        pass: pmVisible === 1 && visibleHigh >= 1,
        notes: `rowsAfterHighFilter=${visibleHigh}`,
      })
      await page.screenshot({ path: `${SHOT_DIR}/04-filtered.png` })
    } finally {
      await browser.close()
    }
  } finally {
    const report = {
      email,
      userId,
      generatedAt: new Date().toISOString(),
      checks,
    }
    writeFileSync(OUT, JSON.stringify(report, null, 2))
    console.log('\n=== PHASE 5g CHECKS ===')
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
