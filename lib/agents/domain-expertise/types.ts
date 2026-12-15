import type { PipelineAgentType, PackSource } from '@/lib/agents/specialist-role/types'

/** Universal quality contract — curated and constructed packs must satisfy this. */
export type DomainExpertisePack = {
  pack_id: string
  specialist_role: string
  domain_label: string
  pack_source: PackSource
  /** What good work means for this pipeline agent in this domain */
  good_work_means: string
  /** What counts as proof / evidence standards */
  evidence_standards: string
  /** Required analytical separations for the field */
  analytical_separations: string
  /** Overclaims / failure modes to forbid */
  failure_modes: string
  /** Domain-appropriate falsifiers and measure-next */
  falsifiers_and_measure_next: string
  /** Hard language gates */
  language_gates: string
  /** Graph-first instruction */
  graph_first: string
  /** Shared extras from Tesla-class bar */
  shared_quality: string
  /** Optional agent-specific overlay text */
  agent_overlay?: string
}

export type BuildExpertiseInput = {
  pipelineAgent: PipelineAgentType
  specialistRole: string
  domainLabel: string
  packSource: PackSource
  secondaryRoles?: Array<{ specialist_role: string; domain_label: string }>
  captureSnippet?: string
  cachedConstructedText?: string | null
  cachedConstructedVersion?: number
}

export const UNIVERSAL_SHARED_QUALITY = `SHARED QUALITY (non-negotiable):
- Steelman the strongest opposing case before high-confidence claims.
- When making empirical assertions, distinguish: company/user disclosure, management claim, third-party reporting, estimate, Aevron inference, speculative scenario.
- Confidence must cite basis (source quality, tiers, assumptions) — not vibes.
- Dual-track Measure-next when relevant: (1) present-tense object metrics, (2) future/narrative bets if the thesis depends on them.
- Never invent precise numbers, studies, or citations from memory.
- Apply methods to THIS thinker's graph captures first — not generic world lectures.`
