import type { SupabaseClient } from '@supabase/supabase-js'
import type { DomainExpertisePack, BuildExpertiseInput } from './types'
import { getCuratedPack } from './packs'
import {
  constructDomainExpertisePack,
  parseCachedConstructedPack,
  serializeConstructedPack,
} from './universal-constructor'
import {
  getSpecialistRoleByKey,
  saveConstructedPack,
  CONSTRUCTED_PACK_VERSION,
} from '@/lib/agents/specialist-role'

/**
 * Resolve expertise pack: curated → cached constructed → construct+save.
 */
export async function resolveDomainExpertisePack(
  supabase: SupabaseClient,
  input: BuildExpertiseInput
): Promise<DomainExpertisePack> {
  const curated = getCuratedPack(input.specialistRole, input.pipelineAgent)
  if (curated) return curated

  // Prefer DB-cached constructed pack on the role row
  const roleRow = await getSpecialistRoleByKey(supabase, input.specialistRole)
  const cachedText = input.cachedConstructedText ?? roleRow?.constructed_pack_text ?? null
  const cachedVersion = input.cachedConstructedVersion ?? roleRow?.constructed_pack_version ?? 0

  if (cachedText && cachedVersion >= CONSTRUCTED_PACK_VERSION) {
    const parsed = parseCachedConstructedPack(
      cachedText,
      input.specialistRole,
      input.domainLabel,
      input.pipelineAgent
    )
    if (parsed) {
      // Refresh agent overlay for this pipeline agent
      return {
        ...parsed,
        agent_overlay:
          parsed.agent_overlay ??
          `${input.pipelineAgent} must reason with ${input.domainLabel} expertise.`,
      }
    }
  }

  const constructed = await constructDomainExpertisePack({
    pipelineAgent: input.pipelineAgent,
    specialistRole: input.specialistRole,
    domainLabel: input.domainLabel,
    captureSnippet: input.captureSnippet,
  })

  await saveConstructedPack(
    supabase,
    input.specialistRole,
    serializeConstructedPack(constructed),
    CONSTRUCTED_PACK_VERSION
  )

  return constructed
}
