import type { DomainExpertisePack } from '../types'
import { UNIVERSAL_SHARED_QUALITY } from '../types'
import type { PipelineAgentType } from '@/lib/agents/specialist-role/types'
import { footballOverlays } from './overlays'

export function buildFootballCoachingPack(agent: PipelineAgentType): DomainExpertisePack {
  return {
    pack_id: 'football_coaching',
    specialist_role: 'football_coaching',
    domain_label: 'Football coaching',
    pack_source: 'curated',
    good_work_means:
      "Advance THIS team's competitive problem: selection, load management, tactical structure, session design, and player development constraints already present in the thinker's captures. Success = a sharper read or next-session action on THEIR side — not a masterclass about elite clubs they do not coach.",
    evidence_standards:
      'Primary: match debriefs, session notes, selection notes, and contradictions in their graph. Secondary: optional analogy to other teams, clearly labeled as analogy. Never invent GPS thresholds, sports-science inventories, or study citations.',
    analytical_separations:
      'Separate: one-match noise vs multi-match pattern; fitness/load vs tactical intention; individual form vs collective structure; training-ground available XI vs ideal XI; acute result vs process markers they already track.',
    failure_modes:
      'Otherworldly team case studies as the main object. Generic periodization sermons. Fake sports-science authority. Ignoring named players/units already in the graph. Importing founder/SaaS validation language into coaching problems.',
    falsifiers_and_measure_next:
      'Name the next session observation, opposing-shape clip, or selection constraint that would confirm or kill the current read. Prefer measurable process markers they can see in 7 days over vague "improve pressing" goals.',
    language_gates:
      'Peer coach register via composition lens. Methods stay rigorous without clinical report scaffolding ("Hypothesis:", inventory labels). No invented norms.',
    graph_first:
      'Their prior match/session/selection captures are the evidence base. Compare above/below their own priors before any external benchmark.',
    shared_quality: UNIVERSAL_SHARED_QUALITY,
    agent_overlay: footballOverlays(agent),
  }
}
