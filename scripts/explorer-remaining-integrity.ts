/**
 * Integrity checks for the source-provenance, challenge-eligibility,
 * argument-relevance, diagnostics, verification-salvage and graph-reinforcement
 * work. Every fixture here is synthetic: no researcher transcript, no network
 * call, and no live Postgres. The model-backed entry points of these modules
 * (assessChallenge, rankArgumentCandidates, isSemanticRepeatedResponse,
 * runTier2Check) are deliberately not invoked — only the deterministic
 * validators that decide what a model answer is allowed to change.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import type { SupabaseClient } from '@supabase/supabase-js'
import { evidenceContentHash, loadIdeaProvenance, type EvidenceRef } from '../lib/exploration/evidence-provenance'
import {
  authorizeChallengeDelta, challengeSources, evidenceStillPresent, validateChallengeAssessment,
  type ChallengeAssessment,
} from '../lib/exploration/challenge-eligibility'
import { parseArgumentRanks, selectArgumentCandidates, type ArgumentCandidate } from '../lib/exploration/argument-retrieval'
import { semanticRepetitionVerdict } from '../lib/exploration/semantic-repetition'
import { permitsRepeatedResponse } from '../lib/exploration/response-repetition'
import { sanitizeExplorerDiagnostics, type ExplorerTurnDiagnostics } from '../lib/exploration/turn-diagnostics'
import { TurnTrace } from '../lib/exploration/turn-trace'
import {
  isExplorerEvidenceChallengesEnabled, isExplorerSelectiveVerificationEnabled,
} from '../lib/exploration/explorer-flags'
import { claimRecordsFromGate, groundingFailed, retainVerifiedParagraphs } from '../app/agents/explorer-verification-gate'
import type { Grounding, SessionMessage, SessionTension, StateDelta } from '../app/agents/explorer-types'

const uuid = (n: number) => `20000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const uniqueness = 'I proved every solution of P is unique under fixed boundary conditions.'
const distinct = 'Here x and y are two distinct solutions of P.'

function message(turn: number, role: 'user' | 'assistant', content: string): SessionMessage {
  return { id: `${turn}-${role}`, session_id: 'session', user_id: 'user', role, content,
    turn_number: turn, retrieved_idea_ids: [], search_ran: false, search_query: null,
    search_results: null, state_delta: null, created_at: `2026-09-17T00:00:${String(turn).padStart(2, '0')}Z`,
    stream_status: 'complete' }
}

function ref(sourceId: string, quote: string, overrides: Partial<EvidenceRef> = {}): EvidenceRef {
  return { sourceType: 'session_message', sourceId, authorRole: 'user', stance: 'asserted', quote,
    contentHash: evidenceContentHash(quote), locator: {}, ...overrides }
}

/** Minimal PostgREST shape for the one provenance query the module issues. */
function provenanceClient(result: { data: unknown[] | null; error: unknown }): SupabaseClient {
  return { from: () => ({ select: () => ({ eq: () => ({ in: async () => result }) }) }) } as unknown as SupabaseClient
}

async function testEvidenceProvenance() {
  assert.equal(evidenceContentHash(uniqueness), evidenceContentHash(uniqueness))
  assert.equal(evidenceContentHash(uniqueness).length, 64)
  assert.notEqual(evidenceContentHash(uniqueness), evidenceContentHash(`${uniqueness} `))
  assert.notEqual(evidenceContentHash(''), evidenceContentHash(' '))

  const client = provenanceClient({ data: [], error: null })
  assert.equal((await loadIdeaProvenance(client, 'user', [])).size, 0)
  // A row with no stored provenance is unknown, never evidence of endorsement.
  assert.equal((await loadIdeaProvenance(client, 'user', [uuid(20)])).size, 0)
  const stored = ref(uuid(20), 'boundary conditions are fixed')
  const loaded = await loadIdeaProvenance(
    provenanceClient({ data: [{ idea_id: uuid(20), evidence_refs: [stored] }], error: null }), 'user', [uuid(20)])
  assert.deepEqual(loaded.get(uuid(20)), [stored])
  await assert.rejects(loadIdeaProvenance(provenanceClient({ data: null, error: { message: 'down' } }),
    'user', [uuid(20)]), /evidence provenance/)
}

