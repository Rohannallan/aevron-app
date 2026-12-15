import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { completedExtractionMessages, validateGraphResolutions, type ResolutionCandidate } from '../lib/exploration/graph-resolution'
import type { SessionMessage } from '../app/agents/explorer-types'

const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const user = uuid(1), other = uuid(2), session = uuid(10)
const a = uuid(20), b = uuid(21), c = uuid(22), foreign = uuid(23)
const ab = uuid(30), ac = uuid(31), foreignEdge = uuid(32), unrelated = uuid(33)
const quote = 'The two results use different boundary conditions, so there is no conflict.'
const candidate: ResolutionCandidate = { edge_id: ab, idea_id_a: a, idea_id_b: b,
  content_a: 'Local uniqueness', content_b: 'Two global solutions',
  relationship_type: 'contradicts', contradiction: true, contradiction_reason: 'Uniqueness versus multiplicity' }

function testResolutionValidation() {
  const messages = [
    { role: 'user', turn_number: 2, content: quote, stream_status: 'complete' },
    { role: 'assistant', turn_number: 2, content: 'Agreed.', stream_status: 'complete' },
    { role: 'user', turn_number: 3, content: 'An unfinished turn', stream_status: 'complete' },
    { role: 'assistant', turn_number: 3, content: 'An interrupted assertion', stream_status: 'partial' },
  ] as SessionMessage[]
  const valid = { edge_id: ab, evidence_turn: 2, evidence_quote: quote, resolution_note: 'Different scope.' }
  const result = validateGraphResolutions([valid, valid, null, 'bad', { ...valid, edge_id: foreignEdge },
    { ...valid, evidence_quote: 'Agreed.' }, { ...valid, evidence_turn: 3 },
    { ...valid, evidence_turn: '2' }, { ...valid, resolution_note: '' }], [candidate], messages)
  assert.equal(result.length, 1)
  assert.deepEqual(result[0].snapshot, candidate)
  const spoofed = validateGraphResolutions([{ ...valid, idea_id_a: foreign }], [candidate], messages)
  assert.equal(spoofed[0].idea_id_a, a, 'derive endpoints, never trust model-supplied IDs')
  assert.deepEqual(completedExtractionMessages(messages).map((message) => message.turn_number), [2, 2])
  assert.deepEqual(validateGraphResolutions([valid], [], messages), [])
  assert.deepEqual(validateGraphResolutions([valid], [candidate], messages.slice(0, 1)), [])
}

