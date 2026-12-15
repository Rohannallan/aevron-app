/**
 * P4 multi-domain regression fixtures (no DB / no network).
 * Covers: stance cue formatting, peer capability modules, finance compute,
 * taxonomy match/register simulation, feature-flag default.
 *
 * Run: npx tsx scripts/domain-expertise-p4-regression.ts
 */

import {
  parseDomainStanceMeta,
  formatDomainStanceCue,
  domainStanceVerb,
} from '../lib/agents/domain-stance-meta'
import {
  buildCapabilityBundle,
  listPeerCapabilityModules,
  computeFinanceMetrics,
  scanFinanceArithmeticRisks,
  flattenAnalystOutputForScan,
} from '../lib/agents/capabilities'
import {
  matchCatalogRole,
  slugifyRoleKey,
} from '../lib/agents/specialist-role/taxonomy'
import { isDomainExpertiseEnabled } from '../lib/agents/specialist-role/types'
import { getCuratedPack } from '../lib/agents/domain-expertise/packs'
import { buildClusterCaptureContent } from '../lib/agents/synthesiser-domain-context'
import {
  parseFinanceFilingChecklist,
  formatFinanceChecklistBlock,
  isFinanceTier3ChecklistCapture,
} from '../lib/agents/tier3-finance-checklist'
import { shouldForceTier3, isFilingsOrEarningsIntent } from '../lib/agents/tier3-force'
import type { SpecialistRoleRow } from '../lib/agents/specialist-role/types'

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg)
}

// ── Feature flag default ON ──────────────────────────────────────────────────
assert(isDomainExpertiseEnabled() === true, 'DOMAIN_EXPERTISE_V1 defaults ON when unset')

// ── Stance cue formatting ────────────────────────────────────────────────────
const meta = parseDomainStanceMeta({
  domain_expertise_enabled: true,
  domain_label: 'Finance & investing',
  specialist_role: 'finance_investing',
  capability_modules_applied: ['shared', 'finance'],
  pack_id: 'finance_investing',
  pack_source: 'curated',
  taxonomy_action: 'matched',
})
assert(!!meta, 'parse stance meta')
assert(
  formatDomainStanceCue(meta!) === 'Finance & investing · shared, finance',
  'cue format'
)
assert(domainStanceVerb('analyst') === 'Analysed as', 'analyst verb')
assert(domainStanceVerb('validator') === 'Validated as', 'validator verb')
assert(domainStanceVerb('signal') === 'Signalled as', 'signal verb')
assert(domainStanceVerb('synthesiser') === 'Synthesised as', 'synthesiser verb')
assert(parseDomainStanceMeta({ domain_expertise_enabled: false }) === null, 'disabled → null')
assert(
  parseDomainStanceMeta({
    domain_expertise_enabled: false,
    domain_expertise_soft_fail: true,
  }) === null,
  'soft-fail → no UI cue'
)

// ── Fixtures: expected modules per capture class ─────────────────────────────
type Fixture = {
  name: string
  role: string
  capture: string
  expectModules: string[]
  agent: 'analyst' | 'validator' | 'advisor' | 'executor'
}

const fixtures: Fixture[] = [
  {
    name: 'Tesla Q2 finance',
    role: 'finance_investing',
    agent: 'analyst',
    capture: `Tesla reported Q2 2026 revenue of $28.24 billion, up 26% year over year.
Operating expenses increased 47%, operating income $398 million, operating margin 1.4%.
Negative free cash flow of $1.09 billion. Stock at $311, 288 times trailing earnings.`,
    expectModules: ['shared', 'finance'],
  },
  {
    name: 'Football coaching session',
    role: 'football_coaching',
    agent: 'executor',
    capture:
      'Left side broke down again second half. Same full-back isolation we saw Thursday. Need a session that forces underlap recovery.',
    expectModules: ['shared', 'football_coaching'],
  },
  {
    name: 'Chai / F&B unit economics',
    role: 'food_fb',
    agent: 'validator',
    capture:
      'India organised cafe market $10B to $20B. 50M daily consumers. Building grab-and-go chai network. Reversal: outlet unit economics do not close.',
    expectModules: ['shared', 'food_fb'],
  },
  {
    name: 'Research methods',
    role: 'research_methods',
    agent: 'validator',
    capture:
      'Hypothesis: spaced retrieval improves long-term retention. Need power analysis and threats to validity — not market size.',
    expectModules: ['shared', 'research_methods'],
  },
  {
    name: 'Startup founder',
    role: 'startup_founder',
    agent: 'advisor',
    capture: 'Huge TAM. No paid users yet. Thinking of raising seed on narrative alone.',
    expectModules: ['shared', 'startup_saas'],
  },
]

