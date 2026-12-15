import type { CapabilityBundle, CapabilityContext, CapabilityModuleId } from './types'
import { runSharedCapability } from './shared'
import { runFinanceCapability } from './finance'
import { runFootballCapability } from './football'
import { runFoodFbCapability } from './food_fb'
import { runResearchCapability } from './research'
import { runStartupSaasCapability } from './startup_saas'

/** Map specialist_role → domain capability module (shared is always added separately). */
const ROLE_TO_MODULE: Record<string, CapabilityModuleId> = {
  finance_investing: 'finance',
  corporate_strategy: 'finance',
  macro_economics: 'finance',
  fintech: 'finance',
  real_estate: 'finance',
  football_coaching: 'football_coaching',
  sports_performance: 'football_coaching',
  athlete_development: 'football_coaching',
  food_fb: 'food_fb',
  consumer_brand: 'food_fb',
  retail_operations: 'food_fb',
  research_methods: 'research_methods',
  education_learning: 'research_methods',
  startup_founder: 'startup_saas',
  saas_product: 'startup_saas',
  marketing_growth: 'startup_saas',
  sales_gtm: 'startup_saas',
}

function resolveDomainModuleIds(
  specialistRole: string,
  secondaryRoles?: Array<{ specialist_role: string; domain_label: string }>
): CapabilityModuleId[] {
  const ids = new Set<CapabilityModuleId>()
  const primary = ROLE_TO_MODULE[specialistRole]
  if (primary) ids.add(primary)

  for (const sec of secondaryRoles ?? []) {
    const m = ROLE_TO_MODULE[sec.specialist_role]
    if (m) ids.add(m)
  }

  return [...ids]
}

/**
 * Build capability bundle for an agent run.
 * Always includes `shared`. Adds peer domain modules with equal standing.
 */
export function buildCapabilityBundle(ctx: CapabilityContext): CapabilityBundle {
  const domainIds = resolveDomainModuleIds(ctx.specialistRole, ctx.secondaryRoles)
  const moduleIds: CapabilityModuleId[] = ['shared', ...domainIds]

  const results = [runSharedCapability(ctx)]

  for (const id of domainIds) {
    switch (id) {
      case 'finance':
        results.push(runFinanceCapability(ctx))
        break
      case 'football_coaching':
        results.push(runFootballCapability(ctx))
        break
      case 'food_fb':
        results.push(runFoodFbCapability(ctx))
        break
      case 'research_methods':
        results.push(runResearchCapability(ctx))
        break
      case 'startup_saas':
        results.push(runStartupSaasCapability(ctx))
        break
      default:
        break
    }
  }

  const artifacts: Record<string, unknown> = {}
  for (const r of results) {
    if (r.artifacts) Object.assign(artifacts, r.artifacts)
  }

  const capabilitiesBlock = [
    'DOMAIN CAPABILITY GATES (code-backed — equal standing across domains; not optional flavor)',
    ...results.map((r) => r.promptBlock),
  ].join('\n\n')

  return { moduleIds, capabilitiesBlock, artifacts }
}

export function listPeerCapabilityModules(): CapabilityModuleId[] {
  return ['shared', 'finance', 'football_coaching', 'food_fb', 'research_methods', 'startup_saas']
}
