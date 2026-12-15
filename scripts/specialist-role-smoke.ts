/**
 * Lightweight checks: taxonomy helpers + curated pack method differences.
 * Run: npx tsx scripts/specialist-role-smoke.ts
 */

import {
  slugifyRoleKey,
  matchCatalogRole,
} from '../lib/agents/specialist-role/taxonomy'
import type { SpecialistRoleRow } from '../lib/agents/specialist-role/types'
import {
  getCuratedPack,
  listCuratedPackIds,
} from '../lib/agents/domain-expertise/packs'
import { buildDomainExpertiseBlock } from '../lib/agents/domain-expertise/inject'
import type { SpecialistStanceResolution } from '../lib/agents/specialist-role/types'

function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg)
}

const fakeCatalog: SpecialistRoleRow[] = [
  {
    id: '1',
    key: 'finance_investing',
    label: 'Finance & investing',
    aliases: ['stock analysis', 'valuation'],
    parent_category: 'markets_capital',
    pack_source_default: 'curated',
    constructed_pack_text: null,
    constructed_pack_version: 0,
    curated_pack_id: 'finance_investing',
    sighting_count: 10,
    status: 'active',
    merged_into_key: null,
    registration_confidence: null,
    first_seen_at: '',
    last_seen_at: '',
  },
  {
    id: '2',
    key: 'food_fb',
    label: 'Food & beverage',
    aliases: ['chai', 'cafe'],
    parent_category: 'food_consumer',
    pack_source_default: 'curated',
    constructed_pack_text: null,
    constructed_pack_version: 0,
    curated_pack_id: 'food_fb',
    sighting_count: 3,
    status: 'active',
    merged_into_key: null,
    registration_confidence: null,
    first_seen_at: '',
    last_seen_at: '',
  },
]

assert(slugifyRoleKey('Clinical Nutrition') === 'clinical_nutrition', 'slugify')
assert(matchCatalogRole(fakeCatalog, 'finance_investing', 'x')?.via === 'key', 'match key')
assert(
  matchCatalogRole(fakeCatalog, 'other', 'stock analysis')?.role.key === 'finance_investing',
  'match alias'
)
assert(matchCatalogRole(fakeCatalog, 'chai_brand', 'chai')?.role.key === 'food_fb', 'match food alias')

const finance = getCuratedPack('finance_investing', 'analyst')
const food = getCuratedPack('food_fb', 'validator')
const research = getCuratedPack('research_methods', 'validator')
const footballAnalyst = getCuratedPack('football_coaching', 'analyst')
const footballExplainer = getCuratedPack('football_coaching', 'explainer')
const startupDev = getCuratedPack('startup_founder', 'developer')

assert(!!finance && !!food && !!research, 'core curated packs')
assert(listCuratedPackIds().length >= 8, 'curated registry size')

// Method differs by domain (not just jargon)
assert(
  finance!.analytical_separations.toLowerCase().includes('cash flow') ||
    finance!.analytical_separations.toLowerCase().includes('p&l'),
  'finance has P&L/cash separation'
)
assert(
  food!.falsifiers_and_measure_next.toLowerCase().includes('transaction') ||
    food!.good_work_means.toLowerCase().includes('outlet'),
  'food is outlet-econ native'
)
assert(
  research!.failure_modes.toLowerCase().includes('willingness-to-pay') ||
    research!.failure_modes.toLowerCase().includes('cac'),
  'research forbids startup CAC theatre'
)
assert(
  !research!.good_work_means.toLowerCase().includes('operating margin'),
  'research must not use finance good_work frame'
)

// Agent overlay differs within same domain
assert(
  footballAnalyst!.agent_overlay !== footballExplainer!.agent_overlay,
  'football analyst vs explainer overlays differ'
)
assert(
  footballExplainer!.agent_overlay!.toLowerCase().includes('explainer'),
  'explainer overlay present'
)
assert(
  startupDev!.agent_overlay!.toLowerCase().includes('developer'),
  'developer overlay present'
)
assert(
  finance!.agent_overlay!.toLowerCase().includes('p&l') ||
    finance!.agent_overlay!.toLowerCase().includes('steelman'),
  'finance analyst overlay is method-specific'
)

const stance: SpecialistStanceResolution = {
  specialist_role: 'finance_investing',
  domain_label: 'Finance & investing',
  secondary_roles: [{ specialist_role: 'food_fb', domain_label: 'Food & beverage' }],
  confidence: 0.9,
  rationale: 'test',
  profile_prior: 'football_coach',
  override: true,
  pack_source: 'curated',
  taxonomy_action: 'matched',
  resolved_at: new Date().toISOString(),
}

const block = buildDomainExpertiseBlock(finance!, stance)
assert(block.includes('DOMAIN EXPERTISE'), 'inject header')
assert(block.includes('override_profile=true'), 'override flag')
assert(block.includes('Secondary domains'), 'secondary roles surfaced')
assert(block.includes('Composition lens'), 'lens separation note')
assert(block.includes('arithmetically impossible') || block.includes('impossible'), 'finance gates in block')

console.log('specialist-role-smoke: ok')
console.log('curated packs:', listCuratedPackIds().join(', '))
