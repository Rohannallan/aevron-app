/**
 * Shared prep for every output agent:
 * specialist stance + domain expertise pack + peer capability modules.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import type { ThinkerProfileContext } from '@/lib/types/thinker-profile'
import type { GraphContext } from '@/lib/agents/graph-retrieval'
import {
  resolveSpecialistRole,
  isDomainExpertiseEnabled,
  type PipelineAgentType,
  type SpecialistStanceResolution,
} from '@/lib/agents/specialist-role'
import {
  resolveDomainExpertisePack,
  buildDomainExpertiseBlock,
  type DomainExpertisePack,
} from '@/lib/agents/domain-expertise'
import {
  buildCapabilityBundle,
  type CapabilityModuleId,
} from '@/lib/agents/capabilities'
import {
  detectFinanceMode,
  resolveFinanceLivePack,
  buildFinanceModeOutputShapeBlock,
  inferFinanceRiskBias,
  buildRiskPreferenceBlock,
  quoteSnapshotFromWebEvidence,
  formatQuoteSnapshotBlock,
  buildSharedFinanceHonestyBlocks,
  filterGraphContextForFinanceDecisionImpact,
  type FinanceLivePack,
  type FinanceMode,
} from '@/lib/agents/finance-domain'

export type PrepareAgentDomainContextInput = {
  supabase: SupabaseClient
  /** When null/empty, runs ephemeral resolve (no ideas.specialist_stance write). */
  ideaId: string | null
  captureContent: string
  pipelineAgent: PipelineAgentType
  thinkerProfile: ThinkerProfileContext
  graphContext?: GraphContext | null
  themes?: string[]
  forceRefreshStance?: boolean
  ephemeral?: boolean
  /** Tier-3 external text + checklist narrative for finance compute */
  supplementalContent?: string | null
  financeChecklist?: unknown
  /** Optional override; otherwise detected from capture */
  financeMode?: FinanceMode | null
  /** Session-cached pack (Explorer) */
  financeSessionPack?: FinanceLivePack | null
  /** Persist resolved pack to ideas.finance_live_pack */
  persistFinanceLivePack?: boolean
}

export type PreparedAgentDomainContext = {
  enabled: boolean
  stance: SpecialistStanceResolution | null
  pack: DomainExpertisePack | null
  capabilityModuleIds: CapabilityModuleId[]
  /**
   * Inject after agent system prompt:
   * domain expertise + capability gates (combined).
   */
  expertiseBlock: string | null
  /** Persist on idea_progressions.input_context */
  inputContextFields: Record<string, unknown>
  /** Shared finance live pack when finance stance */
  financeLivePack?: FinanceLivePack | null
}

function graphSnippet(
  graphContext: GraphContext | null | undefined,
  opts?: { finance?: boolean; message?: string; evidence?: string | null }
): string {
  if (!graphContext) return ''
  let ctx = graphContext
  if (opts?.finance && opts.message) {
    ctx = filterGraphContextForFinanceDecisionImpact(graphContext, {
      message: opts.message,
      evidenceSnippet: opts.evidence,
      maxIdeas: 2,
      maxEdges: 2,
    })
  }
  const bits: string[] = []
  for (const idea of ctx.relevant_ideas.slice(0, 4)) {
    bits.push(idea.raw_content.slice(0, 120))
  }
  for (const c of ctx.contradictions?.slice(0, 2) ?? []) {
    bits.push(`contradiction: ${c.contradiction_reason ?? c.edge_insight ?? ''}`)
  }
  return bits.join('\n')
}

