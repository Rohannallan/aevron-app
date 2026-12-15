/**
 * Phase R4 — subproblems + evidence labels (no Anthropic).
 *
 * Requires migration 097 applied.
 *
 *   THREADS_RESEARCH_MODEL_V1=1 npx tsx scripts/phase-threads-subproblems.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import {
  closeThreadSubproblem,
  proposeSubproblemText,
  runThreadResearchUpdate,
} from '../lib/threads'

config({ path: '.env.local' })

process.env.THREADS_RESEARCH_MODEL_V1 = '1'
process.env.THREADS_RESEARCH_LLM_ENABLED = '0'

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  assert(url && key, 'Supabase env required')

  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { error: schemaErr } = await supabase
    .from('thread_subproblems')
    .select('id')
    .limit(1)
  if (schemaErr?.message?.includes('thread_subproblems')) {
    throw new Error(
      'Migration 097 not applied — run supabase db push before phase-threads-subproblems'
    )
  }

  const proposed = proposeSubproblemText({
    captureText: 'Which demo path shows cross-report synthesis?',
    captureRole: 'test',
  })
  assert(proposed?.includes('demo path'), 'question capture should propose subproblem')

  const email = `tst-threads-subproblems-${Date.now()}@aevron.test`
  const password = `tst-${randomUUID()}`
  const { data: created, error: signUpErr } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  assert(!signUpErr && created.user, signUpErr?.message ?? 'createUser failed')
  const userId = created.user.id

  const { data: idea, error: ideaErr } = await supabase
    .from('ideas')
    .insert({
      user_id: userId,
      raw_content: 'Which demo path shows cross-report synthesis?',
      status: 'raw',
    })
    .select('id')
    .single()
  assert(!ideaErr && idea, ideaErr?.message ?? 'idea failed')

  const { data: thread, error: threadErr } = await supabase
    .from('threads')
    .insert({
      user_id: userId,
      title: 'Demo synthesis arc',
      domain_terms: [],
      capture_count: 1,
      status: 'active',
    })
    .select('id')
    .single()
  assert(!threadErr && thread, threadErr?.message ?? 'thread failed')

  const threadId = thread.id as string
  const ideaId = idea.id as string

  await supabase.from('thread_memberships').insert({
    thread_id: threadId,
    idea_id: ideaId,
    user_id: userId,
    position: 1,
    assignment_source: 'override',
    confirmed_at: new Date().toISOString(),
    confirmed_by: 'override',
  })

  await runThreadResearchUpdate({
    supabase,
    userId,
    threadId,
    triggerIdeaId: ideaId,
    captureText: 'Which demo path shows cross-report synthesis?',
  })

  const { data: openRows } = await supabase
    .from('thread_subproblems')
    .select('id, text, capture_ids')
    .eq('thread_id', threadId)
    .is('closed_at', null)

  assert((openRows ?? []).length === 1, 'one open subproblem expected')
  assert(
    (openRows?.[0]?.capture_ids as string[] | undefined)?.includes(ideaId),
    'subproblem should link trigger capture'
  )

  const closed = await closeThreadSubproblem({
    supabase,
    userId,
    threadId,
    subproblemId: openRows![0]!.id as string,
  })
  assert(closed.ok, 'manual close should succeed')

  const { data: afterClose } = await supabase
    .from('thread_subproblems')
    .select('id')
    .eq('thread_id', threadId)
    .is('closed_at', null)
  assert((afterClose ?? []).length === 0, 'no open subproblems after close')

  console.log('[phase-threads-subproblems] ok — no Anthropic calls')
}

main().catch((err) => {
  console.error('[phase-threads-subproblems] failed:', err)
  process.exit(1)
})
