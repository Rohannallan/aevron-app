/**
 * Capability module smoke tests (no DB).
 * Run: npx tsx scripts/capabilities-smoke.ts
 */

import {
  buildCapabilityBundle,
  listPeerCapabilityModules,
  computeFinanceMetrics,
  scanFoodUnitEconHints,
} from '../lib/agents/capabilities'

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg)
}

const peers = listPeerCapabilityModules()
assert(peers.includes('shared'), 'shared peer')
assert(peers.includes('finance'), 'finance peer')
assert(peers.includes('football_coaching'), 'football peer')
assert(peers.includes('food_fb'), 'food peer')
assert(peers.includes('research_methods'), 'research peer')
assert(peers.includes('startup_saas'), 'startup peer')
assert(peers.length === 6, 'six peer modules including shared')

// Finance Tesla-like capture: % growth without absolute OpEx → must warn, not invent $2/$1
const teslaLike = `
Tesla reported Q2 2026 revenue of $28.24 billion, up 26% year over year.
Operating expenses increased 47%, operating income declined 57% to only $398 million,
operating margin fell to 1.4%. Capex $5.79 billion, negative free cash flow of $1.09 billion.
Stock trades at $311.21, valuing the company at approximately $1.10 trillion and 288 times trailing earnings.
`

const fin = computeFinanceMetrics(teslaLike)
assert(fin.extracted.revenue === 28.24, 'revenue extracted')
assert(fin.derived.revenueYoYGrowthPct === 26, 'revenue yoy')
assert(fin.derived.opexYoYGrowthPct === 47, 'opex yoy')
assert(
  fin.derived.incrementalOpexPerRevenueDollar == null,
  'must NOT invent incremental OpEx/$ without absolute OpEx'
)
assert(
  fin.warnings.some((w) => w.toLowerCase().includes('do not invent')),
  'warning against inventing dollar ratio'
)

const finBundle = buildCapabilityBundle({
  pipelineAgent: 'analyst',
  specialistRole: 'finance_investing',
  domainLabel: 'Finance & investing',
  captureContent: teslaLike,
})
assert(finBundle.moduleIds.includes('shared'), 'finance run has shared')
assert(finBundle.moduleIds.includes('finance'), 'finance run has finance')
assert(finBundle.capabilitiesBlock.includes('COMPUTED METRICS'), 'computed metrics injected')
assert(finBundle.capabilitiesBlock.includes('arithmetically impossible') || finBundle.capabilitiesBlock.includes('impossible'), 'valuation gate')

// Football
const foot = buildCapabilityBundle({
  pipelineAgent: 'executor',
  specialistRole: 'football_coaching',
  domainLabel: 'Football coaching',
  captureContent: 'Left side broke down again second half. Same full-back isolation.',
})
assert(foot.moduleIds.includes('football_coaching'), 'football module')
assert(foot.capabilitiesBlock.includes('PATTERN vs NOISE'), 'football gates')
assert(!foot.moduleIds.includes('finance'), 'football is not finance')

// Food
const foodHints = scanFoodUnitEconHints(
  'India chai market size is $10.5B growing to $20.5B. 50M daily consumers. No outlet economics yet.'
)
assert(foodHints.mentionsTamOrCategoryOnly, 'TAM without unit econ flagged')

const food = buildCapabilityBundle({
  pipelineAgent: 'validator',
  specialistRole: 'food_fb',
  domainLabel: 'Food & beverage',
  captureContent:
    'India chai market size is $10.5B. 50M daily consumers. Building grab-and-go network.',
})
assert(food.moduleIds.includes('food_fb'), 'food module')
assert(food.capabilitiesBlock.includes('OUTLET UNIT-ECON'), 'food checklist')
assert(food.capabilitiesBlock.includes('WARNING'), 'TAM warning surfaced')

// Research — no CAC theatre
const research = buildCapabilityBundle({
  pipelineAgent: 'validator',
  specialistRole: 'research_methods',
  domainLabel: 'Research methods',
  captureContent: 'Testing whether spaced retrieval improves retention in undergrads.',
})
assert(research.moduleIds.includes('research_methods'), 'research module')
assert(research.capabilitiesBlock.toLowerCase().includes('cac'), 'forbids CAC frame')

// Startup/SaaS
const startup = buildCapabilityBundle({
  pipelineAgent: 'advisor',
  specialistRole: 'startup_founder',
  domainLabel: 'Startup / founder',
  captureContent: 'TAM is huge. We have no paid users yet.',
})
assert(startup.moduleIds.includes('startup_saas'), 'startup module')
assert(startup.capabilitiesBlock.includes('TAM'), 'TAM gate')

// Secondary role pulls second module
const hybrid = buildCapabilityBundle({
  pipelineAgent: 'analyst',
  specialistRole: 'finance_investing',
  domainLabel: 'Finance',
  captureContent: teslaLike,
  secondaryRoles: [{ specialist_role: 'food_fb', domain_label: 'F&B' }],
})
assert(hybrid.moduleIds.includes('finance') && hybrid.moduleIds.includes('food_fb'), 'hybrid modules')

// Unknown domain → shared only
const general = buildCapabilityBundle({
  pipelineAgent: 'analyst',
  specialistRole: 'general',
  domainLabel: 'General',
  captureContent: 'Random thought about the weather.',
})
assert(general.moduleIds.length === 1 && general.moduleIds[0] === 'shared', 'general → shared only')

console.log('capabilities-smoke: ok')
console.log('peers:', peers.join(', '))
