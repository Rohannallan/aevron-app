/**
 * Phase R1 — working question + capture roles on thread confirm (no Anthropic).
 *
 * Requires migration 097 applied. Uses service role + dedicated tst user.
 *
 *   THREADS_RESEARCH_MODEL_V1=1 npx tsx scripts/phase-threads-research-r1.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import {
  ensureWorkingQuestion,
  setWorkingQuestionUserEdit,
} from '../lib/threads/working-question-db'
import { runThreadResearchUpdate } from '../lib/threads/research-update'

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

  const email = `tst-threads-research-${Date.now()}@aevron.test`
  const password = `tst-${randomUUID()}`
  const { data: created, error: signUpErr } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  assert(!signUpErr && created.user, signUpErr?.message ?? 'createUser failed')
  const userId = created.user.id

  const q1 = 'What analyst behaviour must change in the Bizwit demo?'
  const q2 = 'McKinsey 2025: 62% rebuild thesis trackers in Excel each quarter.'

  const { data: ideaA, error: ideaAErr } = await supabase
    .from('ideas')
    .insert({
      user_id: userId,
      raw_content: q1,
      status: 'raw',
    })
    .select('id')
    .single()
  assert(!ideaAErr && ideaA, ideaAErr?.message ?? 'idea A failed')

  const { data: thread, error: threadErr } = await supabase
    .from('threads')
    .insert({
      user_id: userId,
      title: 'Bizwit demo arc',
      domain_terms: [],
      capture_count: 0,
      status: 'active',
    })
    .select('id')
    .single()
  assert(!threadErr && thread, threadErr?.message ?? 'thread failed')

  const threadId = thread.id as string
  const ideaAId = ideaA.id as string

  const { error: memErr } = await supabase.from('thread_memberships').insert({
    thread_id: threadId,
    idea_id: ideaAId,
    user_id: userId,
    position: 1,
    assignment_source: 'override',
    confirmed_by: 'explicit',
  })
  assert(!memErr, memErr?.message ?? 'membership failed')

  await supabase.from('threads').update({ capture_count: 1 }).eq('id', threadId)

  await runThreadResearchUpdate({
    supabase,
    userId,
    threadId,
    triggerIdeaId: ideaAId,
    captureText: q1,
  })

  const { data: afterFirst } = await supabase
    .from('threads')
    .select('working_question, working_question_source_idea_id')
    .eq('id', threadId)
    .single()

  assert(afterFirst?.working_question === q1, 'working question from first capture')
  assert(
    afterFirst?.working_question_source_idea_id === ideaAId,
    'provenance set'
  )

  const { data: ideaB, error: ideaBErr } = await supabase
    .from('ideas')
    .insert({
      user_id: userId,
      raw_content: q2,
      status: 'raw',
    })
    .select('id')
    .single()
  assert(!ideaBErr && ideaB, ideaBErr?.message ?? 'idea B failed')

  const ideaBId = ideaB.id as string
  await supabase.from('thread_memberships').insert({
    thread_id: threadId,
    idea_id: ideaBId,
    user_id: userId,
    position: 2,
    assignment_source: 'override',
    confirmed_by: 'explicit',
  })
  await supabase.from('threads').update({ capture_count: 2 }).eq('id', threadId)

  await runThreadResearchUpdate({
    supabase,
    userId,
    threadId,
    triggerIdeaId: ideaBId,
    captureText: q2,
  })

  const { data: memB } = await supabase
    .from('thread_memberships')
    .select('capture_role, literature_source')
    .eq('thread_id', threadId)
    .eq('idea_id', ideaBId)
    .maybeSingle()

  assert(memB?.capture_role === 'literature', 'literature role on second capture')

  const edited = await setWorkingQuestionUserEdit({
    supabase,
    userId,
    threadId,
    text: 'Edited working question by user.',
  })
  assert(edited.ok, edited.error ?? 'edit failed')

  await ensureWorkingQuestion({
    supabase,
    userId,
    threadId,
    triggerIdeaId: ideaBId,
  })

  const { data: afterEdit } = await supabase
    .from('threads')
    .select('working_question, working_question_edited_at')
    .eq('id', threadId)
    .single()

  assert(
    afterEdit?.working_question === 'Edited working question by user.',
    'user edit preserved against auto ensure'
  )
  assert(afterEdit?.working_question_edited_at, 'edited_at stamped')

  console.log('[phase-threads-research-r1] ok — no Anthropic calls')
  console.log(`[phase-threads-research-r1] tst user: ${email}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
