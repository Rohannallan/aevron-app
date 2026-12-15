import type { SupabaseClient } from '@supabase/supabase-js'
import {
  CLOSED_POSTURE_CROSS_THREAD_MATCH_COUNT,
  CLOSED_POSTURE_CROSS_THREAD_MIN_SIMILARITY,
} from '@/lib/threads/constants'
import { isThreadsResearchModelEnabled } from '@/lib/threads/research-flags'
import type { ThreadClassification } from '@/lib/threads/types'

export type ClosedPostureMatch = {
  id: string
  content: string
  similarity: number
  themes: string[]
}

type ClosedMatchRow = {
  id: string
  raw_content: string
  similarity: number
  posture: string | null
  themes: string[] | null
}

/** Read-only injection of the centroid pre-check — not a confirmed assignment. */
export function serializeThreadCentroidPrecheck(
  classification: ThreadClassification | null
): string {
  if (!classification || classification.state === 'new_thread' || !classification.proposed) {
    return ''
  }

  const t = classification.proposed
  const lines = [
    'CAPTURE THREAD PRE-CHECK (read-only — not confirmed membership)',
    `State: ${classification.state}`,
    `Candidate thread: "${t.title}"`,
  ]
  if (t.live_question?.trim()) {
    const label = isThreadsResearchModelEnabled()
      ? 'Working question'
      : 'Live claim'
    lines.push(`${label}: ${t.live_question.trim()}`)
  }
  if (t.open_tensions.length > 0 && !isThreadsResearchModelEnabled()) {
    lines.push(
      'Open tensions:\n' + t.open_tensions.map((item) => `- ${item}`).join('\n')
    )
  }
  lines.push(
    'Ground the reply in this arc when it is genuinely relevant. Do not restart it from scratch. Do not treat this as an assignment.'
  )
  return lines.join('\n')
}

export function serializeCrossThreadClosedMatches(matches: ClosedPostureMatch[]): string {
  if (matches.length === 0) return ''

  const lines = [
    'CROSS-THREAD CLOSED POSITION (possible contradiction)',
    "The thinker's message reads as a closed stance. An existing closed idea on a different capture thread is close:",
  ]
  matches.forEach((match, i) => {
    lines.push(`\n${i + 1}. "${match.content}"`)
    if (match.themes.length > 0) {
      lines.push(`   Themes: ${match.themes.join(', ')}`)
    }
  })
  lines.push(
    '\nDo not silently merge these. Name the tension only if the claims cannot both be true.'
  )
  return lines.join('\n')
}

export function proposedThreadId(
  classification: ThreadClassification | null
): string | null {
  if (!classification || classification.state === 'new_thread') return null
  return classification.proposed?.thread_id ?? null
}

export async function ideaIdsOnThreads(
  supabase: SupabaseClient,
  userId: string,
  threadIds: string[]
): Promise<string[]> {
  const unique = [...new Set(threadIds.filter(Boolean))]
  if (unique.length === 0) return []

  const { data, error } = await supabase
    .from('thread_memberships')
    .select('idea_id')
    .eq('user_id', userId)
    .in('thread_id', unique)

  if (error) {
    console.error('[threads/prep-grounding] membership fetch failed:', error.message)
    return []
  }
  return (data ?? []).map((row) => row.idea_id as string)
}

export async function threadIdForIdea(
  supabase: SupabaseClient,
  userId: string,
  ideaId: string
): Promise<string | null> {
  const { data, error } = await supabase
    .from('thread_memberships')
    .select('thread_id')
    .eq('user_id', userId)
    .eq('idea_id', ideaId)
    .maybeSingle()

  if (error) {
    console.error('[threads/prep-grounding] idea membership fetch failed:', error.message)
    return null
  }
  return (data?.thread_id as string | undefined) ?? null
}

/**
 * Closed-posture HNSW match. Caller must already have decided the message is
 * position-bearing; this does not run the heuristic.
 */
export async function matchClosedPostureIdeas(args: {
  supabase: SupabaseClient
  userId: string
  queryEmbedding: number[]
  excludeIdeaIds: string[]
  matchCount?: number
  minSimilarity?: number
}): Promise<ClosedPostureMatch[]> {
  const matchCount = args.matchCount ?? CLOSED_POSTURE_CROSS_THREAD_MATCH_COUNT
  const minSimilarity =
    args.minSimilarity ?? CLOSED_POSTURE_CROSS_THREAD_MIN_SIMILARITY

  try {
    const { data, error } = await args.supabase.rpc('match_closed_posture_ideas', {
      query_embedding: args.queryEmbedding,
      match_user_id: args.userId,
      match_count: matchCount,
      min_similarity: minSimilarity,
      exclude_idea_ids: args.excludeIdeaIds.length ? args.excludeIdeaIds : null,
    })

    if (error) {
      console.error('[threads/prep-grounding] match_closed_posture_ideas:', error.message)
      return []
    }

    const exclude = new Set(args.excludeIdeaIds)
    return ((data ?? []) as ClosedMatchRow[])
      .filter((row) => !exclude.has(row.id) && Number(row.similarity) >= minSimilarity)
      .map((row) => ({
        id: row.id,
        content: row.raw_content ?? '',
        similarity: Number(row.similarity) || 0,
        themes: row.themes ?? [],
      }))
  } catch (err) {
    console.error('[threads/prep-grounding] closed-posture RPC failed:', err)
    return []
  }
}
