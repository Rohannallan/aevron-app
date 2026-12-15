import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { processExtractionJob, type ExtractionJob, type ExtractionJobProcessor } from '../lib/exploration/extraction-job-processor'
import type { ExtractionOutput } from '../app/agents/explorer-types'

const uuid = (n: number) => `10000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const user = uuid(1), other = uuid(2), session = uuid(10), legacy = uuid(11), noIdea = uuid(12)
const a = uuid(20), b = uuid(21), edge = uuid(30)
const quote = 'Local uniqueness and global multiplicity use different assumptions.'
const extraction: ExtractionOutput = { new_ideas: [], position_updates: [], strengthened_edges: [],
  resolved_contradictions: [], session_thesis: 'You distinguished local and global claims.', thinker_pattern_notes: [] }

async function testProcessorFailures() {
  const job: ExtractionJob = { session_id: session, user_id: user, lease_token: uuid(50), extraction: null, session_summary: null }
  const calls: string[] = []
  const processor: ExtractionJobProcessor = {
    extract: async () => { calls.push('extract'); return extraction },
    summarize: async () => { calls.push('summary'); return 'Summary' },
    checkpoint: async () => { calls.push('checkpoint'); return true },
    complete: async () => { calls.push('complete'); return true },
    fail: async () => { calls.push('fail') },
  }
  assert.equal(await processExtractionJob(job, processor), 'completed')
  assert.deepEqual(calls.splice(0), ['extract', 'summary', 'checkpoint', 'complete'])
  assert.equal(await processExtractionJob({ ...job, extraction, session_summary: 'Saved' }, processor), 'completed')
  assert.deepEqual(calls.splice(0), ['complete'], 'reclaimed checkpoint never reruns model')
  assert.equal(await processExtractionJob(job, { ...processor, extract: async () => { throw new Error('provider failure') } }), 'failed')
  assert.deepEqual(calls.splice(0), ['fail'], 'no false completion on model failure')
  assert.equal(await processExtractionJob(job, { ...processor, checkpoint: async () => false }), 'superseded')
  assert.deepEqual(calls.splice(0), ['extract', 'summary'], 'expired worker cannot proceed to commit')
  assert.equal(await processExtractionJob({ ...job, extraction, session_summary: 'Saved' },
    { ...processor, complete: async () => { throw new Error('transaction rolled back') } }), 'failed')
  assert.deepEqual(calls.splice(0), ['fail'])
  assert.equal(await processExtractionJob(job, { ...processor,
    extract: async () => { throw new Error('offline') }, fail: async () => { throw new Error('offline') } }), 'failed')
}

export async function testExtractionJobIntegrity() {
  await testProcessorFailures()
  const db = new PGlite()
  try {
    await db.exec(`
      CREATE SCHEMA auth;
      CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE anon;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.user_id',true),'')::uuid $$;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      INSERT INTO auth.users VALUES ('${user}'),('${other}');
      CREATE TABLE ideas(id uuid PRIMARY KEY, user_id uuid REFERENCES auth.users ON DELETE CASCADE,
        raw_content text, contradiction_flag boolean DEFAULT false, session_count integer DEFAULT 0);
      CREATE TABLE exploration_sessions(id uuid PRIMARY KEY, user_id uuid REFERENCES auth.users ON DELETE CASCADE,
        idea_id uuid REFERENCES ideas ON DELETE SET NULL, status text DEFAULT 'active', deleted_at timestamptz,
        ended_at timestamptz, session_summary text, extraction_output jsonb);
      CREATE TABLE session_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        session_id uuid REFERENCES exploration_sessions ON DELETE CASCADE, user_id uuid REFERENCES auth.users,
        role text, content text, turn_number integer, stream_status text, retrieved_idea_ids uuid[]);
      CREATE TABLE knowledge_graph_edges(id uuid PRIMARY KEY, user_id uuid REFERENCES auth.users ON DELETE CASCADE,
        source_idea_id uuid REFERENCES ideas ON DELETE CASCADE, target_idea_id uuid REFERENCES ideas ON DELETE CASCADE,
        relationship_type text, contradiction boolean DEFAULT false, contradiction_reason text, archived_at timestamptz);
      CREATE TABLE developments(idea_id uuid REFERENCES ideas ON DELETE CASCADE, is_latest boolean, session_thesis text);
      CREATE TABLE user_profiles(user_id uuid REFERENCES auth.users ON DELETE CASCADE, style_fingerprint jsonb);
      INSERT INTO ideas(id,user_id,raw_content) VALUES ('${a}','${user}','Local uniqueness'),('${b}','${user}','Global multiplicity');
      INSERT INTO developments VALUES ('${a}',true,null);
      INSERT INTO user_profiles VALUES ('${user}','{"existing":"kept"}');
      INSERT INTO exploration_sessions(id,user_id,idea_id,status) VALUES
        ('${session}','${user}','${a}','active'),('${legacy}','${user}','${a}','ending'),('${noIdea}','${user}',null,'active');
      INSERT INTO knowledge_graph_edges VALUES ('${edge}','${user}','${a}','${b}','contradicts',true,'Different claims',null);
      GRANT USAGE ON SCHEMA auth TO authenticated;
      GRANT SELECT ON exploration_sessions TO authenticated;
      SELECT set_config('test.user_id','${user}',false);
    `)
    for (const file of [
      '20260914090000_explorer_graph_resolution.sql',
      '20260916090000_explorer_extraction_jobs.sql',
      '20260921081708_explorer_finalize_idempotent.sql',
      '20260921082116_explorer_nonretryable_conflicts.sql',
    ]) {
      await db.exec(readFileSync(new URL(`../supabase/migrations/${file}`, import.meta.url), 'utf8'))
    }
    // Schedule migration is safe on installations without pg_cron; real deployment must verify the job.
    await db.exec(readFileSync(new URL('../supabase/migrations/20260916091000_explorer_extraction_schedule.sql', import.meta.url), 'utf8'))
    await db.exec(`CREATE SCHEMA cron;
      CREATE TABLE cron.job(jobname text PRIMARY KEY, schedule text, command text);
      CREATE FUNCTION cron.schedule(name text, timing text, cmd text) RETURNS bigint LANGUAGE plpgsql AS $$ BEGIN
        INSERT INTO cron.job VALUES (name,timing,cmd) ON CONFLICT(jobname)
          DO UPDATE SET schedule=excluded.schedule,command=excluded.command; RETURN 1; END $$;
      INSERT INTO cron.job VALUES ('run-brain-connector','0 0 * * *','https://<YOUR_APP_URL>/api/agents/connector');`)
    const scheduleSql = readFileSync(new URL('../supabase/migrations/20260916091000_explorer_extraction_schedule.sql', import.meta.url), 'utf8')
    await db.exec(scheduleSql)
    assert.equal((await db.query("SELECT * FROM cron.job WHERE jobname='explorer-extraction-recovery'")).rows.length, 0)
    await db.exec("UPDATE cron.job SET command='select fake_post(''https://example.test/api/agents/connector'', ''test-secret'')'")
    await db.exec(scheduleSql)
    await db.exec(scheduleSql)
    const scheduled = (await db.query<{ schedule: string; command: string }>("SELECT schedule,command FROM cron.job WHERE jobname='explorer-extraction-recovery'")).rows
    assert.deepEqual(scheduled, [{ schedule: '* * * * *', command: "select fake_post('https://example.test/api/agents/explorer-extraction', 'test-secret')" }])
    const scalar = async <T>(sql: string, params: unknown[] = []) => (await db.query<{ value: T }>(sql, params)).rows[0]?.value
    const end = (id = session) => scalar<boolean>('SELECT begin_explorer_session_end($1) AS value', [id])
    const claim = (id = session) => db.query<ExtractionJob & { attempts: number }>('SELECT * FROM claim_explorer_extraction_jobs(1,$1)', [id])
    const checkpoint = (token: string, output = extraction, id = session) => scalar<boolean>(
      'SELECT checkpoint_explorer_extraction($1,$2,$3,$4) AS value', [id, token, output, 'Retained summary'])
    const finish = (token: string, id = session) => scalar<boolean>('SELECT complete_explorer_extraction($1,$2) AS value', [id, token])
    const fail = (token: string, id = session) => scalar<boolean>('SELECT fail_explorer_extraction($1,$2) AS value', [id, token])
    const status = (id = session) => scalar<string>('SELECT status AS value FROM explorer_extraction_jobs WHERE session_id=$1', [id])
    assert.equal(await status(legacy), 'queued', 'deployment recovers stranded ending sessions')
    await db.query(`INSERT INTO session_messages(session_id,user_id,role,content,turn_number,stream_status,retrieved_idea_ids)
      VALUES ($1,$2,'user',$3,1,'complete',$4),($1,$2,'assistant','Resolved.',1,'streaming',$4)`, [session, user, quote, [a, b]])
    await assert.rejects(end(), /current response/)
    assert.equal(await status(), undefined, 'rejected end cannot enqueue')
    await db.exec("UPDATE session_messages SET stream_status='complete'")
    await db.query("SELECT set_config('test.user_id',$1,false)", [other])
    await assert.rejects(end(), /Session not found/)
    await db.query("SELECT set_config('test.user_id',$1,false)", [user])
    assert.equal(await end(), true)
    assert.equal(await end(), false)
    assert.equal(await scalar<number>('SELECT count(*)::int AS value FROM explorer_extraction_jobs WHERE session_id=$1', [session]), 1)
    const claims = await Promise.all([claim(), claim()])
    assert.equal(claims.reduce((sum, result) => sum + result.rows.length, 0), 1)
    const first = claims.flatMap((result) => result.rows)[0]
    assert.equal(first.attempts, 1)
    assert.equal(await checkpoint(first.lease_token), true)
    await db.query("UPDATE explorer_extraction_jobs SET lease_expires_at=now()-interval '1 second' WHERE session_id=$1", [session])
    assert.equal(await finish(first.lease_token), false)
    const second = (await claim()).rows[0]
    assert.notEqual(second.lease_token, first.lease_token)
    assert.deepEqual(second.extraction, extraction)
    assert.equal(await checkpoint(first.lease_token), false)
    assert.equal(await fail(first.lease_token), false)
    assert.equal(await finish(first.lease_token), false)

    const snapshot = { edge_id: edge, idea_id_a: a, idea_id_b: b, content_a: 'Local uniqueness',
      content_b: 'Global multiplicity', relationship_type: 'contradicts', contradiction: true, contradiction_reason: 'Different claims' }
    const output: ExtractionOutput = { ...extraction, resolved_contradictions: [{
      idea_id_a: a, idea_id_b: b, edge_id: edge, resolution_note: 'Different assumptions.',
      evidence_turn: 1, evidence_quote: quote, snapshot,
    }], thinker_pattern_notes: [{ pattern_type: 'strength', description: 'Explicit assumptions.' }] }
    assert.equal(await checkpoint(second.lease_token, output), true)
    // Inject failure after graph/count/profile writes to prove the entire transaction rolls back.
    await db.exec(`CREATE FUNCTION fail_completion_test() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN IF NEW.status='completed' THEN RAISE EXCEPTION 'injected commit failure'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER fail_completion_test BEFORE UPDATE ON exploration_sessions FOR EACH ROW EXECUTE FUNCTION fail_completion_test();`)
    await assert.rejects(finish(second.lease_token), /injected commit failure/)
    assert.equal(await scalar<number>('SELECT session_count AS value FROM ideas WHERE id=$1', [a]), 0)
    assert.equal(await scalar<number>('SELECT count(*)::int AS value FROM explorer_graph_resolutions'), 0)
    assert.equal(await scalar<boolean>('SELECT archived_at IS NULL AS value FROM knowledge_graph_edges WHERE id=$1', [edge]), true)
    assert.equal(await status(), 'running')
    await db.exec('DROP TRIGGER fail_completion_test ON exploration_sessions')
    assert.equal(await finish(second.lease_token), true)
    assert.equal(await finish(second.lease_token), false)
    assert.equal(await scalar<number>('SELECT session_count AS value FROM ideas WHERE id=$1', [a]), 1)
    assert.equal(await scalar<string>('SELECT status AS value FROM exploration_sessions WHERE id=$1', [session]), 'completed')
    assert.equal(await status(), 'completed')
    assert.equal(await scalar<number>('SELECT count(*)::int AS value FROM explorer_graph_resolutions'), 1)
    assert.equal(await scalar<boolean>('SELECT extraction IS NULL AND session_summary IS NULL AS value FROM explorer_extraction_jobs WHERE session_id=$1', [session]), true)
    assert.deepEqual(await scalar('SELECT style_fingerprint AS value FROM user_profiles'), { existing: 'kept', session_patterns: '[strength] Explicit assumptions.' })

    // Five unsuccessful attempts, increasing delays, and an explicit owned retry.
    for (let attempt = 1; attempt <= 5; attempt++) {
      const job = (await claim(legacy)).rows[0]
      assert.equal(job.attempts, attempt)
      assert.equal(await fail(job.lease_token, legacy), true)
      assert.equal(await status(legacy), attempt === 5 ? 'failed' : 'retry_wait')
      assert.equal((await claim(legacy)).rows.length, 0)
      if (attempt < 5) {
        const delay = await scalar<number>('SELECT extract(epoch from next_attempt_at-updated_at)::float AS value FROM explorer_extraction_jobs WHERE session_id=$1', [legacy])
        assert.ok(Math.abs(delay - [60, 300, 1200, 3600][attempt - 1]) < 1)
        await db.query('UPDATE explorer_extraction_jobs SET next_attempt_at=now() WHERE session_id=$1', [legacy])
      }
    }
    await db.query("SELECT set_config('test.user_id',$1,false)", [other])
    await assert.rejects(db.query('SELECT retry_explorer_extraction($1)', [legacy]), /Session not found/)
    await db.query("SELECT set_config('test.user_id',$1,false)", [user])
    assert.equal(await scalar<boolean>('SELECT retry_explorer_extraction($1) AS value', [legacy]), true)
    assert.equal(await scalar<boolean>('SELECT retry_explorer_extraction($1) AS value', [legacy]), false)
    const last = (await claim(legacy)).rows[0]
    await db.query("UPDATE explorer_extraction_jobs SET attempts=5,lease_expires_at=now()-interval '1 second' WHERE session_id=$1", [legacy])
    assert.equal((await claim(legacy)).rows.length, 0)
    assert.equal(await status(legacy), 'failed', 'final-attempt crash becomes retryable in UI')
    assert.equal(await fail(last.lease_token, legacy), false)

    await end(noIdea)
    const emptyJob = (await claim(noIdea)).rows[0]
    await checkpoint(emptyJob.lease_token, extraction, noIdea)
    assert.equal(await finish(emptyJob.lease_token, noIdea), true, 'sessions need not have a core idea')

    // Browser status reads work, while payloads and worker RPCs stay private.
    await db.exec('SET ROLE authenticated')
    assert.ok((await db.query('SELECT status,attempts,next_attempt_at FROM explorer_extraction_jobs')).rows.length > 0)
    await assert.rejects(db.query('SELECT extraction FROM explorer_extraction_jobs'), /permission denied/)
    await assert.rejects(db.query('SELECT * FROM claim_explorer_extraction_jobs()'), /permission denied/)
    await db.query("SELECT set_config('test.user_id',$1,false)", [other])
    assert.equal((await db.query('SELECT status FROM explorer_extraction_jobs')).rows.length, 0)
    await db.exec('RESET ROLE')
    await db.query("SELECT set_config('test.user_id',$1,false)", [user])
    await db.query('SELECT retry_explorer_extraction($1)', [legacy])
    const deletedJob = (await claim(legacy)).rows[0]
    await checkpoint(deletedJob.lease_token, output, legacy)
    await db.query('UPDATE exploration_sessions SET deleted_at=now() WHERE id=$1', [legacy])
    assert.equal(await status(legacy), undefined, 'trash erases private checkpoint')
    assert.equal(await checkpoint(deletedJob.lease_token, output, legacy), false)
    assert.equal(await finish(deletedJob.lease_token, legacy), false)
    await assert.rejects(end(legacy), /Session not found/)
    await db.query('UPDATE exploration_sessions SET deleted_at=null WHERE id=$1', [legacy])
    assert.equal(await status(legacy), 'queued', 'restore resumes an unfinished session with a fresh job')
    assert.equal(await scalar('SELECT extraction AS value FROM explorer_extraction_jobs WHERE session_id=$1', [legacy]), null)
    const restored = (await claim(legacy)).rows[0]
    await checkpoint(restored.lease_token, extraction, legacy)
    assert.equal(await finish(restored.lease_token, legacy), true)
    await db.query('DELETE FROM exploration_sessions WHERE id=$1', [noIdea])
    assert.equal(await status(noIdea), undefined, 'permanent source deletion cascades')
    console.log('✓ durable completion: atomic enqueue/commit, lease fencing, checkpoint reuse, rollback, retry limits, ownership, privacy, deletion')
  } finally {
    await db.close()
  }
}
