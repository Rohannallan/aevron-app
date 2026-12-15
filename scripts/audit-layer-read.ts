/**
 * Layer read contract. No database and no model calls.
 *
 *   npx tsx scripts/audit-layer-read.ts
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CognitiveMap, LinguisticProfile } from '../lib/agents/cognitive-map-context'
import {
  assembleLayerCorpus,
  buildLayerRead,
  findForbiddenLayerKeys,
  readLayer,
  selectLinguisticPattern,
  selectThinkerModel,
} from '../lib/layer/read'
import {
  LAYER_CONNECTIONS_PER_CAPTURE,
  LAYER_EDGE_COLUMNS,
  LAYER_FORBIDDEN_KEYS,
  LAYER_IDEA_COLUMNS,
  LAYER_MODEL_NOTE,
  LAYER_PROFILE_COLUMNS,
  LAYER_SEARCH_CAPTURE_CAP,
  LayerInputError,
  type LayerCapture,
  type LayerEdgeInput,
} from '../lib/layer/types'

type Case = { name: string; pass: boolean }
const cases: Case[] = []

function check(name: string, pass: boolean) {
  cases.push({ name, pass })
  if (!pass) console.error(`FAIL  ${name}`)
  else console.log(`ok    ${name}`)
}

function capture(id: string, text = id): LayerCapture {
  return { id, text, created_at: '2026-12-07T00:00:00.000Z', themes: [] }
}

function edge(partial: Partial<LayerEdgeInput> & Pick<LayerEdgeInput, 'id' | 'source_idea_id' | 'target_idea_id'>): LayerEdgeInput {
  return {
    relationship_type: 'supports',
    insight: 'they bear on each other',
    contradiction: false,
    contradiction_reason: null,
    strength_score: 0.5,
    insight_score: 0.5,
    user_pinned: false,
    user_archived: false,
    archived_at: null,
    ...partial,
  }
}

const ideas = [capture('a', 'alpha'), capture('b', 'beta'), capture('c', 'gamma')]

const archived = assembleLayerCorpus({
  primary: [ideas[0]],
  ideas,
  includeEndpointsAsCaptures: false,
  edges: [
    edge({ id: 'gone', source_idea_id: 'a', target_idea_id: 'b', archived_at: '2026-01-01T00:00:00.000Z' }),
    edge({ id: 'dismissed', source_idea_id: 'a', target_idea_id: 'c', user_archived: true }),
    edge({ id: 'live', source_idea_id: 'a', target_idea_id: 'b', user_pinned: true, relationship_type: 'elaborates' }),
  ],
})
check('archived edge is absent', archived.connections.every((row) => row.id !== 'gone'))
check('dismissed edge is absent', archived.connections.every((row) => row.id !== 'dismissed'))
check('active edge keeps type, insight, pin, and endpoint text', archived.connections.length === 1 && archived.connections[0].relationship === 'elaborates' && archived.connections[0].insight === 'they bear on each other' && archived.connections[0].pinned === true && archived.connections[0].from_text === 'alpha' && archived.connections[0].to_text === 'beta')

const many: LayerEdgeInput[] = []
for (let i = 0; i < LAYER_CONNECTIONS_PER_CAPTURE + 1; i++) {
  const target = `n${i}`
  ideas.push(capture(target, `neighbor ${i}`))
  many.push(edge({ id: `e${i}`, source_idea_id: 'a', target_idea_id: target, strength_score: i / 100 }))
}
const capped = assembleLayerCorpus({
  primary: [capture('a', 'alpha')],
  ideas,
  edges: many,
  includeEndpointsAsCaptures: true,
})
check(
  'a capture keeps the strongest 12 connections',
  capped.connections.length === LAYER_CONNECTIONS_PER_CAPTURE &&
    capped.connections.some((row) => row.id === `e${LAYER_CONNECTIONS_PER_CAPTURE}`) &&
    capped.connections.every((row) => row.id !== 'e0')
)

const shared = assembleLayerCorpus({
  primary: [capture('a', 'alpha'), capture('b', 'beta')],
  ideas: [capture('a', 'alpha'), capture('b', 'beta')],
  includeEndpointsAsCaptures: false,
  edges: [edge({ id: 'once', source_idea_id: 'a', target_idea_id: 'b' })],
})
check('a connection between two captures appears once', shared.connections.length === 1)

const dropped = assembleLayerCorpus({
  primary: [capture('a', 'alpha')],
  ideas: [capture('a', 'alpha')],
  includeEndpointsAsCaptures: false,
  edges: [edge({ id: 'outside', source_idea_id: 'a', target_idea_id: 'missing' })],
})
check('a connection to a capture outside the live set is dropped', dropped.connections.length === 0)

const searchShape = assembleLayerCorpus({
  primary: [capture('a', 'alpha')],
  ideas: [capture('a', 'alpha'), capture('b', 'beta')],
  includeEndpointsAsCaptures: false,
  edges: [edge({ id: 'hop', source_idea_id: 'a', target_idea_id: 'b' })],
})
check(
  'search keeps the hit list and still carries the other end on the connection',
  searchShape.captures.length === 1 && searchShape.connections[0]?.to_text === 'beta'
)

const neighborhood = assembleLayerCorpus({
  primary: [capture('a', 'alpha')],
  ideas: [capture('a', 'alpha'), capture('b', 'beta')],
  includeEndpointsAsCaptures: true,
  edges: [edge({ id: 'hop', source_idea_id: 'a', target_idea_id: 'b' })],
})
check(
  'a neighborhood includes the capture one hop away',
  neighborhood.captures.map((row) => row.id).join(',') === 'a,b'
)

const nine = Array.from({ length: 9 }, (_, index) => capture(`p${index}`, `piece ${index}`))
const limited = assembleLayerCorpus({
  primary: nine,
  ideas: nine,
  edges: [],
  includeEndpointsAsCaptures: false,
})
check('search keeps at most 8 captures', limited.captures.length === LAYER_SEARCH_CAPTURE_CAP)

function map(confidence: number, extra: Partial<CognitiveMap> = {}): CognitiveMap {
  return { model_confidence: confidence, ...extra }
}

const below = selectThinkerModel(map(0.34, { thinking_summary: 'a mind', core_resistances: { patterns: ['rushing'], confidence: 0.9 } }))
check('a map under 0.35 is absent', below == null)

const sparse = selectThinkerModel(
  map(0.35, {
    thinking_summary: 'a mind',
    active_frontier: { themes: ['pricing'] },
    core_resistances: { patterns: ['rushing'], confidence: 0.99 },
    dead_zones: { patterns: ['reorgs'], confidence: 0.99 },
    generative_triggers: { patterns: ['a constraint'], confidence: 0.99 },
    thinking_style: { value: 'systematic', confidence: 0.99 },
  })
)
check(
  'a sparse map has the summary and the frontier, and no resistances',
  sparse?.depth === 'sparse' &&
    sparse.summary === 'a mind' &&
    sparse.active_frontier.join(',') === 'pricing' &&
    !('resistances' in sparse) &&
    !('triggers' in sparse) &&
    !('dead_zones' in sparse) &&
    !('thinking_style' in sparse)
)

const emptySparse = selectThinkerModel(map(0.4))
check('a sparse map with nothing to say is absent', emptySparse == null)

const full = selectThinkerModel(
  map(0.5, {
    thinking_summary: 'a mind',
    thinking_style: { value: 'systematic', confidence: 0.5 },
    reasoning_direction: { value: 'specific_to_general', confidence: 0.8 },
    core_resistances: { patterns: ['rushing'], confidence: 0.51 },
    generative_triggers: { patterns: ['a constraint'], confidence: 0.2 },
    settled_territory: { themes: ['onboarding'] },
  })
)
check(
  'a full map keeps fields above 0.5 and drops the rest',
  full?.depth === 'full' &&
    full.reasoning_direction === 'specific_to_general' &&
    full.resistances?.join(',') === 'rushing' &&
    full.settled_territory?.join(',') === 'onboarding' &&
    !('thinking_style' in full) &&
    !('triggers' in full)
)

const linguistic = selectLinguisticPattern({
  vocabulary_signature: { value: ['corpus'], confidence: 0.5 },
  reasoning_pattern: { value: 'analogical', confidence: 0.51 },
  metaphor_domains: { value: ['maps'], confidence: 0.2 },
} as LinguisticProfile)
check(
  'a linguistic field at 0.5 is absent and a field above 0.5 is kept',
  linguistic.reasoning_pattern === 'analogical' && !('vocabulary' in linguistic) && !('metaphor_domains' in linguistic)
)

const richMap = map(0.8, {
  thinking_summary: 'a mind',
  thinking_style: { value: 'systematic', confidence: 0.9 },
}) as CognitiveMap & { thought_evolution: { session_id: 's' } }
const read = buildLayerRead(
  { captures: [capture('a', 'alpha')], connections: [] },
  richMap,
  {
    reasoning_pattern: { value: 'analogical', confidence: 0.9 },
    expression_samples: ['raw sample'],
  } as LinguisticProfile & { expression_samples: string[] }
)
const forbidden = findForbiddenLayerKeys(read)
check('the read has none of the held-back keys', forbidden.length === 0)
check('the read names the models as inferences', read.model_note === LAYER_MODEL_NOTE)
check(
  'held-back keys cover samples, evolution, synthesis, sessions, and learned signals',
  ['expression_samples', 'thought_evolution', 'syntheses', 'exploration_sessions', 'learned_signals', 'session_id'].every((key) =>
    (LAYER_FORBIDDEN_KEYS as readonly string[]).includes(key)
  )
)

const source = readFileSync(join(process.cwd(), 'lib/layer/read.ts'), 'utf8')
const leakedColumn = [
  'expression_samples',
  'writing_samples',
  'style_fingerprint',
  'thought_evolution',
  'syntheses',
  'exploration_sessions',
  'learned_signals',
  'hidden_thesis',
].find((column) => source.includes(column))
check('the assembler source does not query held-back columns', leakedColumn == null)

check('profile columns are the map and the linguistic profile', LAYER_PROFILE_COLUMNS === 'cognitive_map, linguistic_profile')
check('capture columns are id, text, themes, and time', LAYER_IDEA_COLUMNS === 'id, raw_content, themes, created_at')
check(
  'edge columns are the connection, not a development',
  LAYER_EDGE_COLUMNS ===
    'id, source_idea_id, target_idea_id, relationship_type, insight, contradiction, contradiction_reason, strength_score, insight_score, user_pinned, user_archived, archived_at'
)

async function main() {
  let missingUser = false
  try {
    await readLayer({} as never, '   ', { kind: 'profile' })
  } catch (err) {
    missingUser = err instanceof LayerInputError
  }
  check('a missing user id is refused', missingUser)

  let blankSearch = false
  try {
    await readLayer({} as never, 'user-1', { kind: 'search', query: '   ' })
  } catch (err) {
    blankSearch = err instanceof LayerInputError
  }
  check('a blank search is refused', blankSearch)

  const failed = cases.filter((row) => !row.pass)
  console.log(`\n${cases.length - failed.length}/${cases.length} passed`)
  if (failed.length > 0) process.exit(1)
}

void main()
