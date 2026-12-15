import type { PipelineAgentType } from '@/lib/agents/specialist-role/types'

export type CapabilityModuleId =
  | 'shared'
  | 'finance'
  | 'football_coaching'
  | 'food_fb'
  | 'research_methods'
  | 'startup_saas'

export type CapabilityContext = {
  pipelineAgent: PipelineAgentType
  specialistRole: string
  domainLabel: string
  captureContent: string
  secondaryRoles?: Array<{ specialist_role: string; domain_label: string }>
  /** Tier-3 external refs / checklist narrative merged into finance compute extraction */
  supplementalContent?: string | null
  /** Structured finance checklist (serialized into supplemental when present) */
  financeChecklist?: unknown
  /** Detected finance analysis mode */
  financeMode?: import('@/lib/agents/finance-domain').FinanceMode | null
}

export type CapabilityModuleResult = {
  moduleId: CapabilityModuleId
  /** System-prompt gates and checklists */
  promptBlock: string
  /** Structured artifacts for persistence / downstream use */
  artifacts?: Record<string, unknown>
}

export type CapabilityBundle = {
  moduleIds: CapabilityModuleId[]
  /** Combined injection after domain expertise */
  capabilitiesBlock: string
  artifacts: Record<string, unknown>
}
