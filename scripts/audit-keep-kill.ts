/**
 * Keep/kill on claim C — priors, no re-surface, no surprise_reaction='kill'.
 *
 *   npx tsx scripts/audit-keep-kill.ts
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  claimKeysForVerdict,
  implicationSurvivesPriors,
} from '../lib/claims/apply-verdict'
import {
  connectionPairKey,
  isClaimKilled,
  isPairClaimKilled,
  parseConnectionPriors,
  pruneExpiredDismissedPairs,
  synthesisClaimKey,
  withClaimVerdict,
  withDismissedPair,
  type ClaimPrior,
  type ConnectionPriors,
} from '../lib/connections/agency'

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

const a = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const b = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const empty = parseConnectionPriors(null)

function prior(key: string, claim = 'C follows from A and B'): ClaimPrior {
  return {
    key,
    claim,
    at: new Date().toISOString(),
    source: 'implication',
    source_id: null,
  }
}

check(
  'pair key is undirected',
  connectionPairKey(a, b) === connectionPairKey(b, a)
)

const killed = withClaimVerdict(empty, prior(connectionPairKey(a, b)), 'kill')
check('kill writes killed_claims', isPairClaimKilled(killed, a, b))
check(
  'kill does not write accepted_claims',
  killed.accepted_claims.length === 0
)

const keptOverKill = withClaimVerdict(killed, prior(connectionPairKey(a, b)), 'keep')
check('keep overrides kill', !isClaimKilled(keptOverKill, connectionPairKey(a, b)))
check(
  'keep lands in accepted_claims',
  keptOverKill.accepted_claims.some((c) => c.key === connectionPairKey(a, b))
)

const killedOverKeep = withClaimVerdict(keptOverKill, prior(connectionPairKey(a, b)), 'kill')
check('kill overrides keep', isPairClaimKilled(killedOverKeep, a, b))
check(
  'kill removes accepted',
  killedOverKeep.accepted_claims.length === 0
)

const dismissed = withDismissedPair(killedOverKeep, a, b, ['theme'])
check(
  'dismiss pair preserves killed_claims',
  isPairClaimKilled(dismissed, a, b)
)

const pruned = pruneExpiredDismissedPairs(killedOverKeep, new Date('2099-01-01T00:00:00Z'))
check(
  'prune does not expire killed claims',
  isPairClaimKilled(pruned, a, b)
)

const roundTrip = parseConnectionPriors(JSON.parse(JSON.stringify(killedOverKeep)))
check(
  'parse round-trip keeps killed_claims',
  isPairClaimKilled(roundTrip, a, b)
)

check(
  'legacy priors JSON gains empty claim lists',
  parseConnectionPriors({ dismissed_pairs: [], boosted_pairs: [] }).killed_claims
    .length === 0 &&
    parseConnectionPriors({ dismissed_pairs: [], boosted_pairs: [] }).accepted_claims
      .length === 0
)

check(
  'snapshot skips killed pair',
  implicationSurvivesPriors(killedOverKeep, a, b, null) === false
)
check(
  'snapshot skips stamped kill verdict',
  implicationSurvivesPriors(empty, a, b, 'kill') === false
)
check(
  'snapshot skips stamped keep verdict',
  implicationSurvivesPriors(empty, a, b, 'keep') === false
)
check(
  'snapshot keeps unjudged pair',
  implicationSurvivesPriors(empty, a, b, null) === true
)

const synthKeys = claimKeysForVerdict({
  action: 'kill',
  source: 'synthesis',
  claim: 'What follows',
  ideaIds: [a, b],
  synthesisId: 'synth-1',
})
check(
  'synthesis kill keys include pair and synthesis id',
  synthKeys.includes(connectionPairKey(a, b)) &&
    synthKeys.includes(synthesisClaimKey('synth-1'))
)

const surpriseSql = file('supabase/migrations/030_agent_feedback.sql')
check(
  'surprise_reaction check has no kill enum',
  surpriseSql.includes("'yes_new', 'partially', 'already_knew'") &&
    !/surprise_reaction IN \([^)]*'kill'/.test(surpriseSql)
)

const question = file('app/(main)/dashboard/_components/DashboardQuestion.tsx')
check(
  'dashboard question posts keep/kill',
  question.includes("/api/claims/verdict") &&
    question.includes("'keep'") &&
    question.includes("'kill'") &&
    question.includes('Keep this')
)

const synthUi = file(
  'app/(main)/synthesis/_components/SynthesisSurpriseFeedback.tsx'
)
check(
  'synthesis keep/kill replaces surprise copy',
  synthUi.includes('Does this thought survive?') &&
    synthUi.includes('Keep this') &&
    synthUi.includes('Kill this') &&
    !synthUi.includes('Does this thesis surprise you?')
)

const engine = file('app/agents/implication-engine.ts')
check(
  'implication engine drops killed pairs',
  engine.includes('isPairClaimKilled')
)

const briefing = file('lib/dashboard/build-dashboard-briefing.ts')
check(
  'briefing skips judged syntheses',
  briefing.includes('surprise_reaction == null')
)

const snapshot = file('lib/dashboard/dashboard-thinker-snapshot.ts')
check(
  'snapshot loads connection_priors',
  snapshot.includes('connection_priors') &&
    snapshot.includes('implicationSurvivesPriors')
)

const thinker = file('supabase/functions/thinker-model-synthesiser/index.ts')
check(
  'thinker-model ingests keep/kill as surviving thoughts',
  thinker.includes('do not revive killed claims') &&
    thinker.includes('connection_priors') &&
    thinker.includes('which thoughts survive')
)

const api = file('app/api/claims/verdict/route.ts')
check(
  'verdict API exists',
  api.includes('applyClaimVerdict') && api.includes("source !== 'implication'")
)

function emptyPriorsShape(p: ConnectionPriors): boolean {
  return Array.isArray(p.killed_claims) && Array.isArray(p.accepted_claims)
}
check('empty priors include claim arrays', emptyPriorsShape(empty))

const failed = cases.filter((c) => !c.pass)
console.log(`\n${cases.length - failed.length}/${cases.length} passed`)
if (failed.length) {
  process.exit(1)
}