function testChallengeEligibility() {
  const sources = challengeSources('session', 2, distinct,
    [message(1, 'user', uniqueness), message(1, 'assistant', 'Understood.')], [
      { id: uuid(30), content: 'Approval is not assertion.', themes: [], insight: null,
        provenance: [ref(uuid(30), '', { stance: 'quoted' })] },
      { id: uuid(31), content: 'The user asserted the scope is local.', themes: [], insight: null,
        provenance: [ref(uuid(31), '', { stance: 'asserted', sourceType: 'graph_idea' })] },
      { id: uuid(32), content: 'Deleted source.', themes: [], insight: null,
        provenance: [ref(uuid(32), '', { stance: 'asserted', sourceDeleted: true })] },
    ])
  assert.deepEqual(sources.map((source) => source.id),
    ['session:1:user', 'session:2:user', uuid(31)], 'only user-asserted, retained material is a source')

  const eligible = {
    verdict: 'eligible', same_scope: true, incompatible: true, currently_relevant: true, both_asserted_by_user: true,
    summary: 'Uniqueness versus two distinct solutions',
    shared_scope: 'Problem P under the same fixed boundary conditions',
    relevance: 'Decides whether the uniqueness proof survives',
    a_id: 'session:1:user', a_quote: 'every solution of P is unique',
    b_id: 'session:2:user', b_quote: 'x and y are two distinct solutions of P',
  }
  const authorized = validateChallengeAssessment(eligible, sources, 2, [])
  assert.ok(authorized)
  assert.equal(authorized.status, 'active')
  assert.equal(authorized.evidence?.length, 2)
  assert.ok(authorized.evidence?.every((item) => item.authorRole === 'user' && item.stance === 'asserted'))
  assert.equal(authorized.assessment?.verdict, 'eligible')
  assert.equal(authorized.assessment?.checkedAtTurn, 2)
  assert.ok(evidenceStillPresent(authorized, sources))
  assert.ok(!evidenceStillPresent(authorized, sources.slice(1)), 'a removed source retracts the challenge')
  assert.ok(!evidenceStillPresent({ ...authorized, evidence: authorized.evidence?.slice(0, 1) }, sources))

  for (const [label, rejected] of [
    ['uncertain', { ...eligible, verdict: 'uncertain' }],
    ['ineligible', { ...eligible, verdict: 'ineligible' }],
    ['different scope', { ...eligible, same_scope: false }],
    ['compatible', { ...eligible, incompatible: false }],
    ['stale relevance', { ...eligible, currently_relevant: false }],
    ['not asserted by the user', { ...eligible, both_asserted_by_user: false }],
    ['a quote no source contains', { ...eligible, a_quote: 'a passage the user never wrote' }],
    ['an invented source id', { ...eligible, a_id: 'session:9:user' }],
    ['the same quote on both sides', { ...eligible, b_id: eligible.a_id, b_quote: eligible.a_quote }],
    ['a blank relevance', { ...eligible, relevance: '   ' }],
    ['a non-object verdict', 'eligible'],
    ['nothing', null],
  ] as Array<[string, unknown]>) {
    assert.equal(validateChallengeAssessment(rejected, sources, 2, []), null, `must reject ${label}`)
  }

  const closed: SessionTension[] = [{ ...authorized, status: 'resolved',
    resolution_note: 'The two claims fix different boundary conditions.' }]
  assert.equal(validateChallengeAssessment(eligible, sources, 2, closed), null,
    'a closed issue cannot reopen on the same evidence')
  assert.equal(validateChallengeAssessment({ ...eligible, reopens_closed: true, materially_new_evidence: true,
    new_evidence_explanation: '  ' }, sources, 2, closed), null, 'reopening needs a stated reason')
  assert.equal(validateChallengeAssessment({ ...eligible, materially_new_evidence: true,
    new_evidence_explanation: 'The same fork, restated.' }, sources, 3, closed), null,
    'reopening needs evidence from the current turn')
  assert.ok(validateChallengeAssessment({ ...eligible, reopens_closed: true, materially_new_evidence: true,
    new_evidence_explanation: 'Turn 2 supplies a counterexample the resolution never covered.' }, sources, 2, closed))

  const modelAssessment: ChallengeAssessment = { version: 'source-scope-v1', evidenceValid: true, sameScope: true,
    logicallyIncompatible: true, currentlyRelevant: true, verdict: 'eligible', checkedAtTurn: 2 }
  const modelRef = ref('session:9:user', 'a quote the model wrote for itself')
  const delta: StateDelta = { contradictions_flagged: ['A vocabulary clash'], tensions: [
    { summary: 'Model-authored challenge', status: 'active', evidence: [modelRef, modelRef], assessment: modelAssessment },
    { summary: 'Model-authored reopen', status: 'reopened', resolution_note: 'Because I said so.' },
  ] }
  const governed = authorizeChallengeDelta(delta, authorized)
  assert.ok(governed)
  assert.deepEqual(governed.contradictions_flagged, [])
  for (const item of governed.tensions?.filter((row) => row.summary.startsWith('Model-authored')) ?? []) {
    assert.equal(item.status, 'proposed')
    assert.equal(item.evidence, undefined)
    assert.equal(item.assessment, undefined)
  }
  assert.ok(governed.tensions?.some((item) => item.id === authorized.id && item.status === 'active'))
  const closedByModel = authorizeChallengeDelta({ tensions: [{ id: authorized.id, summary: authorized.summary,
    status: 'resolved', resolution_note: 'Boundary conditions differ.' }] }, authorized)
  assert.equal(closedByModel?.tensions?.length, 1, 'closing an authorized challenge is not overwritten by reasserting it')
  assert.equal(closedByModel?.tensions?.[0].status, 'resolved')
  assert.equal(authorizeChallengeDelta(null, null), null)
}

