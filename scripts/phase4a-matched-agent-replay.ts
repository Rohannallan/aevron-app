/**
 * Phase 4a fix (revised): replay the existing Executor April session through
 * the matched-agent write path. Real second generation call — Executor's
 * runExecutor with persist:false, session as context. Does not regenerate
 * Explorer's reply.
 *
 *   npx tsx scripts/phase4a-matched-agent-replay.ts
 */
import { createHash } from 'crypto'
import { config } from 'dotenv'
import { createClient } from '@supabase/supabase-js'
import {
  maybeWriteExplorerLiveFromRaceWon,
  shouldWriteExplorerLiveFromRaceWon,
} from '../lib/exploration/explorer-live-development'
import { looksLikeCopyableArtifact } from '../lib/exploration/copy-artifact'

config({ path: '.env.local' })

const USER_ID = (process.env.E2E_USER_ID ?? '')
const IDEA_ID = '00000000-0000-4000-8000-000000000001'
const SESSION_ID = '00000000-0000-4000-8000-000000000002'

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

function looksLikeParsedExplorerGarbage(row: {
  opening_paragraph: string | null
  suggested_angles: string | null
  questions_to_explore: string[] | null
}): boolean {
  const opening = row.opening_paragraph ?? ''
  const angles = row.suggested_angles ?? ''
  const questions = row.questions_to_explore ?? []
  const headingOnlyOpening = /^\*\*[^*]+\*\*\s*$/.test(opening.trim())
  const scrapedFragments = questions.some(
    (q) =>
      /No ["“]?Thoughts\?/i.test(q) ||
      q.includes('**Short post') ||
      q.trim().length < 16
  )
  const seriesPremiseDump = angles.includes('**SERIES PREMISE**') || angles.includes('\n---\n')
  return headingOnlyOpening || scrapedFragments || seriesPremiseDump
}

async function main() {
  const DELIVERABLE = `# Title\n\n${'word '.repeat(80)}\n\nPara two with more words to satisfy long-form.\n\nPara three still going.`
  assert(
    shouldWriteExplorerLiveFromRaceWon({
      ideaId: 'x',
      ideaPersistDecision: 'mint',
      groundingOutcome: 'tier1_caught',
      matchingAgent: 'executor',
      content: DELIVERABLE,
    }),
    'mint + race-won + artifact should write'
  )
  assert(
    !shouldWriteExplorerLiveFromRaceWon({
      ideaId: 'x',
      ideaPersistDecision: 'reply_only',
      groundingOutcome: 'tier1_caught',
      matchingAgent: 'executor',
      content: DELIVERABLE,
    }),
    'idea persist_decision reply_only is not a mint'
  )
  assert(
    !shouldWriteExplorerLiveFromRaceWon({
      ideaId: null,
      ideaPersistDecision: 'mint',
      groundingOutcome: 'tier1_caught',
      matchingAgent: 'executor',
      content: DELIVERABLE,
    }),
    'no idea_id is not a mint'
  )
  assert(
    !shouldWriteExplorerLiveFromRaceWon({
      ideaId: 'x',
      ideaPersistDecision: 'mint',
      groundingOutcome: 'tier0_only',
      matchingAgent: 'executor',
      content: DELIVERABLE,
    }),
    'race-lost still skipped'
  )
  assert(
    !shouldWriteExplorerLiveFromRaceWon({
      ideaId: 'x',
      ideaPersistDecision: 'mint',
      groundingOutcome: 'tier1_caught',
      matchingAgent: null,
      content: 'Yes — that tracks. Want to pick a date?',
    }),
    'short conversational still skipped'
  )
  console.log('PASS unit gates')

  const sb = admin()
  const { data: idea, error: ideaErr } = await sb
    .from('ideas')
    .select('id, persist_decision, user_id, raw_content')
    .eq('id', IDEA_ID)
    .single()
  if (ideaErr || !idea) throw new Error(ideaErr?.message ?? 'idea missing')
  assert(idea.user_id === USER_ID, 'wrong account')
  assert(idea.persist_decision === 'mint', `idea persist_decision=${idea.persist_decision}`)

  const { data: session, error: sessionErr } = await sb
    .from('exploration_sessions')
    .select('id, persist_decision, idea_id')
    .eq('id', SESSION_ID)
    .single()
  if (sessionErr || !session) throw new Error(sessionErr?.message ?? 'session missing')
  assert(session.persist_decision === 'reply_only', 'session should still be reply_only')
  assert(session.idea_id === IDEA_ID, 'session idea mismatch')

  const { data: assistant, error: msgErr } = await sb
    .from('session_messages')
    .select('id, turn_number, content, grounding_outcome, matching_agent')
    .eq('session_id', SESSION_ID)
    .eq('role', 'assistant')
    .eq('turn_number', 1)
    .single()
  if (msgErr || !assistant) throw new Error(msgErr?.message ?? 'assistant missing')
  assert(assistant.grounding_outcome === 'tier1_caught', 'grounding')
  assert(assistant.matching_agent === 'executor', 'matching_agent')
  assert(looksLikeCopyableArtifact(assistant.content), 'copyable')

  const explorerSnapshot = assistant.content as string
  const explorerHash = createHash('sha256').update(explorerSnapshot).digest('hex')
  const explorerFirstParagraph = explorerSnapshot.split(/\n\s*\n/)[0]?.trim() ?? ''

  const { data: existingLive, error: liveErr } = await sb
    .from('developments')
    .select('id, version_number, mode_output')
    .eq('idea_id', IDEA_ID)
    .eq('triggered_by', 'explorer_live')
  if (liveErr) throw new Error(liveErr.message)

  const sessionLive = (existingLive ?? []).filter((row) => {
    const output = row.mode_output as { session_id?: string } | null
    return output?.session_id === SESSION_ID
  })
  if (sessionLive.length) {
    const ids = sessionLive.map((row) => row.id)
    const { error: delErr } = await sb.from('developments').delete().in('id', ids)
    if (delErr) throw new Error(delErr.message)
    console.log('removed prior explorer_live rows for this test session', ids)
  }

  const beforeCount = await sb
    .from('developments')
    .select('id', { count: 'exact', head: true })
    .eq('idea_id', IDEA_ID)
  const priorCount = beforeCount.count ?? 0

  const t0 = performance.now()
  const write = await maybeWriteExplorerLiveFromRaceWon({
    supabase: sb,
    ideaId: IDEA_ID,
    sessionId: SESSION_ID,
    turnNumber: 1,
    groundingOutcome: assistant.grounding_outcome,
    matchingAgent: assistant.matching_agent,
    content: assistant.content,
  })
  const wallMs = Math.round(performance.now() - t0)
  assert(write.wrote, `expected write, got ${write.reason}`)
  assert(write.matchingAgent === 'executor', `expected executor generation, got ${write.matchingAgent}`)

  const { data: afterAssistant, error: afterErr } = await sb
    .from('session_messages')
    .select('content')
    .eq('id', assistant.id)
    .single()
  if (afterErr || !afterAssistant) throw new Error(afterErr?.message ?? 'assistant reload failed')
  const afterHash = createHash('sha256').update(afterAssistant.content as string).digest('hex')
  assert(afterHash === explorerHash, 'Explorer session_messages.content must be unchanged')

  const { data: liveRow, error: rowErr } = await sb
    .from('developments')
    .select(
      'id, version_number, is_latest, triggered_by, opening_paragraph, suggested_angles, questions_to_explore, development_mode, mode_output'
    )
    .eq('id', write.developmentId!)
    .single()
  if (rowErr || !liveRow) throw new Error(rowErr?.message ?? 'new developments row missing')

  assert(liveRow.triggered_by === 'explorer_live', 'triggered_by')
  assert(liveRow.is_latest === true, 'is_latest')
  assert(
    !looksLikeParsedExplorerGarbage({
      opening_paragraph: liveRow.opening_paragraph,
      suggested_angles: liveRow.suggested_angles,
      questions_to_explore: liveRow.questions_to_explore as string[] | null,
    }),
    'columns still look like Explorer-prose scraping'
  )
  assert(
    (liveRow.opening_paragraph ?? '').trim() !== explorerFirstParagraph,
    'opening_paragraph must not be Explorer first paragraph'
  )
  assert((liveRow.opening_paragraph ?? '').length >= 80, 'opening_paragraph too thin')
  assert((liveRow.suggested_angles ?? '').length >= 80, 'suggested_angles too thin')
  const questions = (liveRow.questions_to_explore as string[] | null) ?? []
  assert(questions.length >= 1, 'questions_to_explore empty')
  assert(
    questions.every((q) => q.trim().length >= 20 && q.includes(' ') && !q.includes('**Short post')),
    'questions_to_explore still look scraped'
  )

  const modeOutput = liveRow.mode_output as {
    matching_agent?: string
    agent_output?: { artifact_type?: string }
    generation_ms?: number
  } | null
  assert(modeOutput?.matching_agent === 'executor', 'mode_output.matching_agent')
  assert(
    typeof modeOutput?.agent_output?.artifact_type === 'string',
    'mode_output.agent_output must be Executor structured output'
  )

  const noIdea = await maybeWriteExplorerLiveFromRaceWon({
    supabase: sb,
    ideaId: null,
    sessionId: SESSION_ID,
    turnNumber: 2,
    groundingOutcome: 'tier1_caught',
    matchingAgent: 'executor',
    content: assistant.content,
  })
  assert(!noIdea.wrote && noIdea.reason === 'no_idea', `reply-only: ${noIdea.reason}`)

  const lost = await maybeWriteExplorerLiveFromRaceWon({
    supabase: sb,
    ideaId: IDEA_ID,
    sessionId: SESSION_ID,
    turnNumber: 2,
    groundingOutcome: 'tier0_only',
    matchingAgent: 'executor',
    content: assistant.content,
  })
  assert(!lost.wrote && lost.reason === 'race_not_won', `race-lost: ${lost.reason}`)

  const short = await maybeWriteExplorerLiveFromRaceWon({
    supabase: sb,
    ideaId: IDEA_ID,
    sessionId: SESSION_ID,
    turnNumber: 2,
    groundingOutcome: 'tier1_caught',
    matchingAgent: null,
    content: 'Yes — that tracks. Want to pick a date?',
  })
  assert(!short.wrote && short.reason === 'not_deliverable', `short: ${short.reason}`)

  const afterNeg = await sb
    .from('developments')
    .select('id', { count: 'exact', head: true })
    .eq('idea_id', IDEA_ID)
  assert((afterNeg.count ?? 0) === priorCount + 1, 'negatives must not insert extra rows')

  const report = {
    write,
    wall_clock_ms: wallMs,
    generation_ms: write.generationMs ?? modeOutput?.generation_ms ?? null,
    input_tokens: write.inputTokens ?? null,
    output_tokens: write.outputTokens ?? null,
    estimated_usd: write.estimatedUsd ?? null,
    model: 'claude-sonnet-4-6',
    pricing: { input_usd_per_mtok: 3, output_usd_per_mtok: 15 },
    explorer_content_unchanged: true,
    explorer_sha256: explorerHash,
    artifact_type: modeOutput?.agent_output?.artifact_type ?? null,
    opening_paragraph: liveRow.opening_paragraph,
    suggested_angles: liveRow.suggested_angles,
    questions_to_explore: questions,
    development_id: liveRow.id,
    version_number: liveRow.version_number,
  }
  console.log('PASS matched-agent replay + negatives')
  console.log(JSON.stringify(report, null, 2))
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
