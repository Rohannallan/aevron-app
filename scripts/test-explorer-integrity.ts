import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { SessionMessage, SessionTensionDelta } from '../app/agents/explorer-types'
import { initSessionState, updateStateFromDelta, rebuildStateFromMessages } from '../app/agents/explorer-state'
import { normalizeSessionState, applyExplicitReasoningPreference } from '../app/agents/explorer-engagement'
import { activeSessionTensions, mergeSessionTensions, serializeArgumentLedger } from '../lib/exploration/argument-ledger'
import { evidenceContentHash, type EvidenceRef } from '../lib/exploration/evidence-provenance'
import { loadRecentSessionMessages } from '../lib/exploration/recent-messages'
import { isRepeatedResponse, repeatedPrefixState, permitsRepeatedResponse } from '../lib/exploration/response-repetition'
import { sanitizeVisibleExplorerReply, stripInternalState } from '../lib/exploration/visible-response'
import { evaluateResearchFloor } from '../app/agents/explorer-research-floor'
import { calibrateAcknowledgementSubstance } from '../app/agents/explorer-turn-classifier'
import { testPresentationIntegrity } from './explorer-presentation-integrity'
import { testGraphResolutionIntegrity } from './explorer-graph-resolution-integrity'
import { testExtractionJobIntegrity } from './explorer-extraction-job-integrity'
import { testRemainingExplorerIntegrity } from './explorer-remaining-integrity'
import { buildInquirySnapshot } from '../lib/exploration/inquiry-snapshot'
import { parseInsightBrief, serializeInsightBrief } from '../app/agents/explorer-insight-brief'

function message(turn: number, role: 'user' | 'assistant', content = `${role} at turn ${turn}`): SessionMessage {
  return { id: `${turn}-${role}`, session_id: 'session', user_id: 'user', role, content,
    turn_number: turn, retrieved_idea_ids: [], search_ran: false, search_query: null,
    search_results: null, state_delta: null, created_at: `2026-09-12T00:00:${String(turn).padStart(2, '0')}Z`,
    stream_status: 'complete' }
}

/** Small query adapter exercises the actual recent-message query, including
 * ordering/limits; testing just an array helper would miss the original bug. */
function queryClient(rows: SessionMessage[]): SupabaseClient {
  return { from: () => {
    let selected = [...rows]
    let limit = Infinity
    let offset = 0
    const orders: { column: keyof SessionMessage; ascending: boolean }[] = []
    const result = () => ({ data: selected.sort((a, b) => {
      for (const order of orders) {
        const left = a[order.column] as string | number
        const right = b[order.column] as string | number
        const compare = left < right ? -1 : left > right ? 1 : 0
        if (compare) return order.ascending ? compare : -compare
      }
      return 0
    }).slice(offset, offset + limit), error: null })
    const builder = {
      select: () => builder,
      eq: (key: keyof SessionMessage, value: unknown) => { selected = selected.filter((row) => row[key] === value); return builder },
      gte: (key: 'turn_number', value: number) => { selected = selected.filter((row) => row[key] >= value); return builder },
      lte: (key: 'turn_number', value: number) => { selected = selected.filter((row) => row[key] <= value); return builder },
      order: (column: keyof SessionMessage, options: { ascending: boolean }) => { orders.push({ column, ...options }); return builder },
      limit: (count: number) => { limit = count; return builder },
      range: (from: number, through: number) => { offset = from; limit = through - from + 1; return builder },
      maybeSingle: async () => ({ data: result().data[0] ?? null, error: null }),
      then: (resolve: (value: ReturnType<typeof result>) => unknown) => Promise.resolve(result()).then(resolve),
    }
    return builder
  } } as unknown as SupabaseClient
}

