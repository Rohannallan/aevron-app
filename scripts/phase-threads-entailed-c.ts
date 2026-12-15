/**
 * Phase R3 — entailed C generate + keep/kill (no Anthropic).
 *
 * Requires migration 097 applied. Uses service role + dedicated tst user.
 *
 *   THREADS_RESEARCH_MODEL_V1=1 npx tsx scripts/phase-threads-entailed-c.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import {
  applyEntailedClaimVerdict,
  normalizeEntailedClaimKey,
  runThreadEntailedC,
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
    .from('thread_entailed_claims')
    .select('id')
    .limit(1)
  if (schemaErr?.message?.includes('thread_entailed_claims')) {
    throw new Error(
      'Migration 097 not applied — run supabase db push before phase-threads-entailed-c'
    )
  }

  const email = `tst-threads-entailed-${Date.now()}@aevron.test`
  const password = `tst-${randomUUID()}`
  const { data: created, error: signUpErr } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  assert(!signUpErr && created.user, signUpErr?.message ?? 'createUser failed')
  const userId = created.user.id

  const ideaAContent =
    'Bizwit wants proof that Aevron breaks the note-to-model loop for analysts.'
  const ideaBContent =
    'McKinsey survey shows most analysts still rebuild thesis trackers in Excel each quarter.'

  const { data: ideaA, error: ideaAErr } = await supabase
    .from('ideas')
    .insert({ user_id: userId, raw_content: ideaAContent, status: 'raw' })
    .select('id')
    .single()
  assert(!ideaAErr && ideaA, ideaAErr?.message ?? 'idea A failed')

  const { data: ideaB, error: ideaBErr } = await supabase
    .from('ideas')
    .insert({ user_id: userId, raw_content: ideaBContent, status: 'raw' })
    .select('id')
    .single()
  assert(!ideaBErr && ideaB, ideaBErr?.message ?? 'idea B failed')

  const ideaAId = ideaA.id as string
  const ideaBId = ideaB.id as string

  const { data: thread, error: threadErr } = await supabase
    .from('threads')
    .insert({
      user_id: userId,
      title: 'Bizwit analyst workflow',
      domain_terms: [],
      capture_count: 2,
      status: 'active',
    })
    .select('id')
    .single()
  assert(!threadErr && thread, threadErr?.message ?? 'thread failed')
  const threadId = thread.id as string

  const { error: memErr } = await supabase.from('thread_memberships').insert([
    {
      thread_id: threadId,
      idea_id: ideaAId,
      user_id: userId,
      position: 1,
      assignment_source: 'override',
      confirmed_at: new Date().toISOString(),
      confirmed_by: 'override',
    },
    {
      thread_id: threadId,
      idea_id: ideaBId,
      user_id: userId,
      position: 2,
      assignment_source: 'override',
      confirmed_at: new Date().toISOString(),
      confirmed_by: 'override',
    },
  ])
  assert(!memErr, memErr?.message ?? 'memberships failed')

  const claimText =
    'Excel rebuild cycles are the falsifier for analyst workflow value in the Bizwit demo.'
  const { error: edgeErr } = await supabase.from('knowledge_graph_edges').insert({
    user_id: userId,
    source_idea_id: ideaBId,
    target_idea_id: ideaAId,
    relationship_type: 'tests',
    strength_score: 0.88,
    origin: 'connector',
    contradiction: false,
    insight: claimText,
    insight_score: 0.85,
  })
  assert(!edgeErr, edgeErr?.message ?? 'edge insert failed')

  const generated = await runThreadEntailedC({
    supabase,
    userId,
    threadId,
    triggerIdeaId: ideaBId,
  })
  assert(generated?.status === 'pending', 'expected pending entailed claim')
  assert(
    normalizeEntailedClaimKey(generated!.claim_text) ===
      normalizeEntailedClaimKey(claimText),
    'graph path should surface edge insight'
  )

  const kept = await applyEntailedClaimVerdict({
    supabase,
    userId,
    threadId,
    entailedClaimId: generated!.id,
    verdict: 'keep',
  })
  assert(kept.ok && kept.conjecture?.claim_text, 'keep should create conjecture')

  const { data: conjectures } = await supabase
    .from('thread_working_conjectures')
    .select('id')
    .eq('thread_id', threadId)
    .eq('user_id', userId)
  assert((conjectures ?? []).length === 1, 'one working conjecture after keep')

  const { data: killedRow, error: seedErr } = await supabase
    .from('thread_entailed_claims')
    .insert({
      thread_id: threadId,
      user_id: userId,
      claim_text: 'Manual spreadsheet exports still gate analyst adoption.',
      premise_idea_ids: [ideaAId, ideaBId],
      status: 'pending',
    })
    .select('id')
    .single()
  assert(!seedErr && killedRow, seedErr?.message ?? 'seed pending failed')

  const killed = await applyEntailedClaimVerdict({
    supabase,
    userId,
    threadId,
    entailedClaimId: killedRow.id as string,
    verdict: 'kill',
  })
  assert(killed.ok, 'kill should succeed')

  const { data: stillPending } = await supabase
    .from('thread_entailed_claims')
    .select('id')
    .eq('thread_id', threadId)
    .eq('status', 'pending')
  assert((stillPending ?? []).length === 0, 'no pending after kill')

  await runThreadResearchUpdate({
    supabase,
    userId,
    threadId,
    triggerIdeaId: ideaBId,
    captureText: ideaBContent,
  })

  const { data: afterResearch } = await supabase
    .from('thread_entailed_claims')
    .select('id, status')
    .eq('thread_id', threadId)
    .order('created_at', { ascending: false })
  assert((afterResearch ?? []).length >= 2, 'research update should not remove rows')

  console.log('[phase-threads-entailed-c] ok — graph generate, keep, kill, no Anthropic')
}

main().catch((err) => {
  console.error('[phase-threads-entailed-c] failed:', err)
  process.exit(1)
})
