/**
 * Phase 4 audit trail — selected agent calibrated linguistic injection.
 * Run: npx tsx scripts/audit-phase4-agent-calibration.ts
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { buildLanguageInjection } from '../lib/agents/cognitive-map-context'

const results: Array<{ check: string; pass: boolean; detail?: string }> = []

function assert(check: string, pass: boolean, detail?: string) {
  results.push({ check, pass, detail })
}

const firm = {
  vocabulary_signature: { value: ['load-bearing', 'swap-user'], confidence: 0.7 },
  reasoning_pattern: { value: 'first_principles', confidence: 0.65 },
  reasoning_direction: { value: 'specific_to_general', confidence: 0.6 },
  epistemic_stance: { value: 'questioning', confidence: 0.6 },
}

const calibrated = buildLanguageInjection(firm, 'agent_calibrated', 'en')
assert('agent_calibrated includes calibrated header', calibrated.includes('OUTPUT REGISTER (calibrated'))
assert('agent_calibrated includes vocab terms', calibrated.includes('load-bearing'))
assert('agent_calibrated includes first principles', calibrated.includes('first principles'))
assert('agent_calibrated includes direction', calibrated.includes('specifics toward generalisations'))
assert('agent_calibrated includes stance', calibrated.includes('questioning'))
assert('agent_calibrated says do not ghostwrite', calibrated.includes('do not ghostwrite'))
assert('agent_calibrated is not exploration LANGUAGE CALIBRATION', !calibrated.includes('LANGUAGE CALIBRATION'))

const light = buildLanguageInjection(firm, 'agent', 'en')
assert('agent light has generic OUTPUT REGISTER', light.includes('OUTPUT REGISTER: Match the sophistication'))
assert('agent light does not include vocab terms', !light.includes('load-bearing'))
assert('agent light is not calibrated header', !light.includes('OUTPUT REGISTER (calibrated'))

const explore = buildLanguageInjection(firm, 'exploration', 'en')
assert('exploration still elevates', explore.includes('LANGUAGE CALIBRATION'))
assert('exploration still says elevation not reflection', explore.includes('elevation not reflection'))

// Single firm field unlocks agent_calibrated
const oneField = buildLanguageInjection(
  { reasoning_pattern: { value: 'analogical', confidence: 0.7 } },
  'agent_calibrated',
  'en'
)
assert('one firm field unlocks agent_calibrated', oneField.includes('analogically'))

// One field does NOT unlock light agent (still needs 2)
const oneFieldAgent = buildLanguageInjection(
  { reasoning_pattern: { value: 'analogical', confidence: 0.7 } },
  'agent',
  'en'
)
assert(
  'one field does not unlock light agent',
  !oneFieldAgent.includes('OUTPUT REGISTER')
)

// Thin 0.4 calibrates agent_calibrated as provisional (Phase 5); light agent still blocked
const thin = buildLanguageInjection(
  {
    vocabulary_signature: { value: ['x'], confidence: 0.4 },
    reasoning_direction: { value: 'mixed', confidence: 0.4 },
    epistemic_stance: { value: 'mixed', confidence: 0.4 },
    reasoning_pattern: { value: 'mixed', confidence: 0.4 },
  },
  'agent_calibrated',
  'en'
)
assert(
  'thin 0.4 calibrates agent_calibrated provisionally',
  thin.includes('OUTPUT REGISTER (calibrated') && thin.includes('provisional')
)
const thinLight = buildLanguageInjection(
  {
    vocabulary_signature: { value: ['x'], confidence: 0.4 },
    reasoning_direction: { value: 'mixed', confidence: 0.4 },
    epistemic_stance: { value: 'mixed', confidence: 0.4 },
    reasoning_pattern: { value: 'mixed', confidence: 0.4 },
  },
  'agent',
  'en'
)
assert('thin 0.4 still blocked for light agent', !thinLight.includes('OUTPUT REGISTER'))

const developerSrc = readFileSync(resolve('app/agents/developer.ts'), 'utf8')
const synthesiserSrc = readFileSync(resolve('app/agents/synthesiser.ts'), 'utf8')
const advisorSrc = readFileSync(resolve('app/agents/advisor.ts'), 'utf8')
const connectorSrc = readFileSync(resolve('app/agents/connector.ts'), 'utf8')
const signalSrc = readFileSync(resolve('app/agents/signal.ts'), 'utf8')
const edgeAgents = readFileSync(resolve('supabase/functions/run-agents/index.ts'), 'utf8')
const edgeConnector = readFileSync(resolve('supabase/functions/run-connector/index.ts'), 'utf8')

assert(
  'developer uses agent_calibrated',
  developerSrc.includes("buildLanguageInjection(linguisticProfile, 'agent_calibrated'")
)
assert(
  'synthesiser uses agent_calibrated',
  synthesiserSrc.includes("buildLanguageInjection(linguisticProfile, 'agent_calibrated'")
)
assert(
  'advisor uses agent_calibrated',
  advisorSrc.includes("buildLanguageInjection(linguisticProfile, 'agent_calibrated'")
)
assert(
  'connector stays light agent',
  connectorSrc.includes("buildLanguageInjection(linguisticProfile, 'agent'") &&
    !connectorSrc.includes("'agent_calibrated'")
)
assert(
  'signal stays light agent',
  signalSrc.includes("buildLanguageInjection(linguisticProfile, 'agent'") &&
    !signalSrc.includes("'agent_calibrated'")
)
assert(
  'Edge run-agents uses agent_calibrated',
  edgeAgents.includes("buildLanguageInjection(linguisticProfile, 'agent_calibrated'")
)
assert(
  'Edge run-connector stays light agent',
  edgeConnector.includes("buildLanguageInjection(linguisticProfile, 'agent'") &&
    !edgeConnector.includes("'agent_calibrated'")
)

const failed = results.filter((r) => !r.pass)
console.log('PHASE 4 AUDIT TRAIL')
console.log('===================')
for (const r of results) {
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.check}${r.detail ? ' | ' + r.detail : ''}`)
}
console.log('-------------------')
console.log(`${results.length - failed.length}/${results.length} passed`)
if (failed.length) process.exit(1)
