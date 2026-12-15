import type { PipelineAgentType } from '@/lib/agents/specialist-role/types'
import type { DomainExpertisePack } from '../types'
import { buildGeneralPack } from './general'
import { buildFinanceInvestingPack } from './finance'
import { buildFootballCoachingPack } from './football'
import { buildFoodFbPack } from './food'
import { buildResearchMethodsPack } from './research'
import { buildStartupFounderPack } from './startup'
import { buildSaasProductPack, buildMarketingGrowthPack } from './saas-marketing'

const CURATED_BUILDERS: Record<string, (agent: PipelineAgentType) => DomainExpertisePack> = {
  general: (agent) => buildGeneralPack(agent, 'general', 'General'),
  finance_investing: buildFinanceInvestingPack,
  football_coaching: buildFootballCoachingPack,
  food_fb: buildFoodFbPack,
  research_methods: buildResearchMethodsPack,
  startup_founder: buildStartupFounderPack,
  saas_product: buildSaasProductPack,
  marketing_growth: buildMarketingGrowthPack,
}

export function getCuratedPack(
  specialistRole: string,
  agent: PipelineAgentType
): DomainExpertisePack | null {
  const builder = CURATED_BUILDERS[specialistRole]
  if (!builder) return null
  return builder(agent)
}

export function listCuratedPackIds(): string[] {
  return Object.keys(CURATED_BUILDERS)
}

export {
  buildGeneralPack,
  buildFinanceInvestingPack,
  buildFootballCoachingPack,
  buildFoodFbPack,
  buildResearchMethodsPack,
  buildStartupFounderPack,
  buildSaasProductPack,
  buildMarketingGrowthPack,
}
