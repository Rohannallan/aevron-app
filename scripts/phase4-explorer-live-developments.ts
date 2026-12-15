/**
 * Phase 4a/4b verification: explorer_live write gates + version bump + thread join.
 * Uses a stubbed matched-agent generate so this script does not spend API credits.
 * Live Executor generation quality: scripts/phase4a-matched-agent-replay.ts
 *
 *   npx tsx scripts/phase4-explorer-live-developments.ts
 */
import { readFileSync } from 'fs'
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import {
  isExplorerLiveDeliverableShaped,
  isExplorerLiveSessionEndSubstantial,
  maybeWriteExplorerLiveFromRaceWon,
  maybeWriteExplorerLiveFromSessionEnd,
  shouldWriteExplorerLiveFromRaceWon,
  type GenerateMatchedDevelopment,
} from '../lib/exploration/explorer-live-development'
import { looksLikeCopyableArtifact } from '../lib/exploration/copy-artifact'
import { loadDevelopmentsForThreadIdeas } from '../lib/threads/developments'

config({ path: '.env.local' })

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg)
}

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  )
}

const DELIVERABLE = `# January campaign

title: Returning-customer launch

The January campaign should open with a two-email sequence to people who bought last year, then send them to a landing page that restates the offer in one sentence. The first email names the specific product they already used. The second email is a deadline, not a reminder. The landing page does not introduce a new story.

## Email one
Lead with the product they already know. One offer. One click. No new brand narrative.

## Email two
A five-day close. Restate the same offer. Do not add a second SKU.

## Landing page
Hero restates email one. Proof is last year's buyers, not a generic testimonial. CTA is the same phrase as the subject line.`

const SHORT_REPLY = 'Yes — that tracks. Want to pick a date?'

const STUB_OPENING = 'Structured opening from the matched output agent.'
const STUB_ANGLES =
  'Angle 1: returning buyers first.\n\nAngle 2: the offer stays one sentence.\n\nAngle 3: freeze adjacent campaigns.'
const STUB_QUESTIONS = [
  'What is the first email named after?',
  'What deadline does email two use?',
  'What proof sits on the landing page?',
]

const stubGenerate: GenerateMatchedDevelopment = async ({ matchingAgent }) => ({
  opening_paragraph: STUB_OPENING,
  suggested_angles: STUB_ANGLES,
  questions_to_explore: STUB_QUESTIONS,
  development_mode: 'generative',
  matching_agent: matchingAgent,
  generation_ms: 0,
  input_tokens: null,
  output_tokens: null,
  estimated_usd: null,
  agent_output: { stub: true, matching_agent: matchingAgent },
})

async function countDevs(
  sb: ReturnType<typeof admin>,
  ideaId: string
): Promise<number> {
  const { count, error } = await sb
    .from('developments')
    .select('id', { count: 'exact', head: true })
    .eq('idea_id', ideaId)
  if (error) throw new Error(error.message)
  return count ?? 0
}

async function latestDev(sb: ReturnType<typeof admin>, ideaId: string) {
  const { data, error } = await sb
    .from('developments')
    .select('id, version_number, is_latest, triggered_by, opening_paragraph, suggested_angles, questions_to_explore, mode_output')
    .eq('idea_id', ideaId)
    .eq('is_latest', true)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data
}

async function allDevs(sb: ReturnType<typeof admin>, ideaId: string) {
  const { data, error } = await sb
    .from('developments')
    .select('id, version_number, is_latest, triggered_by')
    .eq('idea_id', ideaId)
    .order('version_number', { ascending: true })
  if (error) throw new Error(error.message)
  return data ?? []
}