function testArgumentRetrieval() {
  const candidates: ArgumentCandidate[] = [
    { id: 'c-support', raw_content: 'The boundary value problem fixes the data.', similarity: 0.30 },
    { id: 'c-contradict', raw_content: 'Two solutions were exhibited.', similarity: 0.95 },
    { id: 'c-unrelated', raw_content: 'A note about hiring.', similarity: 0.99 },
    { id: 'c-low', raw_content: 'A passing mention of P.', similarity: 0.90 },
    { id: 'c-other-scope', raw_content: 'The same words under a different definition.', similarity: 0.90 },
  ]
  const ranks = parseArgumentRanks([
    { id: 'c-support', role: 'supports', relevance: 0.92, same_scope: true },
    { id: 'c-contradict', role: 'contradicts', relevance: 0.70, same_scope: true },
    { id: 'c-unrelated', role: 'unrelated', relevance: 0.99, same_scope: true },
    { id: 'c-low', role: 'qualifies', relevance: 0.40, same_scope: true },
    { id: 'c-other-scope', role: 'defines', relevance: 0.95, same_scope: false },
    { id: 'c-support', role: 'contradicts', relevance: 0.99, same_scope: true },
    { id: 'never-retrieved', role: 'contradicts', relevance: 1, same_scope: true },
    { id: 'c-low', role: 'invented_role', relevance: 0.9, same_scope: true },
    { id: 'c-low', relevance: 0.9, same_scope: true },
    { id: 'c-low', role: 'supports', relevance: 2, same_scope: true },
    { id: 'c-low', role: 'supports', relevance: 0.9, same_scope: 'yes' },
    null, 'contradicts',
  ], candidates)
  assert.deepEqual(ranks.map((rank) => rank.id),
    ['c-support', 'c-contradict', 'c-unrelated', 'c-low', 'c-other-scope'],
    'unknown ids, repeats, invented roles and malformed scores are dropped')
  assert.deepEqual(parseArgumentRanks({ ranks: [] }, candidates), [])

  const selected = selectArgumentCandidates(candidates, ranks, new Map(), 5)
  // A stored contradiction is a candidate relationship, not a standing priority:
  // it ranks below more relevant supporting material despite higher similarity.
  assert.deepEqual(selected.map((item) => item.id), ['c-support', 'c-contradict'],
    'unrelated, low-relevance and different-scope material never reaches the turn')
  assert.equal(selected[0].argument_role, 'supports')
  assert.equal(selected[0].selection_reason, 'same_scope_supports')
  assert.deepEqual(selectArgumentCandidates(candidates, ranks, new Map(), 1).map((item) => item.id), ['c-support'])
  assert.deepEqual(selectArgumentCandidates(candidates, ranks, new Map(), 0), [])
  assert.deepEqual(selectArgumentCandidates(candidates, [], new Map(), 5), [])
  assert.deepEqual(selectArgumentCandidates(candidates, ranks, new Map([['c-support', 10]]), 5)
    .map((item) => item.id), ['c-contradict', 'c-support'], 'repeatedly surfaced material is demoted')
}

