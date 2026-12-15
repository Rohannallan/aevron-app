import type { SupabaseClient } from '@supabase/supabase-js'
import {
  applyPriorsToConnectionScore,
  archiveThresholdForPriors,
  isPairDismissed,
  parseConnectionPriors,
  pruneExpiredDismissedPairs,
} from '@/lib/connections/agency'

export { applyPriorsToConnectionScore, archiveThresholdForPriors }

/** Load active dismiss cooldowns / learning priors for a user (Tagger/Connector). */
export async function loadConnectionPriors(
  supabase: SupabaseClient,
  userId: string
) {
  const { data, error } = await supabase
    .from('user_profiles')
    .select('connection_priors')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    console.warn('[connection-priors] read failed:', error.message)
    return parseConnectionPriors(null)
  }

  return pruneExpiredDismissedPairs(parseConnectionPriors(data?.connection_priors))
}

/** Idea ids that must not be linked to `ideaId` due to user dismiss cooldown. */
export function blockedPeerIdsForIdea(
  priors: ReturnType<typeof parseConnectionPriors>,
  ideaId: string
): Set<string> {
  const blocked = new Set<string>()
  const needle = ideaId.trim().toLowerCase()
  for (const pair of priors.dismissed_pairs) {
    const [a, b] = pair.key.split('|')
    if (a === needle && b) blocked.add(b)
    if (b === needle && a) blocked.add(a)
  }
  return blocked
}

export async function filterEdgesBlockedByUserDismiss(
  supabase: SupabaseClient,
  userId: string,
  ideaId: string,
  candidateTargetIds: string[]
): Promise<string[]> {
  if (!candidateTargetIds.length) return []

  const priors = await loadConnectionPriors(supabase, userId)
  const blockedByPrior = blockedPeerIdsForIdea(priors, ideaId)

  const { data: userArchived } = await supabase
    .from('knowledge_graph_edges')
    .select('source_idea_id, target_idea_id')
    .eq('user_id', userId)
    .eq('user_archived', true)
    .or(`source_idea_id.eq.${ideaId},target_idea_id.eq.${ideaId}`)

  const blockedByEdge = new Set<string>()
  for (const e of userArchived ?? []) {
    if (e.source_idea_id === ideaId) blockedByEdge.add(e.target_idea_id)
    if (e.target_idea_id === ideaId) blockedByEdge.add(e.source_idea_id)
  }

  return candidateTargetIds.filter((id) => {
    if (blockedByPrior.has(id.trim().toLowerCase())) return false
    if (blockedByEdge.has(id)) return false
    if (isPairDismissed(priors, ideaId, id)) return false
    return true
  })
}
