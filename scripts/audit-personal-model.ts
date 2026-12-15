/**
 * Personal model export/delete — scope rules, frozen-session stripping, migration grants.
 *
 *   npx tsx scripts/audit-personal-model.ts
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  PERSONAL_MODEL_SCOPES,
  anyScopeStored,
  buildPersonalModelDocument,
  implicationVerdictRows,
  parsePersonalModelScopes,
  personalModelFilename,
  profilePatchForScopes,
  scopeIsStored,
  stripFrozenPersonalModel,
  stripImplicationVerdicts,
  type PersonalModelSummary,
} from '../lib/privacy/personal-model'

type Case = { name: string; pass: boolean }
const cases: Case[] = []

function check(name: string, pass: boolean) {
  cases.push({ name, pass })
  if (!pass) console.error(`FAIL  ${name}`)
  else console.log(`ok    ${name}`)
}

function file(rel: string): string {
  return readFileSync(join(process.cwd(), rel), 'utf8')
}

const emptySummary = (): PersonalModelSummary => ({
  thinker_model: { map: false, evolution: false, history_count: 0, notification_count: 0 },
  linguistic: { profile: false, fingerprint: false, sample_count: 0, writer_voice: false },
  learned_signals: {
    priors: false,
    calibrated: false,
    agency_count: 0,
    behavior_count: 0,
    output_feedback_count: 0,
    development_feedback_count: 0,
    connection_feedback_count: 0,
    synthesis_verdict_count: 0,
    session_outcome_count: 0,
    correction_count: 0,
    implication_verdicts: false,
  },
})

check('rejects empty scopes', parsePersonalModelScopes([]) === null)
check('rejects unknown scope', parsePersonalModelScopes(['thinker_model', 'corpus']) === null)
check(
  'dedupes scopes',
  JSON.stringify(parsePersonalModelScopes(['linguistic', 'linguistic'])) ===
    JSON.stringify(['linguistic'])
)
check('accepts all three scopes', parsePersonalModelScopes([...PERSONAL_MODEL_SCOPES])?.length === 3)

const patch = profilePatchForScopes(['thinker_model', 'linguistic', 'learned_signals'])
check('thinker patch clears the map', patch.cognitive_map === null && patch.thought_evolution === null)
check('linguistic patch clears samples', Array.isArray(patch.expression_samples) && patch.fingerprint_status === 'none')
check('learned patch resets phase', patch.feedback_phase === 'learning' && patch.connection_priors === null)
check('learned patch leaves the feedback toggle', !('feedback_active' in patch))

const frozen = {
  idea_content: 'keep this',
  cognitive_map_injection: 'map text',
  thought_evolution_injection: 'shift text',
  language_injection: 'language text',
  content_voice_injection: 'voice text',
  thinker_profile: { persona: 'researcher', style_fingerprint: { tone: 'dry' } },
  writer_profile: { style_fingerprint: { tone: 'dry' } },
}
const thinkerOnly = stripFrozenPersonalModel(frozen, ['thinker_model'])
check('thinker strip clears map injections', thinkerOnly.changed && (thinkerOnly.value as typeof frozen).cognitive_map_injection === null)
check(
  'thinker strip keeps linguistic injections',
  (thinkerOnly.value as typeof frozen).language_injection === 'language text'
)
check('thinker strip keeps the transcript idea', (thinkerOnly.value as typeof frozen).idea_content === 'keep this')

const linguisticOnly = stripFrozenPersonalModel(frozen, ['linguistic'])
const linguisticValue = linguisticOnly.value as typeof frozen
check('linguistic strip clears voice injections', linguisticValue.language_injection === null && linguisticValue.content_voice_injection === null)
check('linguistic strip clears nested fingerprint', linguisticValue.thinker_profile.style_fingerprint === null)
check('linguistic strip keeps persona', linguisticValue.thinker_profile.persona === 'researcher')
check('linguistic strip clears legacy writer fingerprint', linguisticValue.writer_profile.style_fingerprint === null)

const unchanged = stripFrozenPersonalModel(
  { idea_content: 'x', cognitive_map_injection: null },
  ['thinker_model']
)
check('unchanged session is not rewritten', unchanged.changed === false)

const learnedOnly = stripFrozenPersonalModel(frozen, ['learned_signals'])
check('learned signals do not rewrite session context', learnedOnly.changed === false)

const stamped = stripImplicationVerdicts({
  implications: [
    { implication: 'a claim', verdict: 'kill', premise_a_id: 'a' },
    { implication: 'open', confidence: 0.8 },
  ],
})
const stampedValue = stamped.value as { implications: Array<Record<string, unknown>> }
check('verdict strip removes kill', stamped.changed && !('verdict' in stampedValue.implications[0]))
check('verdict strip keeps the claim', stampedValue.implications[0].implication === 'a claim')
check('verdict strip leaves unjudged rows', stampedValue.implications[1].implication === 'open')

check(
  'verdict export keeps only keep and kill',
  implicationVerdictRows(
    { implications: [{ implication: 'kept', verdict: 'keep' }, { implication: 'open' }] },
    'prog-1'
  ).length === 1
)

const document = buildPersonalModelDocument({
  userId: 'user-1',
  scopes: ['thinker_model'],
  exportedAt: '2026-11-20T00:00:00.000Z',
  thinker_model: {
    cognitive_map: { model_confidence: 0.2 },
    thought_evolution: null,
    cognitive_map_updated_at: null,
    history: [],
    notifications: [],
  },
  linguistic: {
    linguistic_profile: { secret: true },
    style_fingerprint: null,
    expression_samples: [],
    fingerprint_status: null,
    writer_profile: null,
  },
})
check('export omits scopes that were not requested', document.linguistic == null && document.thinker_model != null)
check('export names the account and the day', document.user_id === 'user-1' && personalModelFilename(new Date('2026-11-20T12:00:00.000Z')) === 'aevron-personal-model-2026-11-20.json')

const summary = emptySummary()
check('empty summary stores nothing', !anyScopeStored(summary))
summary.learned_signals.implication_verdicts = true
check('implication verdicts count as stored', scopeIsStored(summary, 'learned_signals'))

const migration = file('supabase/migrations/20261120143000_personal_model_owner_delete.sql')
for (const table of [
  'cognitive_map_history',
  'behavioral_events',
  'connection_agency_events',
  'agent_output_feedback',
  'capture_orchestrator_corrections',
  'notifications',
]) {
  check(
    `migration lets the owner delete ${table}`,
    migration.includes(`GRANT DELETE ON public.${table} TO authenticated`) &&
      migration.includes(`FOR DELETE`) &&
      migration.includes('auth.uid() = user_id')
  )
}

const action = file('app/actions/personal-model.ts')
check('delete requires the DELETE confirmation', action.includes("confirmation !== PERSONAL_MODEL_DELETE_CONFIRMATION"))
check('delete does not take a caller-supplied user id', !/deletePersonalModelAction\([^)]*userId/.test(action))

const route = file('app/api/account/personal-model/route.ts')
check('export route reads the signed-in user', route.includes('auth.getUser()'))
check('export route is not cached', route.includes("Cache-Control': 'private, no-store'"))

const failed = cases.filter((item) => !item.pass)
console.log(`\n${cases.length - failed.length}/${cases.length} passed`)
if (failed.length) process.exit(1)