function testSemanticRepetition() {
  const repeat = { repeats_argument: true, answers_current_request: false, new_result: false,
    only_shared_definition: false, confidence: 'high' }
  assert.equal(semanticRepetitionVerdict(repeat), true)
  for (const tolerated of [
    { ...repeat, confidence: 'low' },
    { ...repeat, answers_current_request: true },
    { ...repeat, new_result: true },
    { ...repeat, only_shared_definition: true },
    { ...repeat, repeats_argument: false },
    {}, null, 'high',
  ]) assert.equal(semanticRepetitionVerdict(tolerated), false)

  // isSemanticRepeatedResponse exits on this helper before any model call.
  assert.equal(permitsRepeatedResponse('Please restate that last answer'), true)
  assert.equal(permitsRepeatedResponse('Reformat it as bullet points'), true)
  assert.equal(permitsRepeatedResponse('Why does the compactness step fail?'), false)
}

function testTurnDiagnostics() {
  const diagnostics = sanitizeExplorerDiagnostics({
    model: 'claude-sonnet\n<script>alert(1)</script>',
    provider: 'anthropic\u0000', version: "v1'; DROP TABLE ideas", route: '/api/exploration\n/messages',
    tools: ['web_search', 'calculate\t<b>'],
    retrieval: { requested: -3.6, returned: 2.4,
      sourceIds: [uuid(40), 'not-a-uuid', "'; select", `${uuid(41)} `] },
    verification: { status: 'flagged', checks: ['tier1*fabrication'] },
    repetition: { detected: 1, repaired: 0 },
    timing: { totalMs: Number.NaN },
    tokens: { input: 10, output: undefined, cached: 5 },
    prompt: 'SYSTEM PROMPT TEXT', response: 'The visible answer', error: 'provider stack trace',
  } as unknown as ExplorerTurnDiagnostics)

  assert.deepEqual(Object.keys(diagnostics),
    ['model', 'provider', 'version', 'route', 'tools', 'retrieval', 'verification', 'repetition', 'timing', 'tokens'],
    'the metadata schema is closed; extra keys never reach the database')
  const serialized = JSON.stringify(diagnostics)
  for (const leaked of ['SYSTEM PROMPT TEXT', 'The visible answer', 'provider stack trace']) {
    assert.ok(!serialized.includes(leaked))
  }
  for (const label of [diagnostics.model, diagnostics.provider, diagnostics.version, diagnostics.route,
    ...diagnostics.tools, ...diagnostics.verification.checks]) {
    assert.doesNotMatch(label, /[^a-zA-Z0-9_.:/ -]/)
  }
  assert.deepEqual(diagnostics.retrieval.sourceIds, [uuid(40)], 'only well-formed idea ids are retained')
  assert.equal(diagnostics.retrieval.requested, 0)
  assert.equal(diagnostics.retrieval.returned, 2)
  assert.deepEqual(diagnostics.repetition, { detected: true, repaired: false })
  assert.equal(diagnostics.timing.totalMs, 0)
  assert.equal(diagnostics.timing.firstTokenMs, undefined)
  assert.deepEqual(diagnostics.tokens, { input: 10, output: undefined, cached: 5 })

  const extended = sanitizeExplorerDiagnostics({
    model: 'claude-sonnet', provider: 'anthropic', version: 'v1', route: 'explore', tools: [],
    retrieval: { requested: 4, returned: 1, sourceIds: [uuid(40)],
      reasons: ['same_scope_supports', 'the user wrote "every solution of P is unique" at turn 1', '*'] },
    verification: { status: 'flagged', checks: [],
      claims: [{ claimId: 'claim_0', verdict: 'removed_from_final' },
        { claimId: 'claim_1', verdict: 'invented_verdict' }] },
    repetition: { detected: false, repaired: false }, timing: { totalMs: 12 }, tokens: {},
    webSources: ['https://Example.test/filing?token=secret#note', 'javascript:alert(1)', 'not a url',
      ...Array.from({ length: 25 }, (_, index) => `https://example.test/page-${index}`)],
    classifierMode: 'explore', challengeVerdict: 'eligible',
  } as unknown as ExplorerTurnDiagnostics)

  assert.deepEqual(extended.verification.claims, [{ claimId: 'claim_0', verdict: 'removed_from_final' }],
    'an unrecognized verdict never reaches the database')
  assert.equal(extended.retrieval.reasons?.length, 2, 'a reason with no label characters is dropped')
  for (const reason of extended.retrieval.reasons ?? []) {
    assert.ok(reason.length <= 40)
    assert.doesNotMatch(reason, /[^a-zA-Z0-9_.:-]/, 'a selection reason is a label, not prose')
  }
  assert.equal(extended.webSources?.length, 20, 'cited URLs are capped')
  assert.equal(extended.webSources?.[0], 'https://example.test/filing',
    'query strings and fragments are dropped — they can carry identifying data')
  assert.ok(!JSON.stringify(extended).includes('token=secret'))
  assert.ok(!extended.webSources?.some((url) => url.startsWith('javascript:')))
  assert.equal(extended.classifierMode, 'explore')
  assert.equal(extended.challengeVerdict, 'eligible')
}

