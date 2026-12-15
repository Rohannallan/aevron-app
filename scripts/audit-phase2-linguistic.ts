/**
 * Phase 2 audit trail — linguistic extractor schema/prompt + content-voice consumption.
 * Run: npx tsx scripts/audit-phase2-linguistic.ts
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildContentVoiceInjection } from '../lib/exploration/content-voice'
import { buildLanguageInjection } from '../lib/agents/cognitive-map-context'

const results: Array<{ check: string; pass: boolean; detail?: string }> = []

function assert(check: string, pass: boolean, detail?: string) {
  results.push({ check, pass, detail })
}

const extractorPath = resolve('supabase/functions/linguistic-extractor/index.ts')
const extractorSrc = readFileSync(extractorPath, 'utf8')

assert('MODEL remains Haiku', extractorSrc.includes("claude-haiku-4-5-20251001"))
assert('schema includes prose_habits', extractorSrc.includes('"prose_habits"'))
assert('schema includes elevation_notes', extractorSrc.includes('"elevation_notes"'))
assert(
  'prompt prefers dominant enum over mixed',
  extractorSrc.includes('Prefer a dominant value with lower confidence over "mixed"')
)
assert(
  'prompt defines elevation_notes for mirror+elevate',
  extractorSrc.includes('mirror AND elevate') || extractorSrc.includes('mirror + elevate')
)
assert(
  'thin-data weights samples/sessions',
  extractorSrc.includes('THIN DATA: weight these heavily')
)
assert(
  'applyThinDataCap caps prose_habits',
  /prose_habits:\s*cap\(extraction\.prose_habits\)/.test(extractorSrc)
)
assert(
  'applyThinDataCap caps elevation_notes',
  /elevation_notes:\s*cap\(extraction\.elevation_notes\)/.test(extractorSrc)
)
assert(
  'parseExtraction requires prose_habits',
  extractorSrc.includes('!prose_habits') && extractorSrc.includes('parseStringField(o.prose_habits)')
)
assert(
  'parseExtraction requires elevation_notes',
  extractorSrc.includes('!elevation_notes') &&
    extractorSrc.includes('parseStringField(o.elevation_notes)')
)
assert('THIN_DATA_MAX_CONFIDENCE still 0.4', /THIN_DATA_MAX_CONFIDENCE\s*=\s*0\.4/.test(extractorSrc))

const rich = {
  vocabulary_signature: { value: ['load-bearing'], confidence: 0.7 },
  prose_habits: {
    value: 'Short openers; dense middles; closes on a claim.',
    confidence: 0.65,
  },
  elevation_notes: {
    value: 'Keep case-first structure; elevate by cutting hedges and sharpening the opening claim.',
    confidence: 0.6,
  },
  argument_structure: { value: 'Case, stress-test, generalise.', confidence: 0.7 },
}

const voice = buildContentVoiceInjection(rich, null, [], 'en', null)
assert('content voice includes prose_habits', !!voice?.includes('Prose habits:'))
assert('content voice includes elevation_notes', !!voice?.includes('Elevation notes (mirror + elevate):'))
assert(
  'content voice includes elevation recipe text',
  !!voice?.includes('cutting hedges')
)

const thinNew = {
  prose_habits: { value: 'Faint short sentences.', confidence: 0.4 },
  elevation_notes: { value: 'Keep blunt tone; elevate structure.', confidence: 0.4 },
}
const thinVoice = buildContentVoiceInjection(thinNew, null, [], 'en', null)
assert('thin 0.4 new fields produce voice', thinVoice != null)
assert('thin new fields marked provisional', !!thinVoice?.includes('provisional'))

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
  'explore path accepts thin 0.4 as provisional (Phase 5)',
  explore.includes('LANGUAGE CALIBRATION') && explore.includes('provisional')
)

const failed = results.filter((r) => !r.pass)
console.log('PHASE 2 AUDIT TRAIL')
console.log('===================')
for (const r of results) {
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.check}${r.detail ? ' | ' + r.detail : ''}`)
}
console.log('-------------------')
console.log(`${results.length - failed.length}/${results.length} passed`)
if (failed.length) process.exit(1)