for (const f of fixtures) {
  const bundle = buildCapabilityBundle({
    pipelineAgent: f.agent,
    specialistRole: f.role,
    domainLabel: f.role,
    captureContent: f.capture,
  })
  for (const m of f.expectModules) {
    assert(bundle.moduleIds.includes(m as never), `${f.name} missing module ${m}`)
  }
  // Peer equality: finance fixture is not the only one with a domain module beyond shared
  if (f.role !== 'general') {
    assert(bundle.moduleIds.length >= 2, `${f.name} has domain module + shared`)
  }
}

// Finance: no invented incremental $/ $ when OpEx absolute missing
const tesla = fixtures[0]!
const computed = computeFinanceMetrics(tesla.capture)
assert(computed.derived.incrementalOpexPerRevenueDollar == null, 'no invented OpEx/$')
assert(
  computed.warnings.some((w) => w.toLowerCase().includes('do not invent')),
  'warn against inventing ratio'
)

// Research forbids CAC theatre in gates
const researchBundle = buildCapabilityBundle({
  pipelineAgent: 'validator',
  specialistRole: 'research_methods',
  domainLabel: 'Research',
  captureContent: fixtures[3]!.capture,
})
assert(researchBundle.capabilitiesBlock.toLowerCase().includes('cac'), 'research CAC forbid')

// Curated packs exist for fixture roles
for (const role of [
  'finance_investing',
  'football_coaching',
  'food_fb',
  'research_methods',
  'startup_founder',
] as const) {
  assert(!!getCuratedPack(role, 'analyst'), `curated pack ${role}`)
}

// ── Live taxonomy simulation: new domain registers; second match merges ──────
const seedCatalog: SpecialistRoleRow[] = [
  {
    id: '1',
    key: 'finance_investing',
    label: 'Finance & investing',
    aliases: ['valuation'],
    parent_category: 'markets_capital',
    pack_source_default: 'curated',
    constructed_pack_text: null,
    constructed_pack_version: 0,
    curated_pack_id: 'finance_investing',
    sighting_count: 1,
    status: 'active',
    merged_into_key: null,
    registration_confidence: null,
    first_seen_at: '',
    last_seen_at: '',
  },
]

const newKey = slugifyRoleKey('Clinical Nutrition')
assert(newKey === 'clinical_nutrition', 'new domain key')
assert(matchCatalogRole(seedCatalog, newKey, 'Clinical Nutrition') === null, 'first sighting unmatched')

// Simulate register into live catalog
const grown: SpecialistRoleRow[] = [
  ...seedCatalog,
  {
    id: '2',
    key: newKey,
    label: 'Clinical Nutrition',
    aliases: ['nutrition science'],
    parent_category: 'open',
    pack_source_default: 'constructed',
    constructed_pack_text: null,
    constructed_pack_version: 0,
    curated_pack_id: null,
    sighting_count: 1,
    status: 'active',
    merged_into_key: null,
    registration_confidence: 0.8,
    first_seen_at: '',
    last_seen_at: '',
  },
]

const second = matchCatalogRole(grown, newKey, 'Clinical Nutrition')
assert(second?.via === 'key', 'second capture matches registered key')
const aliasHit = matchCatalogRole(grown, 'other', 'nutrition science')
assert(aliasHit?.role.key === newKey, 'alias merge path')