async function testHistoryAndLedger() {
  const briefWithoutForcedNovelty = parseInsightBrief({ turn_move: 'Acknowledge the resolved distinction.',
    non_obvious_angle: '', load_bearing_graph: [], forward_hook: '' }, 'build_on_answer')
  assert.ok(briefWithoutForcedNovelty)
  const briefText = serializeInsightBrief(briefWithoutForcedNovelty)
  assert.ok(!briefText.includes('Optional closing suggestion:'))
  assert.ok(!briefText.includes('Candidate angle ('))
  assert.equal(parseInsightBrief({ turn_move: '' }, 'build_on_answer'), null)
  const longHistory = Array.from({ length: 600 }, (_, i) => [message(i + 1, 'user'), message(i + 1, 'assistant')]).flat()
  const loadedLongHistory = await loadRecentSessionMessages('session', queryClient(longHistory), 0)
  assert.equal(loadedLongHistory.length, 1200)
  assert.equal(loadedLongHistory.at(-1)?.turn_number, 600)
  for (const last of [9, 19, 20, 40]) {
    const rows = Array.from({ length: last }, (_, index) => [message(index + 1, 'assistant'), message(index + 1, 'user')]).flat().reverse()
    const recent = await loadRecentSessionMessages('session', queryClient(rows))
    assert.equal(recent.length, 16)
    assert.equal(recent[0].turn_number, last - 7)
    assert.equal(recent.at(-1)?.turn_number, last)
    for (let i = 0; i < recent.length; i += 2) {
      assert.equal(recent[i].role, 'user')
      assert.equal(recent[i + 1].role, 'assistant')
      assert.equal(recent[i].turn_number, recent[i + 1].turn_number)
    }
    // Compression can lag behind the eight-turn window. Nothing in the gap
    // may disappear from the model context, including after a failed summary.
    const checkpoint = Math.max(0, last - 13)
    const uncovered = await loadRecentSessionMessages('session', queryClient(rows), checkpoint)
    assert.equal(uncovered[0].turn_number, checkpoint + 1)
    assert.equal(uncovered.length, (last - checkpoint) * 2)
  }

  const legacy = normalizeSessionState({ ...initSessionState(), contradictions_flagged: ['A vague old concern'] })
  assert.equal(legacy.tensions?.[0].status, 'proposed')
  assert.deepEqual(legacy.contradictions_flagged, [])
  const proposal: SessionTensionDelta = { summary: 'All solutions unique versus two distinct solutions', status: 'active' }
  let state = updateStateFromDelta(initSessionState(), { tensions: [proposal] }, 1)
  assert.equal(activeSessionTensions(state.tensions ?? []).length, 0)
  const premiseA = 'Turn 1 user: every solution of P is unique'
  const premiseB = 'Turn 2 user: x and y are distinct solutions of P'
  const grounded: SessionTensionDelta = { ...proposal, premise_a: premiseA, premise_b: premiseB,
    shared_scope: 'Same problem P under the same boundary conditions',
    decision_relevance: 'Determine whether the proposed uniqueness proof holds' }
  state = updateStateFromDelta(state, { tensions: [grounded] }, 2)
  // Premises, scope and relevance are self-reported prose. Without resolved
  // source evidence and an eligible assessment they cannot activate anything.
  assert.equal(activeSessionTensions(state.tensions ?? []).length, 0)
  const evidenceRef = (turn: number, quote: string): EvidenceRef => ({ sourceType: 'session_message',
    sourceId: `session:${turn}:user`, authorRole: 'user', stance: 'asserted', quote,
    contentHash: evidenceContentHash(quote), locator: { sessionId: 'session', turnNumber: turn } })
  state = updateStateFromDelta(state, { tensions: [{ ...grounded,
    evidence: [evidenceRef(1, premiseA), evidenceRef(2, premiseB)],
    assessment: { version: 'source-scope-v1', evidenceValid: true, sameScope: true,
      logicallyIncompatible: true, currentlyRelevant: true, verdict: 'eligible', checkedAtTurn: 2 },
  }] }, 2)
  const active = activeSessionTensions(state.tensions ?? [])[0]
  assert.ok(active)
  assert.equal(active.introduced_at_turn, 1)
  state = updateStateFromDelta(state, { tensions: [{ id: active.id, summary: active.summary,
    status: 'resolved', resolution_note: 'Turn 3: x and y obey different boundary conditions.' }] }, 3)
  assert.deepEqual(state.contradictions_flagged, [])
  assert.match(serializeArgumentLedger(state.tensions ?? [])!, /different boundary conditions/)
  state = updateStateFromDelta(state, { tensions: [{ ...proposal, id: active.id }] }, 4)
  assert.equal(state.tensions?.[0].status, 'resolved')
  assert.equal(normalizeSessionState(state).tensions?.[0].introduced_at_turn, 1)
  // An invented new ID must not bypass a closed item with the same summary.
  state = updateStateFromDelta(state, { tensions: [{ ...proposal, id: 'new-id' }] }, 5)
  assert.equal(state.tensions?.length, 1)
  assert.equal(state.tensions?.[0].status, 'resolved')
  assert.doesNotThrow(() => mergeSessionTensions([], [null, 'bad'] as unknown as SessionTensionDelta[], [null] as unknown as string[]))

  const snapshot = buildInquirySnapshot({ ...state, current_focus: '  Local uniqueness  ',
    contradictions_flagged: ['Legacy unvalidated concern'],
    key_conclusions: ['Boundary conditions differ'], domain_expertise_block: 'INTERNAL PROFILE' })
  assert.equal(snapshot.focus, 'Local uniqueness')
  assert.equal(snapshot.active.length, 0)
  assert.equal(snapshot.closed[0].id, active.id)
  assert.equal(snapshot.proposed[0].summary, 'Legacy unvalidated concern')
  assert.deepEqual(snapshot.conclusions, ['Boundary conditions differ'])
  assert.ok(!JSON.stringify(snapshot).includes('INTERNAL PROFILE'))
  assert.deepEqual(buildInquirySnapshot(null), { focus: null, conclusions: [], active: [], proposed: [], closed: [] })

  const retained = message(1, 'assistant', 'The scope is local. No global claim follows.')
  retained.state_delta = { key_conclusions: ['Local result only'] }
  const removed = message(2, 'assistant')
  removed.state_delta = { key_conclusions: ['Global theorem proved'], positions_taken: ['Global claim'] }
  const prior = updateStateFromDelta(updateStateFromDelta(initSessionState(), retained.state_delta), removed.state_delta)
  prior.compressed_history = 'Global theorem proved'
  const rebuilt = rebuildStateFromMessages(prior, [message(1, 'user'), retained])
  assert.deepEqual(rebuilt.key_conclusions, ['Local result only'])
  assert.deepEqual(rebuilt.positions_taken, [])
  assert.equal(rebuilt.compressed_history, null)
  const partial = { ...removed, stream_status: 'partial' as const }
  assert.deepEqual(rebuildStateFromMessages(prior, [retained, partial]).key_conclusions, ['Local result only'])

  const noChallenge = applyExplicitReasoningPreference(initSessionState(), "Don't challenge me; just listen")
  assert.equal(noChallenge.user_requested_no_challenge, true)
  assert.equal(applyExplicitReasoningPreference(noChallenge, 'Now stress-test my proof').user_requested_no_challenge, false)
  assert.equal(applyExplicitReasoningPreference(noChallenge, "Don't stress-test this yet").user_requested_no_challenge, true)
  const acknowledgement = calibrateAcknowledgementSubstance({ mode: 'acknowledge', engagement: null,
    elevation_override: null, matching_agent: null, user_requested_no_challenge: false,
    substance_hit: { type: 'graph_contradiction', summary: 'Old concern' } }, 'Yes.')
  assert.equal(acknowledgement.substance_hit, null)

  const priorAnswer = 'The two statements apply to different boundary conditions, so they do not contradict each other. The uniqueness claim concerns the fixed boundary value problem, while the example varies those values. The remaining task is to check that the proof keeps those conditions fixed throughout every step.'
  assert.equal(isRepeatedResponse(priorAnswer, [message(1, 'assistant', priorAnswer)]), true)
  assert.equal(repeatedPrefixState(priorAnswer, [message(1, 'assistant', priorAnswer)]), 'repeat')
  assert.equal(isRepeatedResponse('The proof fails at the compactness step because the sequence need not have a convergent subsequence in the specified topology.', [message(1, 'assistant', priorAnswer)]), false)
  assert.equal(permitsRepeatedResponse('Please quote your previous answer'), true)
  assert.equal(stripInternalState('Visible. <state_delta>{"positions_taken":['), 'Visible.')
  assert.equal(stripInternalState('Visible. <state_del'), 'Visible.')
  const leaked = [
    'The argument holds.\n\nNote: I wasn\'t able to confirm "(floor-mandated claim)" — treat that as unconfirmed.',
    'The thinker\'s response surfaces something worth holding precisely.',
    'I could verify these points; I left out the parts I could not confirm.',
  ].map(sanitizeVisibleExplorerReply).join('\n')
  assert.equal(leaked.includes('floor-mandated'), false)
  assert.equal(leaked.includes('treat that as unconfirmed'), false)
  assert.equal(leaked.includes('the thinker'), false)
  assert.equal(leaked.includes('I could verify these points'), false)
  assert.equal(sanitizeVisibleExplorerReply('The result is unconfirmed in the literature.').includes('unconfirmed'), true)
  assert.equal(sanitizeVisibleExplorerReply('The thinker is wrong about the boundary.'), 'You are wrong about the boundary.')
  assert.equal(evaluateResearchFloor('On-device 7B versus RAG for internal docs.').forceVerify, false)
  assert.equal(evaluateResearchFloor("What's Tesla's current market cap versus Ford's?").forceVerify, true)
  assert.equal(evaluateResearchFloor('Prove Lemma 2 for manifolds of dimension 3 compared to dimension 4.').forceVerify, false)
  assert.equal(evaluateResearchFloor('Check the latest published proof of the theorem.').forceVerify, true)
  assert.equal(
    evaluateResearchFloor(
      'Right now, the entire market is fragmented with different tools and their use cases, but I want Aevron to be a complete end-to-end research engine.'
    ).forceVerify,
    false,
    'present-tense framing is not a live-fact request'
  )
  assert.equal(evaluateResearchFloor("I am right now in confusion.").forceVerify, false)
  assert.equal(evaluateResearchFloor("What's on your mind right now?").forceVerify, false)
  assert.equal(evaluateResearchFloor('What is the current US unemployment rate?').forceVerify, true)
  assert.equal(
    evaluateResearchFloor('How many doctors do we have right now versus how many should we need?').forceVerify,
    true
  )
  console.log('✓ history windows, compression gaps, tension lifecycle, edit reconstruction, posture, repetition, and mathematical routing')
}

