/**
 * Seed a dedicated tst user + three sessions for visual review-panel verification.
 * Prints credentials to stdout. Do not use production thinker accounts.
 *
 *   npx tsx scripts/phase3f-iii-visual-seed.ts
 */
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'

config({ path: '.env.local' })

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}

const RICH_EXTRACTION = {
  session_thesis:
    'You decided existing customers should get the membership first, at a price that does not need a public waitlist to feel real.',
  new_ideas: [
    {
      content:
        'Launch a $49/month membership for people who already bought, before any public waitlist.',
      source_session_id: 'pending',
    },
    {
      content: 'Write the first three emails as a tight sequence, not a drip campaign.',
      source_session_id: 'pending',
    },
  ],
  position_updates: [],
  resolved_contradictions: [
    {
      idea_id_a: '00000000-0000-0000-0000-000000000001',
      idea_id_b: '00000000-0000-0000-0000-000000000002',
      resolution_note: 'The waitlist can wait; the first group needs a reason to talk first.',
    },
  ],
  strengthened_edges: [{ source_idea_id: 'a', target_idea_id: 'b', reason: 'sequence' }],
  thinker_pattern_notes: [
    {
      pattern_type: 'strength' as const,
      description: 'You keep returning to existing customers as the tighter starting set.',
    },
  ],
}

const THESIS_ONLY = {
  session_thesis: 'You circled the same launch question and left it open.',
  new_ideas: [],
  position_updates: [],
  resolved_contradictions: [],
  strengthened_edges: [],
  thinker_pattern_notes: [],
}

async function seedCompleted(
  sb: ReturnType<typeof admin>,
  userId: string,
  label: string,
  extraction: typeof RICH_EXTRACTION | typeof THESIS_ONLY
) {
  const idea = await sb
    .from('ideas')
    .insert({
      user_id: userId,
      raw_content: `${label} idea`,
      status: 'tagged',
      persist_decision: 'mint',
    })
    .select('id')
    .single()
  if (idea.error || !idea.data) throw new Error(idea.error?.message ?? 'idea')

  const session = await sb
    .from('exploration_sessions')
    .insert({
      user_id: userId,
      idea_id: idea.data.id,
      entry_angle: label,
      entry_type: 'question',
      status: 'completed',
      turn_count: 1,
      ended_at: new Date().toISOString(),
      extraction_output: {
        ...extraction,
        new_ideas: extraction.new_ideas.map((item) => ({
          ...item,
          source_session_id: 'pending',
        })),
      },
      session_summary: extraction.session_thesis,
    })
    .select('id')
    .single()
  if (session.error || !session.data) throw new Error(session.error?.message ?? 'session')

  const sid = session.data.id as string
  const patched = {
    ...extraction,
    new_ideas: extraction.new_ideas.map((item) => ({
      ...item,
      source_session_id: sid,
    })),
  }
  await sb.from('exploration_sessions').update({ extraction_output: patched }).eq('id', sid)
  return { sessionId: sid, ideaId: idea.data.id as string }
}

async function seedActive(sb: ReturnType<typeof admin>, userId: string, label: string) {
  const idea = await sb
    .from('ideas')
    .insert({
      user_id: userId,
      raw_content: `${label} idea`,
      status: 'tagged',
      persist_decision: 'mint',
    })
    .select('id')
    .single()
  if (idea.error || !idea.data) throw new Error(idea.error?.message ?? 'idea')

  const session = await sb
    .from('exploration_sessions')
    .insert({
      user_id: userId,
      idea_id: idea.data.id,
      entry_angle: label,
      entry_type: 'question',
      status: 'active',
      turn_count: 1,
    })
    .select('id')
    .single()
  if (session.error || !session.data) throw new Error(session.error?.message ?? 'session')
  const sessionId = session.data.id as string

  await sb.from('session_messages').insert([
    {
      session_id: sessionId,
      user_id: userId,
      role: 'user',
      content:
        'I want to launch a $49 membership for existing customers first, before any public waitlist. That is a new offer, not a restatement.',
      turn_number: 1,
    },
    {
      session_id: sessionId,
      user_id: userId,
      role: 'assistant',
      content: 'Starting with people who already bought is the tighter path.',
      turn_number: 1,
    },
  ])
  return { sessionId, ideaId: idea.data.id as string }
}

async function main() {
  const sb = admin()
  const stamp = Date.now()
  const email = `tst-phase3f-iii-ui-${stamp}@aevron.test`
  const password = `Tst3fUi-${stamp}!aevron`
  const { data: created, error } = await sb.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  if (error || !created.user) throw new Error(error?.message ?? 'createUser')
  await sb.from('user_profiles').insert({
    user_id: created.user.id,
    onboarding_completed: true,
    display_name: 'Tessa',
  })

  const rich = await seedCompleted(
    sb,
    created.user.id,
    'Visual: membership before waitlist',
    RICH_EXTRACTION
  )
  const thesis = await seedCompleted(
    sb,
    created.user.id,
    'Visual: thesis-only wrap',
    THESIS_ONLY
  )
  const live = await seedActive(
    sb,
    created.user.id,
    'Visual: end-session processing'
  )

  console.log(JSON.stringify({
    email,
    password,
    richSession: rich.sessionId,
    thesisSession: thesis.sessionId,
    liveSession: live.sessionId,
  }, null, 2))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