function testTurnTrace() {
  const trace = new TurnTrace({ model: 'claude-sonnet', provider: 'anthropic', version: 'v1', route: 'preparing' })
  trace.recordTool('web_search')
  trace.recordTool('web_search')
  trace.recordTool('fetch_page')
  trace.recordWebSource('https://example.test/filing')
  trace.recordWebSource('https://example.test/filing')
  trace.recordRetrieval(10, [{ id: uuid(40), reason: 'same_scope_supports' }, { id: uuid(41), reason: null }])
  trace.recordVerificationClaims([{ claimId: 'claim_0', verdict: 'unsupported' }])
  // The last mapping wins: a regenerated answer replaces the first draft's claims.
  trace.recordVerificationClaims([{ claimId: 'claim_0', verdict: 'supported' }])
  trace.classifierMode = 'explore'
  trace.challengeVerdict = 'uncertain'
  trace.verification.status = 'passed'

  const diagnostics = trace.toDiagnostics()
  assert.deepEqual(diagnostics.tools, ['web_search', 'fetch_page'])
  assert.deepEqual(diagnostics.webSources, ['https://example.test/filing'])
  assert.deepEqual(diagnostics.retrieval, { requested: 10, returned: 2,
    sourceIds: [uuid(40), uuid(41)], reasons: ['same_scope_supports'] })
  assert.deepEqual(diagnostics.verification.claims, [{ claimId: 'claim_0', verdict: 'supported' }])
  assert.equal(diagnostics.classifierMode, 'explore')
  assert.equal(diagnostics.challengeVerdict, 'uncertain')
  // A second attempt starts from a fresh collector — no module-level state carries over.
  const next = new TurnTrace({ model: 'claude-sonnet', provider: 'anthropic', version: 'v1', route: 'preparing' })
  assert.deepEqual(next.toDiagnostics().tools, [])
  assert.deepEqual(next.toDiagnostics().verification.claims, [])
}

