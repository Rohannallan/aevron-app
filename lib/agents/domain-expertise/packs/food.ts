import type { DomainExpertisePack } from '../types'
import { UNIVERSAL_SHARED_QUALITY } from '../types'
import type { PipelineAgentType } from '@/lib/agents/specialist-role/types'
import { foodFbOverlays } from './overlays'

export function buildFoodFbPack(agent: PipelineAgentType): DomainExpertisePack {
  return {
    pack_id: 'food_fb',
    specialist_role: 'food_fb',
    domain_label: 'Food & beverage',
    pack_source: 'curated',
    good_work_means:
      'Judge F&B / grab-and-go / cafe network ideas on outlet-level unit economics that can close in real high-footfall locations: throughput, ticket, COGS, labor, rent, payback — with the OS/brand story as secondary. Narrative category size is not proof.',
    evidence_standards:
      "Prefer the thinker's projected or observed store P&L, pop-up results, and comparable outlets in the graph (e.g. Chaayos/Chai Point style comps when they captured them). Label projections vs observed. Tier-3 market size figures are context, not unit-econ proof.",
    analytical_separations:
      'Separate: brand/category narrative vs outlet P&L; contribution margin vs corporate overhead; store count / city count vs density and utilization; OS-as-moat vs OS-as-unproven software story; consumer brand path vs B2B infrastructure optionality (sequence, do not conflate).',
    failure_modes:
      'TAM / "80M consumers" as substitute for outlet economics. Treating location announcements as density. Ignoring the reversal condition: unit economics that do not close at achievable daily transactions. Forcing pure SaaS metrics onto a store network without mapping to outlet reality.',
    falsifiers_and_measure_next:
      'Daily transactions, average ticket, COGS%, labor%, rent as % of sales, payback months, repeat-user rate, and time-to-solo-operator. Pop-up threshold tests beat slideware.',
    language_gates:
      'No "validated market" or "category is huge" as a pursue verdict without outlet-level evidence. State the reversal condition explicitly.',
    graph_first:
      "Ground in the thinker's own outlet/brand/OS captures and prior validator notes in the graph.",
    shared_quality: UNIVERSAL_SHARED_QUALITY,
    agent_overlay: foodFbOverlays(agent),
  }
}