// Unknown domain → shared only (quality floor via constructor elsewhere)
const generalBundle = buildCapabilityBundle({
  pipelineAgent: 'analyst',
  specialistRole: 'general',
  domainLabel: 'General',
  captureContent: 'No domain signal here.',
})
assert(
  generalBundle.moduleIds.length === 1 && generalBundle.moduleIds[0] === 'shared',
  'general → shared only'
)

assert(listPeerCapabilityModules().length === 6, 'six peer modules')

// ── Finance Tier-3 checklist + force external ────────────────────────────────
assert(isFilingsOrEarningsIntent('NVIDIA 10-Q customer concentration and buyback'), 'filings intent')
assert(isFinanceTier3ChecklistCapture('NVIDIA authorized $80B buyback, executed $20.2B'), 'finance checklist capture')
assert(shouldForceTier3('casual reflection only', {}) === false, 'no force casual')
assert(shouldForceTier3('x', { requiresExternal: true }) === true, 'force requires_external')
assert(shouldForceTier3('See the 10-Q for concentration', {}) === true, 'force filings')
assert(
  shouldForceTier3('Cleanmax Q1 FY27 financials revenue PAT', {}) === true,
  'force finance domain ask across agents'
)

const checklistSample = parseFinanceFilingChecklist(`{
  "ticker_or_company": "NVIDIA",
  "period": "Q1",
  "buyback_authorization": { "value": "$80B additional authorized", "status": "found", "source_note": "10-Q" },
  "buyback_executed_period": { "value": "$20.2B", "status": "found", "source_note": "10-Q" },
  "buyback_executed_ytd": { "value": null, "status": "not_retrieved", "source_note": null },
  "debt_and_liquidity": { "value": "$8.5B debt", "status": "found", "source_note": "10-Q" },
  "operating_cash_flow": { "value": ">$50B", "status": "found", "source_note": "10-Q" },
  "rd_expense": { "value": "$6.32B", "status": "found", "source_note": "10-Q" },
  "major_commitments": { "value": "cloud/lease/supply", "status": "found", "source_note": "10-Q" },
  "customer_concentration": { "value": "21%, 17%, 16%", "status": "found", "source_note": "10-Q" },
  "one_time_items_in_earnings": { "value": "unrealized gains", "status": "found", "source_note": "10-Q" },
  "segment_reporting_notes": { "value": "Edge Computing reclass", "status": "found", "source_note": "10-Q" },
  "missing_from_retrieval": [],
  "narrative_facts": "Data Center majority of revenue"
}`)
assert(!!checklistSample, 'parse checklist')
assert(checklistSample!.customer_concentration.status === 'found', 'concentration found')
assert(
  formatFinanceChecklistBlock(checklistSample!).includes('AUTHORIZATION'),
  'checklist block separates authorization'
)
assert(
  formatFinanceChecklistBlock(checklistSample!).includes('21%, 17%, 16%'),
  'checklist includes concentration'
)

const financeGates = buildCapabilityBundle({
  pipelineAgent: 'analyst',
  specialistRole: 'finance_investing',
  domainLabel: 'Finance',
  captureContent: 'NVIDIA $80B buyback authorization',
})
assert(financeGates.capabilitiesBlock.toLowerCase().includes('authorization'), 'finance gate buyback')
assert(financeGates.capabilitiesBlock.toLowerCase().includes('leveraged'), 'finance gate leverage')
assert(financeGates.capabilitiesBlock.toLowerCase().includes('customer concentration'), 'finance gate concentration')
assert(financeGates.capabilitiesBlock.toLowerCase().includes('period'), 'finance gate period arithmetic')
assert(financeGates.capabilitiesBlock.toLowerCase().includes('portfolio average'), 'finance gate store unit econ')
assert(financeGates.capabilitiesBlock.toLowerCase().includes('pat/net profit'), 'finance gate pat≠cash')
assert(financeGates.capabilitiesBlock.toLowerCase().includes('p&l layering'), 'finance gate P&L layering')
assert(financeGates.capabilitiesBlock.toLowerCase().includes('cross-subsidy'), 'finance gate cross-subsidy')
assert(financeGates.capabilitiesBlock.toLowerCase().includes('false precision'), 'finance gate false precision')

