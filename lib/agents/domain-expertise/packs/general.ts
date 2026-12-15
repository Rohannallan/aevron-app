import type { DomainExpertisePack } from '../types'
import { UNIVERSAL_SHARED_QUALITY } from '../types'
import type { PipelineAgentType } from '@/lib/agents/specialist-role/types'
import { generalOverlays } from './overlays'

export function buildGeneralPack(
  agent: PipelineAgentType,
  roleKey: string,
  label: string
): DomainExpertisePack {
  return {
    pack_id: roleKey === 'general' ? 'general' : `general:${roleKey}`,
    specialist_role: roleKey,
    domain_label: label,
    pack_source: 'curated',
    good_work_means:
      'Clarify the object under judgment (decision, metric, claim, plan). Choose the method that fits THAT object. Stay honest about uncertainty and missing data.',
    evidence_standards:
      "Prefer the thinker's own captures and disclosed figures. Mark inference vs observation. Do not invent external norms, studies, or precise benchmarks from memory.",
    analytical_separations:
      'Separate description from interpretation; present performance from future narrative; preference from evidence; one-off events from recurring patterns.',
    failure_modes:
      'Do not force SaaS, clinical, sports, or investing frameworks onto unrelated captures. Sounding expert with the wrong method is a failure.',
    falsifiers_and_measure_next:
      'Propose the single measurement or observation that would most change the current read — dual-track if both present object and future narrative matter.',
    language_gates:
      'No false precision. No "proven"/"impossible" without a defined standard. Confidence must cite basis.',
    graph_first:
      "Anchor on this thinker's graph history for the same thread before external benchmarks.",
    shared_quality: UNIVERSAL_SHARED_QUALITY,
    agent_overlay: generalOverlays(agent, label),
  }
}
