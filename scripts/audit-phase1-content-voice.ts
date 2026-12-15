/**
 * Phase 1 audit trail — content voice consumption.
 * Run: npx tsx scripts/audit-phase1-content-voice.ts
 */
import { buildContentVoiceInjection } from '../lib/exploration/content-voice'
import { buildContentCreationInstructions } from '../lib/exploration/content-platforms'
import { buildLanguageInjection } from '../lib/agents/cognitive-map-context'

const results: Array<{ check: string; pass: boolean; detail?: string }> = []

function assert(check: string, pass: boolean, detail?: string) {
  results.push({ check, pass, detail })
}

const thinLing = {
  vocabulary_signature: { value: ['load-bearing'], confidence: 0.4 },
  reasoning_direction: { value: 'specific_to_general', confidence: 0.4 },
  epistemic_stance: { value: 'questioning', confidence: 0.4 },
  reasoning_pattern: { value: 'first_principles', confidence: 0.4 },
  metaphor_domains: { value: ['architecture'], confidence: 0.4 },
  argument_structure: { value: 'Case first, then claim.', confidence: 0.4 },
}

const mapLine =
  "This thinker's cognitive profile: systems thinker who reasons from specific_to_general. Epistemic stance is questioning. Model confidence: 0.72."

const thinVoice = buildContentVoiceInjection(thinLing, null, [], 'en', null)
assert('thin 0.4 linguistic produces content voice', thinVoice != null)
assert('thin fields marked provisional', !!thinVoice?.includes('provisional'))
assert('thin includes vocab', !!thinVoice?.includes('load-bearing'))
assert(
  'thin includes direction+stance',
  !!thinVoice?.includes('specific_to_general') && !!thinVoice?.includes('questioning')
)

const mapOnly = buildContentVoiceInjection(null, null, [], 'en', mapLine)
assert('map-only produces content voice', mapOnly != null)
assert(
  'map-only includes thinker model section',
  !!mapOnly?.includes('Thinker model (cognitive profile')
)
assert('map-only includes map text', !!mapOnly?.includes('systems thinker'))

const combined = buildContentVoiceInjection(
  thinLing,
  { tone: 'direct' },
  ['x'.repeat(50)],
  'en',
  mapLine
)
assert('combined has MIRROR + ELEVATE', !!combined?.includes('MIRROR + ELEVATE'))
assert(
  'combined has map + linguistic + fingerprint',
  !!(
    combined?.includes('Thinker model') &&
    combined?.includes('Linguistic patterns') &&
    combined?.includes('Style fingerprint')
  )
)

const belowVoice = buildContentVoiceInjection(
  { vocabulary_signature: { value: ['nope'], confidence: 0.39 } },
  null,
  [],
  'en',
  null
)
assert('below 0.4 linguistic alone => null', belowVoice == null)

const withVoice = buildContentCreationInstructions('linkedin', combined)
assert(
  'creation uses domain voice, not thinker-essay voice',
  withVoice.includes('DOMAIN VOICE') && !withVoice.includes('MIRROR + ELEVATE')
)
assert(
  'creation omits name when display name is missing',
  withVoice.includes('No Aevron display name is set')
)
const fallback = buildContentCreationInstructions('linkedin', null)
assert(
  'creation has no thinker-voice fallback',
  fallback.includes('DOMAIN VOICE') && !fallback.includes('CONTENT VOICE FALLBACK')
)
const named = buildContentCreationInstructions('linkedin', {
  displayName: 'Rohan',
  sourceLocked: true,
})
assert('source lock present on platform convert', named.includes('SOURCE LOCK'))
assert(
  'display name is the only allowed byline',
  named.includes('Rohan') && named.includes('Never invent, complete, guess')
)
assert('domain voice names marketer and analyst', named.includes('marketer') && named.includes('analyst'))
assert(
  "domain voice is this thinker's perspective",
  named.includes("thinker's perspective") && named.includes('first person')
)

const exploreInj = buildLanguageInjection(thinLing, 'exploration', 'en')
assert(
  'explore injection accepts thin 0.4 as provisional',
  exploreInj.includes('LANGUAGE CALIBRATION') && exploreInj.includes('provisional'),
  exploreInj.slice(0, 120)
)
const agentInj = buildLanguageInjection(thinLing, 'agent', 'en')
assert(
  'agent light injection still ignores thin 0.4 bundle',
  !agentInj.includes('OUTPUT REGISTER'),
  agentInj.slice(0, 120)
)

const firm = buildContentVoiceInjection(
  { vocabulary_signature: { value: ['swap-user'], confidence: 0.7 } },
  null,
  [],
  'en',
  null
)
assert(
  'firm field has no provisional tag',
  !!firm && firm.includes('swap-user') && !firm.includes('provisional')
)

const failed = results.filter((r) => !r.pass)
console.log('PHASE 1 AUDIT TRAIL')
console.log('===================')
for (const r of results) {
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.check}${r.detail ? ' | ' + r.detail : ''}`)
}
console.log('-------------------')
console.log(`${results.length - failed.length}/${results.length} passed`)
if (failed.length) process.exit(1)
