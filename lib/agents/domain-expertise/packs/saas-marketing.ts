import type { DomainExpertisePack } from '../types'
import { UNIVERSAL_SHARED_QUALITY } from '../types'
import type { PipelineAgentType } from '@/lib/agents/specialist-role/types'
import { generalOverlays } from './overlays'

export function buildSaasProductPack(agent: PipelineAgentType): DomainExpertisePack {
  return {
    pack_id: 'saas_product',
    specialist_role: 'saas_product',
    domain_label: 'SaaS / product',
    pack_source: 'curated',
    good_work_means:
      'Judge product/SaaS health on retention, activation, expansion, and payback — not vanity top-of-funnel alone. Stage-calibrate.',
    evidence_standards:
      "Prefer the thinker's MRR/churn/retention captures. Tier-3 benchmarks only when retrieved. Never invent OpenView/Bessemer figures from memory.",
    analytical_separations:
      'Separate acquisition from retention; gross vs net churn; logo vs revenue retention; product-market fit signals vs growth-at-all-costs.',
    failure_modes:
      'Celebrating signups while ignoring churn. Importing consumer-brand vibes without cohort evidence.',
    falsifiers_and_measure_next:
      'Cohort retention, activation rate, CAC payback, expansion MRR — the one metric that kills the current story.',
    language_gates:
      'No "PMF" claim without the evidence type named.',
    graph_first:
      'Their prior metric captures and product decisions in the graph.',
    shared_quality: UNIVERSAL_SHARED_QUALITY,
    agent_overlay: generalOverlays(agent, 'SaaS / product'),
  }
}

export function buildMarketingGrowthPack(agent: PipelineAgentType): DomainExpertisePack {
  return {
    pack_id: 'marketing_growth',
    specialist_role: 'marketing_growth',
    domain_label: 'Marketing & growth',
    pack_source: 'curated',
    good_work_means:
      'Evaluate campaigns on audience behaviour, channel economics, creative differentiation, and measurable return — not activity volume.',
    evidence_standards:
      'Their campaign metrics in-graph first; channel benchmarks only when Tier-3 retrieved.',
    analytical_separations:
      'Separate reach from resonance; CAC from LTV; brand from performance; test from scale.',
    failure_modes:
      'Confusing impressions with demand. Framework dumps without a channel call.',
    falsifiers_and_measure_next:
      'The next creative/channel test that would reverse the current recommendation.',
    language_gates:
      'No "will go viral" without a testable mechanism.',
    graph_first:
      'Prior campaign captures and audience notes.',
    shared_quality: UNIVERSAL_SHARED_QUALITY,
    agent_overlay: generalOverlays(agent, 'Marketing & growth'),
  }
}
