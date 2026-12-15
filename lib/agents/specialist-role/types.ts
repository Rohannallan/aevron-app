// Specialist-role types — capture-conditioned stance under a fixed pipeline agent.

export type PipelineAgentType =
  | 'analyst'
  | 'advisor'
  | 'validator'
  | 'executor'
  | 'explainer'
  | 'developer'
  | 'signal'
  | 'explorer'
  | 'synthesiser'

export type PackSource = 'curated' | 'constructed'

export type TaxonomyAction = 'matched' | 'merged' | 'registered_new'

export type SpecialistRoleStatus = 'active' | 'merged' | 'deprecated'

export type SecondarySpecialistRole = {
  specialist_role: string
  domain_label: string
}

/** Resolved stance returned by the resolver and cached on ideas.specialist_stance */
export type SpecialistStanceResolution = {
  specialist_role: string
  domain_label: string
  secondary_roles: SecondarySpecialistRole[]
  confidence: number
  rationale: string
  profile_prior: string | null
  override: boolean
  pack_source: PackSource
  taxonomy_action: TaxonomyAction
  /** ISO timestamp when this resolution was produced */
  resolved_at: string
}

export type SpecialistRoleRow = {
  id: string
  key: string
  label: string
  aliases: string[]
  parent_category: string | null
  pack_source_default: PackSource
  constructed_pack_text: string | null
  constructed_pack_version: number
  curated_pack_id: string | null
  sighting_count: number
  status: SpecialistRoleStatus
  merged_into_key: string | null
  registration_confidence: number | null
  first_seen_at: string
  last_seen_at: string
}

export type ResolveSpecialistRoleInput = {
  ideaId: string
  captureContent: string
  themes?: string[]
  ideaDomain?: string | null
  domainField?: string | null
  domainFrame?: string | null
  primaryDomain?: string | null
  persona?: string[] | null
  graphSnippet?: string | null
  agentType: PipelineAgentType
  /** Force re-resolve even if idea already has cached stance */
  forceRefresh?: boolean
  /**
   * Skip ideas.specialist_stance cache read/write (Explorer free sessions, dry runs).
   * Taxonomy register/merge still runs so the live catalog can grow.
   */
  ephemeral?: boolean
}

export const CONSTRUCTED_PACK_VERSION = 1

export const GENERAL_ROLE_KEY = 'general'

/** Env gate — default ON; set DOMAIN_EXPERTISE_V1=0|false to disable. */
export function isDomainExpertiseEnabled(): boolean {
  const raw = process.env.DOMAIN_EXPERTISE_V1
  if (raw == null || raw.trim() === '') return true
  const v = raw.trim().toLowerCase()
  return v !== '0' && v !== 'false' && v !== 'off'
}
