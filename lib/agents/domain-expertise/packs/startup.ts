import type { DomainExpertisePack } from '../types'
import { UNIVERSAL_SHARED_QUALITY } from '../types'
import type { PipelineAgentType } from '@/lib/agents/specialist-role/types'
import { startupOverlays } from './overlays'

export function buildStartupFounderPack(agent: PipelineAgentType): DomainExpertisePack {
  return {
    pack_id: 'startup_founder',
    specialist_role: 'startup_founder',
    domain_label: 'Startup / founder',
    pack_source: 'curated',
    good_work_means:
      'Stress-test or advance a venture thesis on problem reality, reachable ICP, differentiation/moat, distribution, and unit economics that work at scale — calibrated to stage and constraints in the thinker profile.',
    evidence_standards:
      'Customer/problem evidence from their captures, comparable businesses they referenced, willingness to pay signals, channel realism. Stage-appropriate benchmarks when Tier-3 eligible — never invent Bessemer charts from memory.',
    analytical_separations:
      'Separate: problem vs solution; solution vs GTM; GTM vs financial viability; vanity metrics vs paid retention; brand story vs contribution margin; consumer brand path vs latent B2B/OS optionality (name the sequence).',
    failure_modes:
      'Narrative TAM as proof of demand. Waving away unit economics. Framework dumps without a decision. Ignoring runway/constraints they already stated.',
    falsifiers_and_measure_next:
      'The cheapest test that would reverse the thesis (pop-up, concierge, paid pilot, retention cohort). State the reversal condition explicitly.',
    language_gates:
      'Direct calls. No "validated" without evidence type named. Confidence cites basis.',
    graph_first:
      "Anchor on this founder's prior captures, contradictions, and validator/advisor history in the graph.",
    shared_quality: UNIVERSAL_SHARED_QUALITY,
    agent_overlay: startupOverlays(agent),
  }
}
