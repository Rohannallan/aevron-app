/**
 * Phase 5 audit trail — provisional linguistic band, sparse map, activity rebuild.
 * Run: npx tsx scripts/audit-phase5-gates-freshness.ts
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  buildCognitiveMapInjection,
  buildLanguageInjection,
} from '../lib/agents/cognitive-map-context'

const results: Array<{ check: string; pass: boolean; detail?: string }> = []

function assert(check: string, pass: boolean, detail?: string) {
  results.push({ check, pass, detail })
}

const thin = {
  vocabulary_signature: { value: ['load-bearing'], confidence: 0.4 },
  reasoning_direction: { value: 'specific_to_general', confidence: 0.4 },
  epistemic_stance: { value: 'questioning', confidence: 0.4 },
  reasoning_pattern: { value: 'first_principles', confidence: 0.4 },
}

const exploreThin = buildLanguageInjection(thin, 'exploration', 'en')
assert('explore accepts thin 0.4 provisional', exploreThin.includes('LANGUAGE CALIBRATION'))
assert('explore marks provisional', exploreThin.includes('provisional'))
assert('explore includes vocab', exploreThin.includes('load-bearing'))

const calibratedThin = buildLanguageInjection(thin, 'agent_calibrated', 'en')
assert(
  'agent_calibrated accepts thin 0.4 provisional',
  calibratedThin.includes('OUTPUT REGISTER (calibrated')
)
assert('agent_calibrated marks provisional', calibratedThin.includes('provisional'))

const lightThin = buildLanguageInjection(thin, 'agent', 'en')
assert(
  'light agent still blocks thin 0.4',
  !lightThin.includes('OUTPUT REGISTER')
)

const below = buildLanguageInjection(
  {
    vocabulary_signature: { value: ['x'], confidence: 0.39 },
    reasoning_direction: { value: 'mixed', confidence: 0.39 },
  },
  'exploration',
  'en'
)
assert('explore blocks below 0.4', !below.includes('LANGUAGE CALIBRATION'))

const sparse = buildCognitiveMapInjection({
  model_confidence: 0.4,
  thinking_summary: 'Builds from cases outward.',
  active_frontier: { themes: ['orchestration'] },
  core_resistances: { patterns: ['forced frameworks'], confidence: 0.6 },
  dead_zones: { patterns: ['growth hacks'], confidence: 0.6 },
})
assert('sparse map injects at 0.4', sparse != null)
assert('sparse labeled low-trust', !!sparse?.includes('SPARSE COGNITIVE PROFILE'))
assert('sparse includes frontier', !!sparse?.includes('orchestration'))
assert('sparse includes summary', !!sparse?.includes('Builds from cases'))
assert('sparse omits resistances as constraints', !sparse?.includes('Consistently resists'))
assert('sparse omits dead zones as constraints', !sparse?.includes('Avoid dead zones'))

const tooLow = buildCognitiveMapInjection({
  model_confidence: 0.34,
  thinking_summary: 'x',
  active_frontier: { themes: ['y'] },
})
assert('map below 0.35 is null', tooLow == null)

const full = buildCognitiveMapInjection({
  model_confidence: 0.72,
  thinking_style: { value: 'first_principles', confidence: 0.7 },
  reasoning_direction: { value: 'specific_to_general', confidence: 0.65 },
  thinking_summary: 'Full mind.',
  active_frontier: { themes: ['agents'] },
  core_resistances: { patterns: ['shallow analogies'], confidence: 0.6 },
})
assert('full map at 0.72', !!full && !full.includes('SPARSE'))
assert('full map includes resists', !!full?.includes('Consistently resists'))

const synth = readFileSync(
  resolve('supabase/functions/thinker-model-synthesiser/index.ts'),
  'utf8'
)
assert('activity rebuild constants exist', synth.includes('ACTIVITY_REBUILD_MIN_IDEAS = 3'))
assert('hasHeavyActivitySince exists', synth.includes('function hasHeavyActivitySince'))
assert(
  'activity can bypass 2-day skip',
  synth.includes('activity-triggered rebuild') &&
    synth.includes('hasHeavyActivitySince(bundle, existingUpdatedAt)')
)

const edgeAgents = readFileSync(resolve('supabase/functions/run-agents/index.ts'), 'utf8')
const edgeConnector = readFileSync(resolve('supabase/functions/run-connector/index.ts'), 'utf8')
assert('Edge agents sparse gate', edgeAgents.includes('COGNITIVE_MAP_SPARSE_GATE'))
assert('Edge connector sparse gate', edgeConnector.includes('COGNITIVE_MAP_SPARSE_GATE'))
assert('Edge agents provisional gate', edgeAgents.includes('LINGUISTIC_PROVISIONAL_GATE'))

const failed = results.filter((r) => !r.pass)
console.log('PHASE 5 AUDIT TRAIL')
console.log('===================')
for (const r of results) {
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.check}${r.detail ? ' | ' + r.detail : ''}`)
}
console.log('-------------------')
console.log(`${results.length - failed.length}/${results.length} passed`)
if (failed.length) process.exit(1)