function testExplorerFlags() {
  const keys = ['EXPLORER_EVIDENCE_CHALLENGES', 'EXPLORER_SELECTIVE_VERIFICATION'] as const
  const saved = keys.map((key) => process.env[key])
  try {
    for (const key of keys) delete process.env[key]
    assert.equal(isExplorerEvidenceChallengesEnabled(), true, 'live behaviour must not go dark by default')
    assert.equal(isExplorerSelectiveVerificationEnabled(), true)
    for (const off of ['0', 'false', 'OFF']) {
      process.env.EXPLORER_EVIDENCE_CHALLENGES = off
      assert.equal(isExplorerEvidenceChallengesEnabled(), false)
    }
    process.env.EXPLORER_EVIDENCE_CHALLENGES = 'anything else'
    assert.equal(isExplorerEvidenceChallengesEnabled(), true)
  } finally {
    keys.forEach((key, index) => {
      const value = saved[index]
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    })
  }
}

function testVerificationSalvage() {
  const supported = 'The filing lists 412 branches at the end of the quarter.'
  const unsupported = 'Growth will continue at that rate through next year.'
  const groundings: Grounding[] = [
    { claim_id: 'claim_0', response_span: supported, claim: 'branch count', source_type: 'web',
      source_ref: 'https://example.test/filing', source_quote: '412 branches', stated_value: '412' },
    { claim_id: 'claim_1', response_span: unsupported, claim: 'growth', source_type: 'web',
      source_ref: 'https://example.test/filing', source_quote: '', stated_value: 'continues' },
  ]
  const failures = [{ claim: 'growth', claim_id: 'claim_1' }]
  assert.equal(groundingFailed(groundings[1], failures), true)
  assert.equal(groundingFailed(groundings[0], failures), false)
  assert.equal(groundingFailed({ ...groundings[0], claim: 'growth', claim_id: 'claim_2' }, failures), false,
    'claim_id disambiguates two claims with identical prose')
  assert.equal(groundingFailed({ ...groundings[0], claim_id: undefined }, [{ claim: 'branch count' }]), true)

  const salvaged = retainVerifiedParagraphs(`${supported}\n\n${unsupported}`, groundings, failures)
  assert.ok(salvaged)
  assert.ok(salvaged.startsWith(supported))
  assert.ok(!salvaged.includes(unsupported))
  assert.equal(salvaged.includes('I could verify these points'), false, 'salvage stays silent in the transcript')
  assert.equal(retainVerifiedParagraphs(unsupported, groundings, failures), null)
  assert.equal(retainVerifiedParagraphs(`Therefore ${supported}`, groundings, failures), null,
    'dependent reasoning is never spliced apart')
  assert.equal(
    retainVerifiedParagraphs(`${supported}\n\nIt also grew last year.`, groundings, failures),
    `${supported}\n\nIt also grew last year.`,
    'prose that does not carry the failed fact stays'
  )
  const strategy = 'Aevron should own reasoning continuity across a researcher\'s own work, not become another search box.'
  const mixed = retainVerifiedParagraphs(`${strategy}\n\n${unsupported}`, groundings, failures)
  assert.ok(mixed?.includes(strategy))
  assert.ok(mixed && !mixed.includes(unsupported))
  assert.equal(mixed?.includes('I could verify these points'), false)

  // Per-claim outcomes describe the answer the user actually sees.
  assert.deepEqual(claimRecordsFromGate(groundings, [], `${supported}\n\n${unsupported}`),
    [{ claimId: 'claim_0', verdict: 'supported' }, { claimId: 'claim_1', verdict: 'supported' }])
  assert.deepEqual(claimRecordsFromGate(groundings,
    [{ claim: 'growth', claim_id: 'claim_1', verdict: 'not_supported' }], `${supported}\n\n${unsupported}`),
    [{ claimId: 'claim_0', verdict: 'supported' }, { claimId: 'claim_1', verdict: 'unsupported' }])
  for (const [verdict, expected] of [['unavailable', 'verification_unavailable'],
    ['source_missing', 'source_missing'], ['partially_supported', 'partially_supported']] as const) {
    assert.deepEqual(claimRecordsFromGate([groundings[1]], [{ claim: 'growth', claim_id: 'claim_1', verdict }],
      unsupported), [{ claimId: 'claim_1', verdict: expected }])
  }
  // Salvage dropped the failed paragraph, so it is removed_from_final, not a live claim.
  assert.deepEqual(claimRecordsFromGate(groundings, [{ claim: 'growth', claim_id: 'claim_1' }], salvaged),
    [{ claimId: 'claim_0', verdict: 'supported' }, { claimId: 'claim_1', verdict: 'removed_from_final' }])
  // A withheld turn shows nothing from the draft at all.
  assert.ok(claimRecordsFromGate(groundings, [], 'I could not verify this in time.')
    .every((record) => record.verdict === 'removed_from_final'))
  assert.deepEqual(claimRecordsFromGate([{ ...groundings[0], response_span: '' }], [], supported),
    [{ claimId: 'claim_0', verdict: 'removed_from_final' }])
  const records = claimRecordsFromGate(groundings, [{ claim: 'growth', claim_id: 'claim_1' }], supported)
  const serialized = JSON.stringify(records)
  for (const text of [supported, unsupported, '412 branches', 'growth']) {
    assert.ok(!serialized.includes(text), 'a claim record carries ids and verdicts, never claim text')
  }
}

