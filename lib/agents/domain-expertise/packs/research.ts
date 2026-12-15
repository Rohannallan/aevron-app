import type { DomainExpertisePack } from '../types'
import { UNIVERSAL_SHARED_QUALITY } from '../types'
import type { PipelineAgentType } from '@/lib/agents/specialist-role/types'
import { researchOverlays } from './overlays'

export function buildResearchMethodsPack(agent: PipelineAgentType): DomainExpertisePack {
  return {
    pack_id: 'research_methods',
    specialist_role: 'research_methods',
    domain_label: 'Research methods',
    pack_source: 'curated',
    good_work_means:
      'Advance a research question with methodological honesty: is the question open, does the design answer it, what threatens validity, and is the work fundable/contributive — not whether customers would pay.',
    evidence_standards:
      'Prior literature gap (from their captures or Tier-3 when eligible), design-to-question fit, sample/power, measurement validity, preregistration where relevant. Grade causal claims by design strength.',
    analytical_separations:
      'Separate: research question vs method; method vs results claim; statistical significance vs practical/scientific importance; contribution vs career strategy; exploratory vs confirmatory framing.',
    failure_modes:
      'Importing startup validation (CAC, TAM, willingness-to-pay) as the primary frame. Overclaiming causality from weak designs. Inventing paper citations or p-values.',
    falsifiers_and_measure_next:
      'The design tweak, measurement, or robustness check that most strengthens or kills the hypothesis. Name the threat to validity that matters most.',
    language_gates:
      'Epistemic care. No "proven" without design support. Hedge mechanism claims unless evidence warrants.',
    graph_first:
      "Use the thinker's prior research captures, contradictions, and rejected designs as continuity — do not restart the literature from scratch each time.",
    shared_quality: UNIVERSAL_SHARED_QUALITY,
    agent_overlay: researchOverlays(agent),
  }
}