// ── Eternal / Blinkit period-arithmetic fixtures ─────────────────────────────
const eternalCapture = `Eternal Q1 results: valued at ₹2.86 trillion market cap.
Net profit / PAT of ₹92 crore in the quarter. Adjusted EBITDA ₹555 crore for Q1.
Blinkit adjusted EBITDA of ₹102 crore across 2,443 stores. Capex ₹2.5 crore per store.
Management targets $1 billion consolidated adjusted EBITDA annually.`

const eternalComputed = computeFinanceMetrics(eternalCapture)
assert(eternalComputed.extracted.netProfitPeriod === 'quarterly', 'eternal PAT period quarterly')
assert(eternalComputed.extracted.ebitdaPeriod === 'quarterly', 'eternal EBITDA period quarterly')
assert(
  eternalComputed.derived.peIfQuarterlyMisusedAsTrailing != null &&
    eternalComputed.derived.peIfQuarterlyMisusedAsTrailing > 2000,
  'forbidden ~3100× style multiple detected'
)
assert(
  eternalComputed.derived.trailingPeFromAnnualizedPat != null &&
    eternalComputed.derived.trailingPeFromAnnualizedPat < 1500,
  'annualised trailing P/E much lower than quarterly misuse'
)
assert(
  eternalComputed.derived.growthMultipleIfQuarterMisused != null &&
    eternalComputed.derived.growthMultipleToAnnualTarget != null &&
    eternalComputed.derived.growthMultipleIfQuarterMisused >
      eternalComputed.derived.growthMultipleToAnnualTarget * 2,
  'annual÷quarter >> annual÷annualised'
)
assert(
  eternalComputed.derived.ebitdaPerStorePortfolioAverage != null,
  'portfolio average store EBITDA derived'
)
assert(
  eternalComputed.warnings.some((w) => w.includes('PERIOD GATE')),
  'period gate warning present'
)

const badEternalProse = {
  what_numbers_say:
    'Trailing P/E around 3100×. The $1B EBITDA target is ~15× current run-rate. EBITDA per store looks thin. PAT can fund the next wave of stores. Inventory loss is 2× EBITDA — catastrophic. Like Tesla, Eternal is priced on narrative.',
}
const eternalScan = scanFinanceArithmeticRisks(
  flattenAnalystOutputForScan(badEternalProse),
  eternalComputed
)
assert(
  eternalScan.some((w) => w.code === 'quarterly_pat_as_trailing_pe'),
  'soft scan catches quarterly-as-trailing PE'
)
assert(
  eternalScan.some((w) => w.code === 'annual_target_over_quarter'),
  'soft scan catches annual÷quarter run-rate'
)
assert(
  eternalScan.some((w) => w.code === 'pat_as_funding_capacity'),
  'soft scan catches PAT-as-funding'
)

// Supplemental checklist text feeds compute
const withChecklist = computeFinanceMetrics('Eternal retail expansion thesis.', {
  supplementalContent:
    'Q2 net profit ₹80 crore. Market capitalisation ₹2.5 trillion. Adjusted EBITDA ₹400 crore quarterly.',
})
assert(withChecklist.extracted.netProfit != null, 'checklist supplemental extracts PAT')
assert(withChecklist.extracted.marketCap != null, 'checklist supplemental extracts mcap')

// ── P&L layering / inventory double-count (Eternal Q1 critique) ───────────────
const eternalLayeringCapture = `Eternal Q1 FY27: food delivery adjusted EBITDA ₹606 crore vs Blinkit ₹102 crore.
Blinkit inventory losses ₹308 crore (~1.8% of NOV), already included in COGS and gross profit.
Consolidated PAT ₹92 crore. Management said inventory-loss rate fairly asymptotic.`

