import type { SupabaseClient } from '@supabase/supabase-js'
import {
  normalizePreferredLanguage,
  type PreferredLanguage,
} from '@/lib/language/reply-language'

export type SettingsPageFormData = {
  displayName: string
  writingSamples: string
  persona: string[]
  primaryDomain: string | null
  outputType: string[]
  thinkingPhase: string[]
  depthPreference: string[]
  evidencePreference: string[]
  preferredLanguage: PreferredLanguage
}

export type SettingsPageSnapshot = {
  form: SettingsPageFormData
}

function asStringArray(val: unknown): string[] {
  if (Array.isArray(val)) return val.filter((v): v is string => typeof v === 'string')
  if (typeof val === 'string' && val) return [val]
  return []
}

export async function bootstrapSettingsPageData(
  supabase: SupabaseClient,
  userId: string
): Promise<SettingsPageSnapshot> {
  const { data: userProfile } = await supabase
    .from('user_profiles')
    .select(`
        display_name,
        expression_samples,
        persona, primary_domain, output_type, thinking_phase,
        depth_preference, evidence_preference,
        founder_stage, founder_primary_goal, founder_constraint,
        preferred_language
      `)
    .eq('user_id', userId)
    .maybeSingle()

  const writingSamplesArray = Array.isArray(userProfile?.expression_samples)
    ? (userProfile.expression_samples as string[])
    : []

  return {
    form: {
      displayName: userProfile?.display_name?.trim() ?? '',
      writingSamples: writingSamplesArray.join('\n\n---\n\n'),
      persona: asStringArray(userProfile?.persona),
      primaryDomain: userProfile?.primary_domain ?? null,
      outputType: asStringArray(userProfile?.output_type),
      thinkingPhase: asStringArray(userProfile?.thinking_phase),
      depthPreference: asStringArray(userProfile?.depth_preference),
      evidencePreference: asStringArray(userProfile?.evidence_preference),
      preferredLanguage: normalizePreferredLanguage(userProfile?.preferred_language),
    },
  }
}