async function main() {
  const explorerSrc = readFileSync('app/agents/explorer.ts', 'utf8')
  assert(
    !explorerSrc.includes('await maybeWriteExplorerLiveFromRaceWon'),
    'race-won write must not be awaited on the stream path'
  )
  assert(
    /controller\.close\(\)[\s\S]*waitUntil\(/.test(explorerSrc),
    'race-won write must be scheduled with waitUntil after controller.close()'
  )
  const endSrc = readFileSync('app/api/exploration/sessions/[id]/end/route.ts', 'utf8')
  assert(
    !endSrc.includes('await maybeWriteExplorerLiveFromSessionEnd'),
    'session-end write must not be awaited on the end-session response'
  )
  assert(
    endSrc.includes('void maybeWriteExplorerLiveFromSessionEnd'),
    'session-end write must be fire-and-forget like Tagger'
  )
  console.log('PASS request-path is fire-and-forget')

  assert(looksLikeCopyableArtifact(DELIVERABLE), 'fixture must be deliverable-shaped')
  assert(!looksLikeCopyableArtifact(SHORT_REPLY), 'short reply must not look like an artifact')

  assert(
    shouldWriteExplorerLiveFromRaceWon({
      ideaId: 'idea',
      ideaPersistDecision: 'mint',
      groundingOutcome: 'tier1_caught',
      matchingAgent: 'executor',
      content: DELIVERABLE,
    }),
    'race-won + executor + artifact must write'
  )
  assert(
    !shouldWriteExplorerLiveFromRaceWon({
      ideaId: null,
      ideaPersistDecision: 'mint',
      groundingOutcome: 'tier1_caught',
      matchingAgent: 'executor',
      content: DELIVERABLE,
    }),
    'reply-only / no mint must not write'
  )
  assert(
    !shouldWriteExplorerLiveFromRaceWon({
      ideaId: 'idea',
      ideaPersistDecision: 'reply_only',
      groundingOutcome: 'tier1_caught',
      matchingAgent: 'executor',
      content: DELIVERABLE,
    }),
    'session-style reply_only on the idea is not a mint'
  )
  assert(
    !shouldWriteExplorerLiveFromRaceWon({
      ideaId: 'idea',
      ideaPersistDecision: 'mint',
      groundingOutcome: 'tier0_only',
      matchingAgent: 'executor',
      content: DELIVERABLE,
    }),
    'race-lost must not write'
  )
  assert(
    !shouldWriteExplorerLiveFromRaceWon({
      ideaId: 'idea',
      ideaPersistDecision: 'mint',
      groundingOutcome: 'tier1_caught',
      matchingAgent: null,
      content: SHORT_REPLY,
    }),
    'short conversational race-won must not write'
  )
  assert(
    !isExplorerLiveDeliverableShaped('validator', DELIVERABLE),
    'validator discipline is not a development'
  )
  assert(
    !isExplorerLiveSessionEndSubstantial({
      ideaId: 'idea',
      ideaPersistDecision: 'mint',
      extraction: {
        session_thesis: 'Session completed.',
        new_ideas: [],
        position_updates: [],
        thinker_pattern_notes: [],
      },
      assistantContents: [SHORT_REPLY],
    }),
    'thin session-end must not write'
  )
  assert(
    isExplorerLiveSessionEndSubstantial({
      ideaId: 'idea',
      ideaPersistDecision: 'mint',
      extraction: {
        session_thesis: 'January belongs to returning buyers, not a new story.',
        new_ideas: [{ content: 'A two-email close before the landing page.', source_session_id: 's' }],
        position_updates: [],
        thinker_pattern_notes: [],
      },
      assistantContents: [SHORT_REPLY],
    }),
    'session-end with thesis + new idea is substantial'
  )
  console.log('PASS gate unit checks')

  const sb = admin()
  const { error: colErr } = await sb.from('developments').select('triggered_by').limit(1)
  if (colErr) throw new Error(`developments read failed: ${colErr.message}`)

  const { error: agentColErr } = await sb
    .from('session_messages')
    .select('matching_agent')
    .limit(1)
  if (agentColErr) {
    throw new Error(
      `BLOCKED: apply supabase/migrations/093_explorer_live_developments.sql (${agentColErr.message})`
    )
  }

  const email = `tst-phase4-${Date.now()}@aevron.test`
  const { data: created, error: createErr } = await sb.auth.admin.createUser({
    email,
    password: `Tst4a-${Date.now()}!aevron`,
    email_confirm: true,
  })
  if (createErr || !created.user) throw new Error(createErr?.message ?? 'createUser failed')
  const userId = created.user.id
  await sb.from('user_profiles').insert({
    user_id: userId,
    onboarding_completed: true,
  })
  console.log('user', email, userId)

  const ideaInsert = await sb
    .from('ideas')
    .insert([
      {
        user_id: userId,
        raw_content: 'January campaign for returning customers.',
        status: 'tagged',
        persist_decision: 'mint',
      },
      {
        user_id: userId,
        raw_content: 'A separate thought with no developments at all.',
        status: 'tagged',
        persist_decision: 'mint',
      },
      {
        user_id: userId,
        raw_content: 'Session-end crystallization of a hiring sequence.',
        status: 'tagged',
        persist_decision: 'mint',
      },
    ])
    .select('id')
  if (ideaInsert.error || !ideaInsert.data) {
    throw new Error(ideaInsert.error?.message ?? 'idea insert failed')
  }
  const [raceIdea, bareIdea, endIdea] = ideaInsert.data

  const asyncDev = await sb.from('developments').insert({
    idea_id: raceIdea.id,
    suggested_angles: 'Angle A\n\nAngle B\n\nAngle C',
    opening_paragraph: 'Async Developer opening from capture.',
    questions_to_explore: ['What is the offer?'],
    development_mode: 'generative',
    version_number: 1,
    is_latest: true,
    triggered_by: 'capture',
  })
  if (asyncDev.error) throw new Error(asyncDev.error.message)

  const sessionInsert = await sb
    .from('exploration_sessions')
    .insert({
      user_id: userId,
      idea_id: raceIdea.id,
      entry_angle: 'I want to create a campaign for January. Can you help me think through it?',
      entry_type: 'angle',
      status: 'active',
      turn_count: 1,
    })
    .select('id')
    .single()
  if (sessionInsert.error || !sessionInsert.data) {
    throw new Error(sessionInsert.error?.message ?? 'session insert failed')
  }
  const raceSessionId = sessionInsert.data.id as string

  const assistantInsert = await sb
    .from('session_messages')
    .insert({
      session_id: raceSessionId,
      user_id: userId,
      role: 'assistant',
      content: DELIVERABLE,
      turn_number: 1,
      grounding_outcome: 'tier1_caught',
      matching_agent: 'executor',
      position_bearing_precheck: 'not_applicable',
    })
    .select('id, grounding_outcome, matching_agent')
    .single()
  if (assistantInsert.error || !assistantInsert.data) {
    throw new Error(assistantInsert.error?.message ?? 'assistant insert failed')
  }
  assert(
    assistantInsert.data.grounding_outcome === 'tier1_caught',
    'simulated row must stamp tier1_caught'
  )
  assert(
    assistantInsert.data.matching_agent === 'executor',
    'simulated row must stamp matching_agent'
  )

  const raceWrite = await maybeWriteExplorerLiveFromRaceWon({
    supabase: sb,
    ideaId: raceIdea.id,
    sessionId: raceSessionId,
    turnNumber: 1,
    groundingOutcome: 'tier1_caught',
    matchingAgent: 'executor',
    content: DELIVERABLE,
    generate: stubGenerate,
  })
  assert(raceWrite.wrote, `race-won should write: ${raceWrite.reason}`)
  assert(raceWrite.versionNumber === 2, `expected v2, got ${raceWrite.versionNumber}`)

  const afterRace = await allDevs(sb, raceIdea.id)
  assert(afterRace.length === 2, `expected 2 versions, got ${afterRace.length}`)
  assert(afterRace[0].triggered_by === 'capture' && afterRace[0].is_latest === false, 'v1 must flip')
  assert(
    afterRace[1].triggered_by === 'explorer_live' && afterRace[1].is_latest === true,
    'v2 must be explorer_live latest'
  )
  const latest = await latestDev(sb, raceIdea.id)
  assert(latest?.opening_paragraph === STUB_OPENING, 'opening should come from matched agent, not Explorer reply')
  assert(latest?.suggested_angles === STUB_ANGLES, 'angles should come from matched agent')
  assert(
    (latest?.mode_output as { matching_agent?: string; agent_output?: { stub?: boolean } } | null)
      ?.matching_agent === 'executor',
    'mode_output should record the matched agent'
  )
  console.log('PASS race-won write + version bump')

  const beforeNeg = await countDevs(sb, raceIdea.id)

  const replyOnly = await maybeWriteExplorerLiveFromRaceWon({
    supabase: sb,
    ideaId: null,
    sessionId: raceSessionId,
    turnNumber: 2,
    groundingOutcome: 'tier1_caught',
    matchingAgent: 'executor',
    content: DELIVERABLE,
  })
  assert(!replyOnly.wrote && replyOnly.reason === 'no_idea', `reply-only: ${replyOnly.reason}`)

  const raceLost = await maybeWriteExplorerLiveFromRaceWon({
    supabase: sb,
    ideaId: raceIdea.id,
    sessionId: raceSessionId,
    turnNumber: 2,
    groundingOutcome: 'tier0_only',
    matchingAgent: 'executor',
    content: DELIVERABLE,
  })
  assert(!raceLost.wrote && raceLost.reason === 'race_not_won', `race-lost: ${raceLost.reason}`)

  const shortWon = await maybeWriteExplorerLiveFromRaceWon({
    supabase: sb,
    ideaId: raceIdea.id,
    sessionId: raceSessionId,
    turnNumber: 2,
    groundingOutcome: 'tier1_caught',
    matchingAgent: null,
    content: SHORT_REPLY,
  })
  assert(
    !shortWon.wrote && shortWon.reason === 'not_deliverable',
    `short conversational: ${shortWon.reason}`
  )

  assert((await countDevs(sb, raceIdea.id)) === beforeNeg, 'negative cases must not insert')
  console.log('PASS no-write: reply-only, race-lost, short conversational')

  const endSession = await sb
    .from('exploration_sessions')
    .insert({
      user_id: userId,
      idea_id: endIdea.id,
      entry_angle: 'I want to crystallize the hiring sequence.',
      entry_type: 'angle',
      status: 'active',
      turn_count: 4,
    })
    .select('id')
    .single()
  if (endSession.error || !endSession.data) {
    throw new Error(endSession.error?.message ?? 'end session insert failed')
  }
  const endSessionId = endSession.data.id as string
  await sb.from('session_messages').insert({
    session_id: endSessionId,
    user_id: userId,
    role: 'assistant',
    content: DELIVERABLE,
    turn_number: 3,
    grounding_outcome: 'not_applicable',
    matching_agent: null,
  })

  const thinEnd = await maybeWriteExplorerLiveFromSessionEnd({
    supabase: sb,
    ideaId: endIdea.id,
    sessionId: endSessionId,
    extraction: {
      session_thesis: 'Session completed.',
      new_ideas: [],
      position_updates: [],
      thinker_pattern_notes: [],
    },
  })
  assert(
    !thinEnd.wrote && thinEnd.reason === 'orchestrate_scheduled',
    `thin session-end should schedule orchestrate: ${thinEnd.reason}`
  )

  const endWrite = await maybeWriteExplorerLiveFromSessionEnd({
    supabase: sb,
    ideaId: endIdea.id,
    sessionId: endSessionId,
    generate: stubGenerate,
    extraction: {
      session_thesis: 'Hiring should wait until the January campaign is in market.',
      new_ideas: [
        {
          content: 'Freeze new roles until the returning-customer sequence ships.',
          source_session_id: endSessionId,
        },
      ],
      position_updates: [],
      thinker_pattern_notes: [],
    },
  })
  assert(
    !endWrite.wrote && endWrite.reason === 'orchestrate_scheduled',
    `session-end should schedule orchestrate: ${endWrite.reason}`
  )

  const skipDup = await maybeWriteExplorerLiveFromSessionEnd({
    supabase: sb,
    ideaId: raceIdea.id,
    sessionId: raceSessionId,
    extraction: {
      session_thesis: 'January belongs to returning buyers.',
      new_ideas: [{ content: 'Keep the sequence tight.', source_session_id: raceSessionId }],
      position_updates: [],
      thinker_pattern_notes: [],
    },
  })
  assert(
    !skipDup.wrote && skipDup.reason === 'orchestrate_scheduled',
    `session-end schedules orchestrate even after race-won: ${skipDup.reason}`
  )
  console.log('PASS session-end orchestrate scheduling')

  const thread = await sb
    .from('threads')
    .insert({
      user_id: userId,
      title: 'January campaign arc',
      live_question: 'What does January actually sell?',
    })
    .select('id')
    .single()
  if (thread.error || !thread.data) throw new Error(thread.error?.message ?? 'thread insert failed')

  const memberships = await sb.from('thread_memberships').insert([
    {
      thread_id: thread.data.id,
      idea_id: raceIdea.id,
      user_id: userId,
      position: 0,
      assignment_source: 'override',
    },
    {
      thread_id: thread.data.id,
      idea_id: bareIdea.id,
      user_id: userId,
      position: 1,
      assignment_source: 'override',
    },
  ])
  if (memberships.error) throw new Error(memberships.error.message)

  const byIdea = await loadDevelopmentsForThreadIdeas(sb, [raceIdea.id, bareIdea.id])
  const raceHistory = byIdea.get(raceIdea.id) ?? []
  const bareHistory = byIdea.get(bareIdea.id) ?? []
  assert(raceHistory.length === 2, `thread join should return 2 versions, got ${raceHistory.length}`)
  assert(
    raceHistory[0].version_number === 1 && raceHistory[1].version_number === 2,
    'versions must be ordered ascending'
  )
  assert(raceHistory[0].triggered_by === 'capture', 'v1 triggered_by capture')
  assert(raceHistory[1].triggered_by === 'explorer_live', 'v2 triggered_by explorer_live')
  assert(bareHistory.length === 0, `bare idea must be empty not error, got ${bareHistory.length}`)
  assert(!byIdea.has(bareIdea.id) || (byIdea.get(bareIdea.id) ?? []).length === 0, 'bare omitted or empty')
  console.log('PASS thread developments join (empty idea has no spinner/error — freshness fallback)')
  console.log('ALL PASS')
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
