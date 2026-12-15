import type { SupabaseClient } from '@supabase/supabase-js'
import type { ImplicationEngineOutput } from '@/app/agents/implication-engine'
import { sanitizeClaimInsight } from '@/lib/claims'
import { implicationSurvivesPriors } from '@/lib/claims/apply-verdict'
import { parseConnectionPriors } from '@/lib/connections/agency'

type ImplicationConsumerAgent = 'signal' | 'validator' | 'advisor' | 'explorer'

const AGENT_INSTRUCTIONS: Record<ImplicationConsumerAgent, string> = {
  signal:
    'If derived_implications exists, consider whether any implication should be surfaced as a reframe — specifically if it reveals something the thinker has not stated about their own position.',
  validator:
    'If derived_implications exists, check whether any implication creates a tension with the business idea being validated. Surface it as a risk in your verdict reasoning if so.',
  advisor:
    'If derived_implications exists, check whether any implication contradicts or complicates the decision being considered. If so, factor it into your recommendation.',
  explorer:
    'If derived_implications exists, this is something you already see and the thinker may not have said out loud yet. Name it directly in conversation when it is relevant to the current turn — as a thinking partner surfacing a connection, not as a verdict or recommendation. Do not withhold it waiting for the thinker to arrive at it themselves.',
}

export async function fetchDerivedImplications(
  supabase: SupabaseClient,
  ideaId: string
): Promise<ImplicationEngineOutput | null> {
  const { data: implicationRow } = await supabase
    .from('idea_progressions')
    .select('derived_implications, user_id')
    .eq('idea_id', ideaId)
    .eq('agent_type', 'implication')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  const derived = implicationRow?.derived_implications
  if (!derived || typeof derived !== 'object') return null
  const output = derived as ImplicationEngineOutput
  if (!Array.isArray(output.implications)) return output

  const { data: profile } = implicationRow.user_id
    ? await supabase
        .from('user_profiles')
        .select('connection_priors')
        .eq('user_id', implicationRow.user_id)
        .maybeSingle()
    : { data: null }
  const priors = parseConnectionPriors(profile?.connection_priors)
  return {
    ...output,
    implications: output.implications.filter((item) =>
      implicationSurvivesPriors(
        priors,
        item.premise_a_id,
        item.premise_b_id,
        item.verdict
      )
    ),
  }
}

export function formatDerivedImplicationsForAgent(
  agent: ImplicationConsumerAgent,
  derivedImplications: ImplicationEngineOutput | null
): string | null {
  if (!derivedImplications?.implications.length) return null

  const lines = derivedImplications.implications
    .map((item) => {
      if (item.verdict === 'kill' || item.verdict === 'keep') return null
      const implication = sanitizeClaimInsight(
        item.implication,
        item.premise_a ?? '',
        item.premise_b ?? ''
      )
      if (!implication) return null
      const kill = sanitizeClaimInsight(
        item.wrong_if,
        item.premise_a ?? '',
        item.premise_b ?? ''
      )
      const killLine = kill ? `\n   - Would be wrong if: "${kill}"` : ''
      return `"${implication}" (confidence: ${item.confidence.toFixed(2)})
   - Premise A (${item.premise_a_source}): "${item.premise_a}"
   - Premise B (${item.premise_b_source}): "${item.premise_b}"${killLine}`
    })
    .filter((line): line is string => line != null)
    .map((line, index) => `${index + 1}. ${line}`)
  if (!lines.length) return null

  return `${AGENT_INSTRUCTIONS[agent]}

DERIVED IMPLICATIONS (from the thinker's own stated positions — not agent output):
${lines.join('\n')}`
}