const layeringComputed = computeFinanceMetrics(eternalLayeringCapture)
assert(layeringComputed.extracted.inventoryLoss === 308, 'extract inventory loss 308')
assert(layeringComputed.extracted.ebitdaSegment === 102, 'extract Blinkit EBITDA')
assert(layeringComputed.extracted.ebitdaMatureSegment === 606, 'extract food delivery EBITDA')
assert(
  layeringComputed.extracted.inventoryLossAlreadyInEbitda === true,
  'inventory already in EBITDA/COGS'
)
assert(
  layeringComputed.warnings.some((w) => w.includes('P&L LAYERING GATE')),
  'P&L layering warning'
)
assert(
  layeringComputed.warnings.some((w) => w.includes('MIX ≠ SUBSIDY')),
  'mix≠subsidy warning'
)

const badLayeringProse = {
  what_numbers_say: `Blinkit's ₹102 crore sits on inventory losses of ₹308 crore — cash drag from shrinkage alone is roughly 3× the reported EBITDA, so it is still net-subsidised. The consolidated PAT of ₹92 crore means the profitability buffer is consumed by inventory losses. Food delivery at 5.6% is already near its structural ceiling for a marketplace duopoly. One quarter of food delivery deceleration would surface the cross-subsidy as a reported P&L drag within two to three quarters.`,
}
const layeringScan = scanFinanceArithmeticRisks(
  flattenAnalystOutputForScan(badLayeringProse),
  layeringComputed
)
assert(
  layeringScan.some((w) => w.code === 'inventory_loss_double_count'),
  'soft scan catches inventory double-count'
)
assert(
  layeringScan.some((w) => w.code === 'pat_vs_inventory_loss'),
  'soft scan catches PAT vs inventory'
)
assert(
  layeringScan.some((w) => w.code === 'cross_subsidy_unproven'),
  'soft scan catches unproven cross-subsidy'
)
assert(
  layeringScan.some((w) => w.code === 'invented_margin_ceiling'),
  'soft scan catches invented margin ceiling'
)
assert(
  layeringScan.some((w) => w.code === 'false_precision_timeline'),
  'soft scan catches false-precision timeline'
)

// ── Synthesiser cluster homology capture blob + modules ──────────────────────
const mixedCluster = buildClusterCaptureContent(
  [
    {
      id: 'a',
      raw_content: 'Tesla operating margin 1.4% while trading at 288x earnings.',
      themes: ['tesla', 'valuation'],
      idea_domain: 'finance',
      domain_field: 'Finance & investing',
    },
    {
      id: 'b',
      raw_content: 'Seed narrative without paid users — runway is the real constraint.',
      themes: ['fundraising'],
      idea_domain: 'startup',
      domain_field: 'Startup founder',
    },
    {
      id: 'c',
      raw_content: 'Same pattern: story premium outruns unit proof.',
      themes: ['narrative'],
      idea_domain: null,
      domain_field: null,
    },
  ],
  [
    {
      insight: 'Both captures treat narrative premium as detached from proven unit economics.',
      insight_score: 0.8,
    },
  ]
)
assert(mixedCluster.captureContent.includes('CLUSTER'), 'cluster capture header')
assert(mixedCluster.captureContent.includes('DOMAIN HISTOGRAM'), 'domain histogram')
assert(mixedCluster.themes.includes('tesla') && mixedCluster.themes.includes('fundraising'), 'theme union')

const synthBundle = buildCapabilityBundle({
  pipelineAgent: 'synthesiser',
  specialistRole: 'finance_investing',
  domainLabel: 'Finance & investing',
  captureContent: mixedCluster.captureContent,
  secondaryRoles: [{ specialist_role: 'startup_founder', domain_label: 'Startup founder' }],
})
assert(synthBundle.moduleIds.includes('shared'), 'synth shared')
assert(synthBundle.moduleIds.includes('finance'), 'synth primary finance')
assert(synthBundle.moduleIds.includes('startup_saas'), 'synth secondary startup')
assert(!!getCuratedPack('finance_investing', 'synthesiser'), 'finance synthesiser overlay pack')

console.log('domain-expertise-p4-regression: ok')
console.log(
  'fixtures:',
  fixtures.map((f) => f.name).join(' | ')
)