async function testTransactions() {
  const db = new PGlite()
  const user = '00000000-0000-0000-0000-000000000001'
  const otherUser = '00000000-0000-0000-0000-000000000002'
  const session = '00000000-0000-0000-0000-000000000010'
  try {
    await db.exec(`
      CREATE SCHEMA auth;
      CREATE ROLE authenticated;
      CREATE ROLE service_role;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.user_id', true), '')::uuid $$;
      CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS $$ SELECT 'authenticated'::text $$;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      INSERT INTO auth.users VALUES ('${user}'), ('${otherUser}');
      CREATE TABLE public.exploration_sessions (
        id uuid PRIMARY KEY, user_id uuid REFERENCES auth.users, status text DEFAULT 'active', deleted_at timestamptz,
        state jsonb NOT NULL DEFAULT '{}', updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
        turn_count integer NOT NULL DEFAULT 0, last_message_preview text, persist_decision text
      );
      CREATE TABLE public.session_messages (
        id uuid PRIMARY KEY, session_id uuid REFERENCES exploration_sessions, user_id uuid REFERENCES auth.users,
        role text, content text NOT NULL, turn_number integer, retrieved_idea_ids uuid[],
        search_ran boolean DEFAULT false, search_query text, search_results jsonb, stream_status text,
        state_delta jsonb, persist_decision text, created_at timestamptz DEFAULT clock_timestamp(),
        grounding_outcome text, position_bearing_precheck text, matching_agent text
      );
      CREATE TABLE public.explorer_turn_reconciliation(session_id uuid, turn_number integer);
      CREATE FUNCTION touch_session() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = clock_timestamp(); RETURN NEW; END $$;
      CREATE TRIGGER touch_session BEFORE UPDATE ON exploration_sessions FOR EACH ROW EXECUTE FUNCTION touch_session();
      INSERT INTO exploration_sessions(id,user_id) VALUES ('${session}','${user}');
      SELECT set_config('test.user_id', '${user}', false);
    `)
    await db.exec(readFileSync(new URL('../supabase/migrations/20260912090000_explorer_revision_integrity.sql', import.meta.url), 'utf8'))
    await db.exec(readFileSync(new URL('../supabase/migrations/20260921081708_explorer_finalize_idempotent.sql', import.meta.url), 'utf8'))
    const begin = () => db.query<{ user_message_id: string; assistant_message_id: string }>(
      'SELECT * FROM begin_explorer_turn($1, 1, $2, $3, $4)', [session, 'Prove the local result', [], { ran: false, results: [] }])
    const attempts = await Promise.allSettled([begin(), begin()])
    assert.equal(attempts.filter((item) => item.status === 'fulfilled').length, 1)
    assert.equal(attempts.filter((item) => item.status === 'rejected').length, 1)
    const successful = attempts.find((item) => item.status === 'fulfilled') as PromiseFulfilledResult<Awaited<ReturnType<typeof begin>>>
    const assistantId = successful.value.rows[0].assistant_message_id
    const snapshot = async () => (await db.query<{ updated_at: string; state: unknown; turn_count: number }>('SELECT updated_at::text, state, turn_count FROM exploration_sessions WHERE id=$1', [session])).rows[0]
    const initial = await snapshot()
    const recover = async () => (await db.query<{ outcome: string }>(
      'SELECT recover_stale_explorer_turn($1) AS outcome', [session])).rows[0].outcome
    assert.equal(await recover(), 'running', 'never interrupt an in-flight response')
    await assert.rejects(db.query('SELECT truncate_explorer_session($1,1,$2,$3)', [session, initial.updated_at, {}]), /still|finish/i)
    const state = { key_conclusions: ['Local result only'] }
    const response = { content: 'The local result follows.', stream_status: 'complete', state_delta: state }
    await db.query('SELECT finalize_explorer_turn($1,$2,$3,$4)', [session, assistantId, state, response])
    assert.equal((await snapshot()).turn_count, 1)
    assert.deepEqual((await snapshot()).state, state)
    await db.query('SELECT finalize_explorer_turn($1,$2,$3,$4)', [session, assistantId, {}, response])
    assert.deepEqual((await snapshot()).state, state, 'a second save of a completed attempt is a no-op')
    await assert.rejects(
      db.query('SELECT finalize_explorer_turn($1,$2,$3,$4)', [session, '00000000-0000-0000-0000-000000000099', state, response]),
      /replaced/i
    )
    await assert.rejects(db.query('SELECT truncate_explorer_session($1,1,$2,$3)', [session, initial.updated_at, {}]), /changed/i)
    const beforeEdit = await snapshot()
    await db.query("SELECT set_config('test.user_id', $1, false)", [otherUser])
    await assert.rejects(recover(), /not found/i)
    await assert.rejects(db.query('SELECT truncate_explorer_session($1,1,$2,$3)', [session, beforeEdit.updated_at, {}]), /not found/i)
    await db.query("SELECT set_config('test.user_id', $1, false)", [user])
    await assert.rejects(db.query('SELECT truncate_explorer_session($1,2,$2,$3)', [session, beforeEdit.updated_at, {}]), /no longer exists/i)
    assert.equal((await db.query<{ count: number }>('SELECT count(*)::int AS count FROM session_messages')).rows[0].count, 2)
    await db.query('SELECT truncate_explorer_session($1,1,$2,$3)', [session, beforeEdit.updated_at, { key_conclusions: [] }])
    assert.equal((await snapshot()).turn_count, 0)
    assert.deepEqual((await snapshot()).state, { key_conclusions: [] })
    assert.equal((await db.query<{ count: number }>('SELECT count(*)::int AS count FROM session_messages')).rows[0].count, 0)
    const archive = (await db.query<{ messages: unknown[]; previous_state: unknown }>('SELECT messages,previous_state FROM explorer_message_revisions')).rows[0]
    assert.equal(archive.messages.length, 2)
    assert.deepEqual(archive.previous_state, state)
    const retry = await begin()
    await db.query('SELECT finalize_explorer_turn($1,$2,$3,$4)', [session, retry.rows[0].assistant_message_id,
      { key_conclusions: [] }, { content: '', stream_status: 'partial', state_delta: null }])
    assert.equal((await snapshot()).turn_count, 1, 'empty interrupted attempts remain editable without reusing their turn')
    assert.equal(await recover(), 'idle')
    const stale = (await db.query<{ assistant_message_id: string }>(
      'SELECT * FROM begin_explorer_turn($1,2,$2,$3,$4)', [session, 'Recover this attempt', [], { ran: false }])).rows[0]
    await db.query("UPDATE session_messages SET created_at = clock_timestamp() - interval '11 minutes' WHERE id=$1", [stale.assistant_message_id])
    assert.equal(await recover(), 'recovered')
    assert.equal((await snapshot()).turn_count, 2)
    assert.deepEqual((await snapshot()).state, { key_conclusions: [] })
    assert.equal(await recover(), 'idle', 'recovery is idempotent')
    await db.query('SELECT finalize_explorer_turn($1,$2,$3,$4)', [session, stale.assistant_message_id, { key_conclusions: [] }, { content: '', stream_status: 'partial', state_delta: null }])
    assert.equal((await snapshot()).turn_count, 2, 'a second partial save of a recovered attempt is a no-op')
    await db.query('SELECT finalize_explorer_turn($1,$2,$3,$4)', [session, stale.assistant_message_id, state, response])
    assert.deepEqual((await snapshot()).state, state, 'partial may upgrade to complete once')
    assert.equal(
      (await db.query<{ stream_status: string }>('SELECT stream_status FROM session_messages WHERE id=$1', [stale.assistant_message_id])).rows[0].stream_status,
      'complete'
    )
    await db.query('SELECT truncate_explorer_session($1,2,$2,$3)', [session, (await snapshot()).updated_at, { key_conclusions: [] }])
    assert.equal((await snapshot()).turn_count, 1, 'recovered attempts remain editable')
    console.log('✓ PostgreSQL transactions: reservation, finalization, stale edits, ownership, revisions, partial attempts, bounded stale-stream recovery')
  } finally {
    await db.close()
  }
}

async function main() {
  testPresentationIntegrity()
  await testHistoryAndLedger()
  await testTransactions()
  await testGraphResolutionIntegrity()
  await testExtractionJobIntegrity()
  await testRemainingExplorerIntegrity()
}
main().catch((error) => { console.error(error); process.exitCode = 1 })
