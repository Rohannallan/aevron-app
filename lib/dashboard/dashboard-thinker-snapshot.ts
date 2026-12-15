import type {
  CognitiveMap,
  LinguisticProfile,
  ThoughtEvolution,
} from '@/lib/agents/cognitive-map-context'
import { sanitizeClaimInsight } from '@/lib/claims'
import { implicationSurvivesPriors } from '@/lib/claims/apply-verdict'
import { parseConnectionPriors } from '@/lib/connections/agency'

export type DashboardImplication = {
  implication: string
  confidence: number
  premiseA: string
  premiseB: string
  premiseAId: string
  premiseBId: string
  wrongIf: string | null
}

export type DashboardThinkerSnapshot = {
  cognitiveMap: CognitiveMap | null
  linguisticProfile: LinguisticProfile | null
  thoughtEvolution: ThoughtEvolution | null
  implications: DashboardImplication[]
}

export async function fetchDashboardThinkerSnapshot(
  supabase: import('@supabase/supabase-js').SupabaseClient,
  userId: string
): Promise<DashboardThinkerSnapshot> {
  const { data: profile } = await supabase
    .from('user_profiles')
    .select('cognitive_map, linguistic_profile, thought_evolution, connection_priors')
    .eq('user_id', userId)
    .maybeSingle()

  const priors = parseConnectionPriors(profile?.connection_priors)

  const { data: implicationRows } = await supabase
    .from('idea_progressions')
    .select('derived_implications, created_at')
    .eq('user_id', userId)
    .eq('agent_type', 'implication')
    .order('created_at', { ascending: false })
    .limit(8)

  const implications: DashboardImplication[] = []
  for (const row of implicationRows ?? []) {
    const raw = row.derived_implications as {
      implications?: Array<{
        implication: string
        confidence: number
        premise_a: string
        premise_b: string
        premise_a_id: string
        premise_b_id: string
        wrong_if?: string | null
        verdict?: string | null
      }>
    } | null
    for (const item of raw?.implications ?? []) {
      if (item.confidence < 0.55) continue
      if (
        !implicationSurvivesPriors(
          priors,
          item.premise_a_id,
          item.premise_b_id,
          item.verdict
        )
      ) {
        continue
      }
      const implication = sanitizeClaimInsight(
        item.implication,
        item.premise_a ?? '',
        item.premise_b ?? ''
      )
      if (!implication) continue
      implications.push({
        implication,
        confidence: item.confidence,
        premiseA: item.premise_a,
        premiseB: item.premise_b,
        premiseAId: item.premise_a_id,
        premiseBId: item.premise_b_id,
        wrongIf: sanitizeClaimInsight(
          item.wrong_if,
          item.premise_a ?? '',
          item.premise_b ?? ''
        ),
      })
    }
  }

  return {
    cognitiveMap:
      profile?.cognitive_map != null && typeof profile.cognitive_map === 'object'
        ? (profile.cognitive_map as CognitiveMap)
        : null,
    linguisticProfile:
      profile?.linguistic_profile != null && typeof profile.linguistic_profile === 'object'
        ? (profile.linguistic_profile as LinguisticProfile)
        : null,
    thoughtEvolution:
      profile?.thought_evolution != null && typeof profile.thought_evolution === 'object'
        ? (profile.thought_evolution as ThoughtEvolution)
        : null,
    implications: implications.slice(0, 12),
  }
}
