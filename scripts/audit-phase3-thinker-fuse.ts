/**
 * Phase 3 audit trail — hard fuse + thinking_summary injection.
 * Run: npx tsx scripts/audit-phase3-thinker-fuse.ts
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  hardFuseLinguisticIntoCognitiveAxes,
  LINGUISTIC_FUSE_GATE,
} from '../lib/agents/cognitive-map-fuse'
import { buildCognitiveMapInjection, buildLanguageInjection } from '../lib/agents/cognitive-map-context'
import { buildContentVoiceInjection } from '../lib/exploration/content-voice'

const results: Array<{ check: string; pass: boolean; detail?: string }> = []

function assert(check: string, pass: boolean, detail?: string) {
  results.push({ check, pass, detail })
}

assert('fuse gate is 0.5', LINGUISTIC_FUSE_GATE === 0.5)

const baseMap = {
  thinking_style: { value: 'mixed', confidence: 0.4 },
  reasoning_direction: { value: 'mixed', confidence: 0.4 },
  epistemic_stance: { value: 'mixed', confidence: 0.4 },
}

// High linguistic overwrites weak map
const fusedHigh = hardFuseLinguisticIntoCognitiveAxes(baseMap, {
  reasoning_pattern: { value: 'first_principles', confidence: 0.7 },
  reasoning_direction: { value: 'specific_to_general', confidence: 0.65 },
  epistemic_stance: { value: 'questioning', confidence: 0.6 },
})
assert('fuse: pattern → thinking_style', fusedHigh.thinking_style.value === 'first_principles')
assert('fuse: direction', fusedHigh.reasoning_direction.value === 'specific_to_general')
assert('fuse: stance', fusedHigh.epistemic_stance.value === 'questioning')
assert(
  'fuse: confidence takes max',
  fusedHigh.thinking_style.confidence === 0.7
)

// Thin linguistic 0.4 does not fuse
const fusedThin = hardFuseLinguisticIntoCognitiveAxes(baseMap, {
  reasoning_pattern: { value: 'analogical', confidence: 0.4 },
})
assert(
  'thin 0.4 does not fuse',
  fusedThin.thinking_style.value === 'mixed' && fusedThin.thinking_style.confidence === 0.4
)

// Stronger contradicting map wins
const strongMap = {
  thinking_style: { value: 'analogical', confidence: 0.8 },
  reasoning_direction: { value: 'general_to_specific', confidence: 0.75 },
  epistemic_stance: { value: 'declarative', confidence: 0.7 },
}
const fusedKeep = hardFuseLinguisticIntoCognitiveAxes(strongMap, {
  reasoning_pattern: { value: 'first_principles', confidence: 0.55 },
  reasoning_direction: { value: 'specific_to_general', confidence: 0.55 },
  epistemic_stance: { value: 'questioning', confidence: 0.55 },
})
assert('stronger map keeps thinking_style', fusedKeep.thinking_style.value === 'analogical')
assert('stronger map keeps direction', fusedKeep.reasoning_direction.value === 'general_to_specific')
assert('stronger map keeps stance', fusedKeep.epistemic_stance.value === 'declarative')

// Equal confidence + disagree → linguistic wins (map not strictly higher)
const tied = hardFuseLinguisticIntoCognitiveAxes(
  { thinking_style: { value: 'mixed', confidence: 0.6 }, reasoning_direction: { value: 'mixed', confidence: 0.5 }, epistemic_stance: { value: 'mixed', confidence: 0.5 } },
  { reasoning_pattern: { value: 'first_principles', confidence: 0.6 } }
)
assert('tied confidence → linguistic wins', tied.thinking_style.value === 'first_principles')

const synthSrc = readFileSync(
  resolve('supabase/functions/thinker-model-synthesiser/index.ts'),
  'utf8'
)
assert('Pass1 schema includes thinking_summary', synthSrc.includes('"thinking_summary"'))
assert('Pass1 parse requires thinking_summary', synthSrc.includes('!thinking_summary'))
assert(
  'Pass1 applies hard fuse before minimal cap',
  /hardFuseLinguisticIntoMap\(validated1[\s\S]*?applyMinimalCognitiveCap\(fused/.test(synthSrc)
)
assert('fuse gate constant in Edge', synthSrc.includes('LINGUISTIC_FUSE_GATE = 0.5'))
assert('prompt says HARD PRIOR', synthSrc.includes('HARD PRIOR'))

const injection = buildCognitiveMapInjection({
  thinking_style: { value: 'first_principles', confidence: 0.7 },
  reasoning_direction: { value: 'specific_to_general', confidence: 0.65 },
  epistemic_stance: { value: 'questioning', confidence: 0.6 },
  thinking_summary:
    'Builds from fundamentals, opens with a concrete case, then stress-tests before generalising.',
  active_frontier: { themes: ['agent orchestration'] },
  model_confidence: 0.72,
})
assert('injection includes How they think', !!injection?.includes('How they think:'))
assert(
  'injection includes summary text',
  !!injection?.includes('Builds from fundamentals')
)

const content = buildContentVoiceInjection(null, null, [], 'en', injection)
assert('content voice receives summary via map injection', !!content?.includes('Builds from fundamentals'))

const explore = buildLanguageInjection(
  {
    vocabulary_signature: { value: ['x'], confidence: 0.4 },
    reasoning_direction: { value: 'mixed', confidence: 0.4 },
    epistemic_stance: { value: 'mixed', confidence: 0.4 },
  },
  'exploration',
  'en'
)
assert(
  'explore accepts thin linguistic provisionally (Phase 5)',
  explore.includes('LANGUAGE CALIBRATION') && explore.includes('provisional')
)

const edgeAgents = readFileSync(resolve('supabase/functions/run-agents/index.ts'), 'utf8')
const edgeConnector = readFileSync(resolve('supabase/functions/run-connector/index.ts'), 'utf8')
assert('run-agents injects thinking_summary', edgeAgents.includes('How they think:'))
assert('run-connector injects thinking_summary', edgeConnector.includes('How they think:'))

const failed = results.filter((r) => !r.pass)
console.log('PHASE 3 AUDIT TRAIL')
console.log('===================')
for (const r of results) {
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.check}${r.detail ? ' | ' + r.detail : ''}`)
}
console.log('-------------------')
console.log(`${results.length - failed.length}/${results.length} passed`)
if (failed.length) process.exit(1)