export async function testGraphResolutionIntegrity() {
  testResolutionValidation()
  const db = new PGlite()
  try {
    await db.exec(`
      CREATE SCHEMA auth;
      CREATE ROLE authenticated;
      CREATE ROLE service_role;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.user_id', true), '')::uuid $$;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      INSERT INTO auth.users VALUES ('${user}'), ('${other}');
      CREATE TABLE ideas(id uuid PRIMARY KEY, user_id uuid REFERENCES auth.users ON DELETE CASCADE, raw_content text, contradiction_flag boolean DEFAULT false);
      CREATE TABLE exploration_sessions(id uuid PRIMARY KEY, user_id uuid REFERENCES auth.users, idea_id uuid REFERENCES ideas,
        status text DEFAULT 'active', deleted_at timestamptz, ended_at timestamptz);
      CREATE TABLE session_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id uuid REFERENCES exploration_sessions ON DELETE CASCADE,
        user_id uuid REFERENCES auth.users, role text, content text, turn_number integer, stream_status text, retrieved_idea_ids uuid[]);
      CREATE TABLE knowledge_graph_edges(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES auth.users ON DELETE CASCADE,
        source_idea_id uuid REFERENCES ideas ON DELETE CASCADE, target_idea_id uuid REFERENCES ideas ON DELETE CASCADE,
        relationship_type text NOT NULL, contradiction boolean DEFAULT false, contradiction_reason text, archived_at timestamptz, insight text,
        UNIQUE(source_idea_id, target_idea_id));
      INSERT INTO ideas(id,user_id,raw_content) VALUES ('${a}','${user}','Local uniqueness'),
        ('${b}','${user}','Two global solutions'),('${c}','${user}','Another open issue'),('${foreign}','${other}','Foreign content');
      INSERT INTO exploration_sessions(id,user_id,idea_id) VALUES ('${session}','${user}','${a}');
      INSERT INTO knowledge_graph_edges(id,user_id,source_idea_id,target_idea_id,relationship_type,contradiction,contradiction_reason)
        VALUES ('${ab}','${user}','${a}','${b}','contradicts',true,'Uniqueness versus multiplicity'),
        ('${ac}','${user}','${a}','${c}','contradicts',false,'Another conflict'),
        ('${foreignEdge}','${user}','${b}','${foreign}','contradicts',true,'Bad legacy owner'),
        ('${unrelated}','${user}','${c}','${b}','similar',false,null);
      SELECT set_config('test.user_id','${user}',false);
    `)
    await db.exec(readFileSync(new URL('../supabase/migrations/041_ideas_connection_count.sql', import.meta.url), 'utf8'))
    await db.exec(readFileSync(new URL('../supabase/migrations/20260914090000_explorer_graph_resolution.sql', import.meta.url), 'utf8'))
    const flags = async () => (await db.query<{ id: string; contradiction_flag: boolean }>(
      'SELECT id,contradiction_flag FROM ideas ORDER BY id')).rows.map((row) => row.contradiction_flag)
    assert.deepEqual(await flags(), [true, true, true, false], 'ignore foreign-owned endpoints even with a spoofed edge user_id')
    await db.query(`INSERT INTO session_messages(session_id,user_id,role,content,turn_number,stream_status,retrieved_idea_ids)
      VALUES ($1,$2,'user',$3,2,'complete',$4),($1,$2,'assistant','Agreed.',2,'streaming',$4)`, [session, user, quote, [a, b]])
    await assert.rejects(db.query('SELECT begin_explorer_session_end($1)', [session]), /current response/)
    await db.query("UPDATE session_messages SET stream_status='complete' WHERE role='assistant'")
    await db.query("SELECT set_config('test.user_id',$1,false)", [other])
    await assert.rejects(db.query('SELECT begin_explorer_session_end($1)', [session]), /Session not found/)
    await db.query("SELECT set_config('test.user_id',$1,false)", [user])
    const end = async () => (await db.query<{ ok: boolean }>('SELECT begin_explorer_session_end($1) AS ok', [session])).rows[0].ok
    assert.equal(await end(), true)
    assert.equal(await end(), false, 'only one background extraction is dispatched')
    const resolve = async (edgeId = ab, snapshot = candidate, evidence = quote, owner = user) =>
      (await db.query<{ ok: boolean }>('SELECT resolve_explorer_graph_edge($1,$2,$3,$4,$5,$6,$7) AS ok',
        [session, owner, edgeId, 'Different boundary conditions.', 2, evidence, snapshot])).rows[0].ok
    const snapshot = async (edgeId: string): Promise<ResolutionCandidate> => (await db.query<{ value: ResolutionCandidate }>(`
      SELECT jsonb_build_object('edge_id',e.id,'idea_id_a',e.source_idea_id,'idea_id_b',e.target_idea_id,
        'content_a',a.raw_content,'content_b',b.raw_content,'relationship_type',e.relationship_type,
        'contradiction',e.contradiction,'contradiction_reason',e.contradiction_reason) AS value
      FROM knowledge_graph_edges e JOIN ideas a ON a.id=e.source_idea_id JOIN ideas b ON b.id=e.target_idea_id WHERE e.id=$1`, [edgeId])).rows[0].value
    await assert.rejects(resolve(ab, candidate, 'Agreed.'), /retained user evidence/)
    await assert.rejects(resolve(ab, candidate, quote, other), /Session not found/)
    assert.equal(await resolve(ab, { ...candidate, content_a: 'Stale content' }), false)
    assert.equal(await resolve(ab, { ...candidate, contradiction_reason: 'Changed reason' }), false)
    assert.equal(await resolve(foreignEdge, await snapshot(foreignEdge)), false)
    assert.equal(await resolve(unrelated, await snapshot(unrelated)), false)
    assert.equal(await resolve(ac, await snapshot(ac)), false, 'both endpoints must be session-referenced')
    await db.query('UPDATE knowledge_graph_edges SET archived_at=now() WHERE id=$1', [ab])
    assert.equal(await resolve(), false, 'do not rewrite pre-archived relations')
    await db.query('UPDATE knowledge_graph_edges SET archived_at=null WHERE id=$1', [ab])
    assert.equal(await resolve(), true)
    assert.deepEqual(await flags(), [true, false, true, false], 'another open contradiction keeps the shared node flagged')
    assert.equal(await resolve(), true, 'idempotent retry does not add another audit entry')
    const edge = async () => (await db.query<{ archived: boolean; contradiction: boolean; contradiction_reason: string | null; resolution_id: string | null }>(
      'SELECT archived_at IS NOT NULL AS archived,contradiction,contradiction_reason,resolution_id FROM knowledge_graph_edges WHERE id=$1', [ab])).rows[0]
    const resolved = await edge()
    assert.equal(resolved.archived, true)
    assert.equal(resolved.contradiction, false)
    assert.equal(resolved.contradiction_reason, null)
    assert.ok(resolved.resolution_id)
    await db.query("UPDATE knowledge_graph_edges SET archived_at=null,contradiction=true,contradiction_reason='stale analyser' WHERE id=$1", [ab])
    assert.deepEqual(await edge(), resolved, 'a stale background update cannot reopen or rewrite the resolution')
    await db.query(`INSERT INTO knowledge_graph_edges(user_id,source_idea_id,target_idea_id,relationship_type,archived_at)
      VALUES ($1,$2,$3,'entity_linked',null) ON CONFLICT(source_idea_id,target_idea_id)
      DO UPDATE SET archived_at=excluded.archived_at,relationship_type=excluded.relationship_type`, [user, a, b])
    assert.deepEqual(await edge(), resolved, 'automatic entity upsert also respects the marker')
    await db.query("UPDATE knowledge_graph_edges SET insight='User-edited explanation' WHERE id=$1", [ab])
    assert.equal((await db.query<{ insight: string }>('SELECT insight FROM knowledge_graph_edges WHERE id=$1', [ab])).rows[0].insight,
      'User-edited explanation', 'resolution must not discard explicit metadata edits')
    const audit = await db.query<{ count: number; note: string }>('SELECT count(*)::int AS count,min(resolution_note) AS note FROM explorer_graph_resolutions')
    assert.equal(audit.rows[0].count, 1)
    assert.equal(audit.rows[0].note, 'Different boundary conditions.')
    assert.equal((await db.query<{ allowed: boolean }>(`SELECT has_function_privilege('authenticated',
      'resolve_explorer_graph_edge(uuid,uuid,uuid,text,integer,text,jsonb)', 'EXECUTE') AS allowed`)).rows[0].allowed, false,
      'graph mutation RPC is not directly callable by browser clients')
    await db.exec('GRANT USAGE ON SCHEMA auth TO authenticated; SET ROLE authenticated;')
    assert.equal((await db.query<{ count: number }>('SELECT count(*)::int AS count FROM explorer_graph_resolutions')).rows[0].count, 1)
    await db.query("SELECT set_config('test.user_id',$1,false)", [other])
    assert.equal((await db.query<{ count: number }>('SELECT count(*)::int AS count FROM explorer_graph_resolutions')).rows[0].count, 0,
      'resolution evidence is visible only to its owner')
    await db.exec('RESET ROLE;')
    await db.query("SELECT set_config('test.user_id',$1,false)", [user])
    await db.query('UPDATE session_messages SET retrieved_idea_ids=$1', [[a, b, c]])
    assert.equal(await resolve(ac, await snapshot(ac)), true)
    assert.deepEqual(await flags(), [false, false, false, false], 'resolving the last active edge clears flags')
    // Explicit user restoration clears only the live marker, not the audit.
    await db.query('UPDATE knowledge_graph_edges SET archived_at=null,resolution_id=null WHERE id=$1', [ab])
    assert.deepEqual(await flags(), [true, true, false, false], 'restored contradicts type is still a contradiction even if boolean is false')
    assert.ok(!(await resolve()), 'a late retry cannot override an explicit restore')
    assert.equal((await edge()).archived, false)
    await db.query('DELETE FROM exploration_sessions WHERE id=$1', [session])
    assert.equal((await db.query<{ count: number }>('SELECT count(*)::int AS count FROM explorer_graph_resolutions')).rows[0].count, 2,
      'graph resolution audit survives source-session deletion')
    await db.query('DELETE FROM knowledge_graph_edges WHERE id=$1', [ab])
    assert.deepEqual(await flags(), [false, false, false, false], 'deletion refreshes flags too')
    await db.query('DELETE FROM ideas WHERE id=$1', [a])
    assert.equal((await db.query<{ count: number }>('SELECT count(*)::int AS count FROM explorer_graph_resolutions')).rows[0].count, 0,
      'idea cascade deletes a still-resolved edge and its audit without a circular-FK failure')
    await db.query('DELETE FROM auth.users WHERE id=$1', [user])
    console.log('✓ graph resolution: evidence, scope, ownership, stale snapshots, relation archive, aggregate flags, audit, automatic reopen protection, explicit restore, session-end lock')
  } finally {
    await db.close()
  }
}
