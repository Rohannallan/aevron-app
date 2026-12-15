import type { DomainExpertisePack } from './types'
import type { SpecialistStanceResolution } from '@/lib/agents/specialist-role/types'

/**
 * System-prompt block: domain expertise (methods). Mandatory when domain expertise is on.
 */
export function buildDomainExpertiseBlock(
  pack: DomainExpertisePack,
  stance: SpecialistStanceResolution
): string {
  const secondary =
    stance.secondary_roles.length > 0
      ? `\nSecondary domains (do not dilute primary method): ${stance.secondary_roles
          .map((s) => `${s.domain_label} (${s.specialist_role})`)
          .join('; ')}`
      : ''

  return [
    'DOMAIN EXPERTISE (mandatory methods — not optional flavor)',
    `Specialist role: ${stance.specialist_role} — ${stance.domain_label}`,
    `Pack: ${pack.pack_id} (${pack.pack_source})`,
    `Taxonomy: ${stance.taxonomy_action} | confidence=${stance.confidence.toFixed(2)} | override_profile=${stance.override}`,
    stance.rationale ? `Stance rationale: ${stance.rationale}` : null,
    secondary || null,
    '',
    `Good work means: ${pack.good_work_means}`,
    `Evidence standards: ${pack.evidence_standards}`,
    `Analytical separations: ${pack.analytical_separations}`,
    `Failure modes to avoid: ${pack.failure_modes}`,
    `Falsifiers / measure next: ${pack.falsifiers_and_measure_next}`,
    `Language gates: ${pack.language_gates}`,
    `Graph-first: ${pack.graph_first}`,
    '',
    pack.shared_quality,
    pack.agent_overlay ? `\n${pack.agent_overlay}` : null,
    '',
    'Composition lens (injected separately) controls voice/register only. Do not treat vocabulary adaptation as a substitute for this expertise.',
  ]
    .filter((line): line is string => line != null)
    .join('\n')
}