export async function prepareAgentDomainContext(
  input: PrepareAgentDomainContextInput
): Promise<PreparedAgentDomainContext> {
  if (!isDomainExpertiseEnabled()) {
    return {
      enabled: false,
      stance: null,
      pack: null,
      capabilityModuleIds: [],
      expertiseBlock: null,
      financeLivePack: null,
      inputContextFields: { domain_expertise_enabled: false },
    }
  }

  try {
    const focal = input.graphContext?.focal_idea
    const ephemeral = Boolean(input.ephemeral || !input.ideaId)
    const ideaId = input.ideaId ?? '00000000-0000-0000-0000-000000000000'

    const stance = await resolveSpecialistRole(input.supabase, {
      ideaId,
      captureContent: input.captureContent,
      themes: input.themes ?? focal?.themes ?? [],
      ideaDomain: focal?.idea_domain ?? null,
      domainField: focal?.domain_field ?? null,
      domainFrame: input.thinkerProfile.domain_frame,
      primaryDomain: input.thinkerProfile.primary_domain,
      persona: input.thinkerProfile.persona,
      graphSnippet: graphSnippet(input.graphContext),
      agentType: input.pipelineAgent,
      forceRefresh: input.forceRefreshStance,
      ephemeral,
    })

    const pack = await resolveDomainExpertisePack(input.supabase, {
      pipelineAgent: input.pipelineAgent,
      specialistRole: stance.specialist_role,
      domainLabel: stance.domain_label,
      packSource: stance.pack_source,
      secondaryRoles: stance.secondary_roles,
      captureSnippet: input.captureContent.slice(0, 800),
    })

    const expertiseOnly = buildDomainExpertiseBlock(pack, stance)

    const financeMode =
      input.financeMode ??
      (stance.specialist_role === 'finance_investing' ||
      stance.specialist_role === 'corporate_strategy' ||
      stance.specialist_role === 'macro_economics' ||
      stance.specialist_role === 'fintech' ||
      stance.specialist_role === 'real_estate'
        ? detectFinanceMode(input.captureContent).mode
        : null)

    const capabilities = buildCapabilityBundle({
      pipelineAgent: input.pipelineAgent,
      specialistRole: stance.specialist_role,
      domainLabel: stance.domain_label,
      captureContent: input.captureContent,
      secondaryRoles: stance.secondary_roles,
      supplementalContent: input.supplementalContent,
      financeChecklist: input.financeChecklist,
      financeMode,
    })

    let financeLivePack: FinanceLivePack | null = null
    let financeExtra = ''
    const financeStance = capabilities.moduleIds.includes('finance')

    if (financeStance && financeMode) {
      const resolved = await resolveFinanceLivePack({
        supabase: input.supabase,
        ideaId: ephemeral ? null : input.ideaId,
        sessionPack: input.financeSessionPack,
        mode: financeMode,
        messageOrCapture: input.captureContent,
        freshEvidence: input.supplementalContent,
        graphPriorSnippet: graphSnippet(input.graphContext, {
          finance: true,
          message: input.captureContent,
          evidence: input.supplementalContent,
        }),
        persist: input.persistFinanceLivePack !== false && !ephemeral,
        financeChecklist: input.financeChecklist,
      })
      financeLivePack = resolved.pack
      const risk = inferFinanceRiskBias({
        persona: input.thinkerProfile.persona,
        domainFrame: input.thinkerProfile.domain_frame,
        captureSnippet: input.captureContent.slice(0, 400),
      })
      const quote =
        financeMode === 'technical' || financeMode === 'verdict'
          ? formatQuoteSnapshotBlock(
              quoteSnapshotFromWebEvidence(resolved.pack.raw_evidence, resolved.pack.entity)
            )
          : null
      financeExtra = [
        resolved.block,
        buildFinanceModeOutputShapeBlock(financeMode, {
          message: input.captureContent,
          pack: resolved.pack,
        }),
        buildSharedFinanceHonestyBlocks({
          message: input.captureContent,
          pack: resolved.pack,
          evidence: resolved.pack.raw_evidence,
        }),
        buildRiskPreferenceBlock(risk),
        quote,
      ]
        .filter(Boolean)
        .join('\n\n')
    }

    const expertiseBlock = financeExtra
      ? `${expertiseOnly}\n\n${capabilities.capabilitiesBlock}\n\n${financeExtra}`
      : `${expertiseOnly}\n\n${capabilities.capabilitiesBlock}`

    return {
      enabled: true,
      stance,
      pack,
      capabilityModuleIds: capabilities.moduleIds,
      expertiseBlock,
      financeLivePack,
      inputContextFields: {
        domain_expertise_enabled: true,
        specialist_role: stance.specialist_role,
        domain_label: stance.domain_label,
        secondary_roles: stance.secondary_roles,
        pack_source: stance.pack_source,
        pack_id: pack.pack_id,
        taxonomy_action: stance.taxonomy_action,
        stance_confidence: stance.confidence,
        stance_override: stance.override,
        stance_rationale: stance.rationale,
        capability_modules_applied: capabilities.moduleIds,
        capability_artifacts: capabilities.artifacts,
        finance_mode: financeMode,
        finance_live_pack: financeLivePack,
      },
    }
  } catch (err) {
    // Soft-fail: never take down Analyst/Explorer/Synthesiser because stance/pack failed.
    const message = err instanceof Error ? err.message : String(err)
    console.error(
      '[prepareAgentDomainContext] soft-fail agent=%s idea=%s: %s',
      input.pipelineAgent,
      input.ideaId ?? 'none',
      message
    )
    return {
      enabled: false,
      stance: null,
      pack: null,
      capabilityModuleIds: [],
      expertiseBlock: null,
      financeLivePack: null,
      inputContextFields: {
        domain_expertise_enabled: false,
        domain_expertise_soft_fail: true,
        domain_expertise_error: message.slice(0, 240),
      },
    }
  }
}
