import { getAnthropic } from '@/lib/anthropic/client'
import { cleanModelJsonText, extractModelText } from '@/lib/agents/model-json'
import type { DomainExpertisePack } from './types'
import { UNIVERSAL_SHARED_QUALITY } from './types'
import type { PipelineAgentType } from '@/lib/agents/specialist-role/types'
import { CONSTRUCTED_PACK_VERSION } from '@/lib/agents/specialist-role/types'
import { buildGeneralPack } from './packs'

const CONSTRUCTOR_MODEL = 'claude-sonnet-4-6'

/**
 * Build a full-strength expertise pack for any domain (quality parity with curated).
 * Prefer parsing structured JSON; fall back to a templated general pack with domain label.
 */
export async function constructDomainExpertisePack(params: {
  pipelineAgent: PipelineAgentType
  specialistRole: string
  domainLabel: string
  captureSnippet?: string
}): Promise<DomainExpertisePack> {
  const { pipelineAgent, specialistRole, domainLabel, captureSnippet } = params

  try {
    const msg = await getAnthropic().messages.create({
      model: CONSTRUCTOR_MODEL,
      max_tokens: 1400,
      messages: [
        {
          role: 'user',
          content: `Build a DOMAIN EXPERTISE pack for an Aevron ${pipelineAgent} agent.

Domain key: ${specialistRole}
Domain label: ${domainLabel}
Capture context (optional): ${(captureSnippet ?? '').slice(0, 600) || 'none'}

Return JSON only with these string fields (each 1–4 sentences, concrete, field-native — NOT startup CAC unless this is actually a startup domain):
{
  "good_work_means": "",
  "evidence_standards": "",
  "analytical_separations": "",
  "failure_modes": "",
  "falsifiers_and_measure_next": "",
  "language_gates": "",
  "graph_first": "",
  "agent_overlay": ""
}

Requirements:
- Methods must match THIS domain's real standards.
- Forbid inventing citations/numbers.
- Graph-first: apply methods to the thinker's own captures.`,
        },
      ],
    })

    const { text } = extractModelText(msg)
    const parsed = JSON.parse(cleanModelJsonText(text)) as Record<string, unknown>

    return {
      pack_id: `constructed:${specialistRole}:v${CONSTRUCTED_PACK_VERSION}`,
      specialist_role: specialistRole,
      domain_label: domainLabel,
      pack_source: 'constructed',
      good_work_means: String(parsed.good_work_means ?? '').trim() || `Do excellent ${domainLabel} work for a ${pipelineAgent}.`,
      evidence_standards:
        String(parsed.evidence_standards ?? '').trim() ||
        `Use ${domainLabel}-native evidence; mark inference clearly.`,
      analytical_separations:
        String(parsed.analytical_separations ?? '').trim() ||
        `Separate description from interpretation in ${domainLabel}.`,
      failure_modes:
        String(parsed.failure_modes ?? '').trim() ||
        `Do not import wrong-field frameworks into ${domainLabel}.`,
      falsifiers_and_measure_next:
        String(parsed.falsifiers_and_measure_next ?? '').trim() ||
        `Propose the measurement that would most change the ${domainLabel} read.`,
      language_gates:
        String(parsed.language_gates ?? '').trim() ||
        'No false precision; no unearned certainty.',
      graph_first:
        String(parsed.graph_first ?? '').trim() ||
        `Apply ${domainLabel} methods to this thinker's graph first.`,
      shared_quality: UNIVERSAL_SHARED_QUALITY,
      agent_overlay:
        String(parsed.agent_overlay ?? '').trim() ||
        `${pipelineAgent} must reason with ${domainLabel} expertise.`,
    }
  } catch (err) {
    console.error('[domain-expertise] constructDomainExpertisePack failed:', err)
    const fallback = buildGeneralPack(pipelineAgent, specialistRole, domainLabel)
    return {
      ...fallback,
      pack_id: `constructed:${specialistRole}:fallback`,
      pack_source: 'constructed',
      domain_label: domainLabel,
      specialist_role: specialistRole,
    }
  }
}

/** Parse a previously cached constructed pack text blob back into a pack object. */
export function parseCachedConstructedPack(
  text: string,
  specialistRole: string,
  domainLabel: string,
  pipelineAgent: PipelineAgentType
): DomainExpertisePack | null {
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>
    if (!parsed.good_work_means) return null
    return {
      pack_id: String(parsed.pack_id ?? `constructed:${specialistRole}`),
      specialist_role: specialistRole,
      domain_label: domainLabel,
      pack_source: 'constructed',
      good_work_means: String(parsed.good_work_means),
      evidence_standards: String(parsed.evidence_standards ?? ''),
      analytical_separations: String(parsed.analytical_separations ?? ''),
      failure_modes: String(parsed.failure_modes ?? ''),
      falsifiers_and_measure_next: String(parsed.falsifiers_and_measure_next ?? ''),
      language_gates: String(parsed.language_gates ?? ''),
      graph_first: String(parsed.graph_first ?? ''),
      shared_quality: UNIVERSAL_SHARED_QUALITY,
      agent_overlay:
        String(parsed.agent_overlay ?? '') ||
        `${pipelineAgent} must reason with ${domainLabel} expertise.`,
    }
  } catch {
    // Plain-text cached block — wrap as single good_work_means
    if (text.trim().length > 40) {
      const base = buildGeneralPack(pipelineAgent, specialistRole, domainLabel)
      return {
        ...base,
        pack_id: `constructed:${specialistRole}:text`,
        pack_source: 'constructed',
        good_work_means: text.trim().slice(0, 4000),
      }
    }
    return null
  }
}

export function serializeConstructedPack(pack: DomainExpertisePack): string {
  return JSON.stringify({
    pack_id: pack.pack_id,
    good_work_means: pack.good_work_means,
    evidence_standards: pack.evidence_standards,
    analytical_separations: pack.analytical_separations,
    failure_modes: pack.failure_modes,
    falsifiers_and_measure_next: pack.falsifiers_and_measure_next,
    language_gates: pack.language_gates,
    graph_first: pack.graph_first,
    agent_overlay: pack.agent_overlay ?? '',
  })
}