async function testGraphReinforcement() {
  const db = new PGlite()
  const user = uuid(1), other = uuid(2), session = uuid(10)
  const a = uuid(20), b = uuid(21), edge = uuid(30)
  const quote = 'Both results rely on the same fixed boundary assumption.'
  try {
    await db.exec(`
      CREATE SCHEMA auth;
      CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.user_id',true),'')::uuid $$;
      CREATE TABLE auth.users(id uuid PRIMARY KEY);
      INSERT INTO auth.users VALUES ('${user}'),('${other}');
      CREATE TABLE public.ideas(id uuid PRIMARY KEY, user_id uuid REFERENCES auth.users ON DELETE CASCADE, raw_content text);
      CREATE TABLE public.exploration_sessions(id uuid PRIMARY KEY, user_id uuid REFERENCES auth.users ON DELETE CASCADE,
        idea_id uuid REFERENCES public.ideas ON DELETE SET NULL, status text DEFAULT 'active', deleted_at timestamptz);
      CREATE TABLE public.session_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        session_id uuid REFERENCES public.exploration_sessions ON DELETE CASCADE, user_id uuid REFERENCES auth.users,
        role text, content text, turn_number integer, stream_status text, retrieved_idea_ids uuid[]);
      CREATE TABLE public.knowledge_graph_edges(id uuid PRIMARY KEY, user_id uuid REFERENCES auth.users ON DELETE CASCADE,
        source_idea_id uuid REFERENCES public.ideas ON DELETE CASCADE, target_idea_id uuid REFERENCES public.ideas ON DELETE CASCADE,
        relationship_type text NOT NULL, contradiction boolean NOT NULL DEFAULT false, contradiction_reason text,
        archived_at timestamptz, resolution_id uuid, session_reinforced boolean NOT NULL DEFAULT false);
      INSERT INTO public.ideas VALUES ('${a}','${user}','Local uniqueness'),('${b}','${user}','Fixed boundary data');
      INSERT INTO public.exploration_sessions(id,user_id,idea_id,status) VALUES ('${session}','${user}','${a}','active');
      INSERT INTO public.knowledge_graph_edges(id,user_id,source_idea_id,target_idea_id,relationship_type)
        VALUES ('${edge}','${user}','${a}','${b}','similar');
      SELECT set_config('test.user_id','${user}',false);
    `)
    await db.exec(readFileSync(new URL('../supabase/migrations/20260917093000_explorer_graph_reinforcement.sql', import.meta.url), 'utf8'))
    await db.query(`INSERT INTO public.session_messages(session_id,user_id,role,content,turn_number,stream_status,retrieved_idea_ids)
      VALUES ($1,$2,'user',$3,1,'complete',$4),($1,$2,'assistant','Noted.',1,'complete',$4)`, [session, user, quote, [a, b]])

    const snapshot = { edge_id: edge, idea_id_a: a, idea_id_b: b, content_a: 'Local uniqueness',
      content_b: 'Fixed boundary data', relationship_type: 'similar', contradiction: false, contradiction_reason: null }
    const item = { edge_id: edge, reason: 'Both turns lean on the same boundary assumption.',
      evidence_turn: 1, evidence_quote: quote, snapshot }
    const reinforce = async (payload: Record<string, unknown> = item, owner = user) => (await db.query<{ ok: boolean }>(
      'SELECT reinforce_explorer_graph_edge($1,$2,$3) AS ok', [session, owner, payload])).rows[0].ok
    const audit = async () => (await db.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM public.explorer_graph_reinforcements')).rows[0].count

    assert.equal(await reinforce(), false, 'only a session that is ending reinforces its graph')
    await db.query("UPDATE public.exploration_sessions SET status='ending' WHERE id=$1", [session])
    assert.equal(await reinforce(item, other), false, 'another account cannot reinforce this graph')
    assert.equal(await reinforce({ ...item, edge_id: uuid(99) }), false, 'an invented edge id is refused')
    assert.equal(await reinforce({ ...item, snapshot: { ...snapshot, content_a: 'Rewritten node' } }), false)
    assert.equal(await reinforce({ ...item, snapshot: { ...snapshot, relationship_type: 'supports' } }), false)
    assert.equal(await reinforce({ ...item, evidence_quote: 'The user never wrote this.' }), false)
    assert.equal(await reinforce({ ...item, evidence_turn: 2 }), false)
    assert.equal(await reinforce({ ...item, reason: '  ' }), false)
    assert.equal(await audit(), 0)

    await db.query("UPDATE public.knowledge_graph_edges SET contradiction=true WHERE id=$1", [edge])
    assert.equal(await reinforce(), false, 'an open contradiction is not reinforced into agreement')
    await db.query('UPDATE public.knowledge_graph_edges SET contradiction=false WHERE id=$1', [edge])
    await db.query('UPDATE public.knowledge_graph_edges SET archived_at=now() WHERE id=$1', [edge])
    assert.equal(await reinforce(), false, 'an archived relation stays archived')
    await db.query('UPDATE public.knowledge_graph_edges SET archived_at=null WHERE id=$1', [edge])

    assert.equal(await reinforce(), true)
    assert.equal(await reinforce(), true, 'a retried worker does not add a second audit row')
    assert.equal(await audit(), 1)
    assert.equal((await db.query<{ reinforced: boolean }>(
      'SELECT session_reinforced AS reinforced FROM public.knowledge_graph_edges WHERE id=$1', [edge])).rows[0].reinforced, true)
    assert.equal((await db.query<{ allowed: boolean }>(`SELECT has_function_privilege('authenticated',
      'public.reinforce_explorer_graph_edge(uuid,uuid,jsonb)', 'EXECUTE') AS allowed`)).rows[0].allowed, false)

    await db.query('DELETE FROM public.exploration_sessions WHERE id=$1', [session])
    const redacted = (await db.query<{ reason: string; evidence_quote: string; source_deleted: boolean; session_id: string | null }>(
      'SELECT reason,evidence_quote,source_deleted,session_id FROM public.explorer_graph_reinforcements')).rows[0]
    assert.deepEqual(redacted, { reason: 'source_deleted', evidence_quote: 'source_deleted', source_deleted: true, session_id: null },
      'deleting the source session removes its retained transcript quote')
  } finally {
    await db.close()
  }
}

export async function testRemainingExplorerIntegrity() {
  await testEvidenceProvenance()
  testChallengeEligibility()
  testArgumentRetrieval()
  testSemanticRepetition()
  testTurnDiagnostics()
  testTurnTrace()
  testExplorerFlags()
  testVerificationSalvage()
  await testGraphReinforcement()
  console.log('✓ provenance hashing, challenge eligibility and reopen guards, argument relevance, repetition verdicts, closed diagnostics schema, request-scoped turn trace, default-on flags, verification salvage and per-claim outcomes, graph reinforcement')
}
