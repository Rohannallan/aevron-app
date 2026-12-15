import type { SupabaseClient } from '@supabase/supabase-js'
import { insertNotification } from '@/lib/notifications/insert'

export type ContradictionPair = {
  sourceIdeaId: string
  targetIdeaId: string
  reason: string | null
}

export function notificationTypeForContradictionPair(
  sourceThreadId: string | null,
  targetThreadId: string | null
): 'contradiction' | 'cross_thread' {
  if (sourceThreadId && targetThreadId && sourceThreadId === targetThreadId) {
    return 'contradiction'
  }
  return 'cross_thread'
}

/**
 * One inbox row per flagged idea (same volume as the pre-5f writer).
 * In-thread same-thread pairs stay `contradiction`; anything spanning
 * threads or missing a thread is `cross_thread`. In-thread wins if mixed.
 */
export async function insertScopedContradictionNotifications(
  supabase: SupabaseClient,
  userId: string,
  pairs: ContradictionPair[],
  skipIdeaIds: Set<string>
): Promise<void> {
  const ideaIds = new Set<string>()
  for (const pair of pairs) {
    ideaIds.add(pair.sourceIdeaId)
    ideaIds.add(pair.targetIdeaId)
  }
  if (ideaIds.size === 0) return

  const { data: memberships, error } = await supabase
    .from('thread_memberships')
    .select('idea_id, thread_id')
    .eq('user_id', userId)
    .in('idea_id', [...ideaIds])

  if (error) {
    console.error('[notifications] contradiction membership lookup failed:', error.message)
  }

  const threadByIdea = new Map<string, string>()
  for (const row of memberships ?? []) {
    if (typeof row.idea_id === 'string' && typeof row.thread_id === 'string') {
      threadByIdea.set(row.idea_id, row.thread_id)
    }
  }

  type Decision = {
    type: 'contradiction' | 'cross_thread'
    pair: ContradictionPair
    threadId: string | null
  }
  const byIdea = new Map<string, Decision>()

  for (const pair of pairs) {
    const sourceThreadId = threadByIdea.get(pair.sourceIdeaId) ?? null
    const targetThreadId = threadByIdea.get(pair.targetIdeaId) ?? null
    const type = notificationTypeForContradictionPair(sourceThreadId, targetThreadId)
    for (const ideaId of [pair.sourceIdeaId, pair.targetIdeaId]) {
      if (skipIdeaIds.has(ideaId)) continue
      const existing = byIdea.get(ideaId)
      if (!existing || (type === 'contradiction' && existing.type !== 'contradiction')) {
        byIdea.set(ideaId, {
          type,
          pair,
          threadId: threadByIdea.get(ideaId) ?? null,
        })
      }
    }
  }

  for (const [ideaId, decision] of byIdea) {
    const { pair, type, threadId } = decision
    const partnerId =
      ideaId === pair.sourceIdeaId ? pair.targetIdeaId : pair.sourceIdeaId
    const sourceThreadId = threadByIdea.get(pair.sourceIdeaId) ?? null
    const targetThreadId = threadByIdea.get(pair.targetIdeaId) ?? null
    const reason = pair.reason?.trim()

    await insertNotification(supabase, {
      userId,
      type,
      message:
        reason ||
        (type === 'cross_thread'
          ? 'Two of your ideas across threads appear to contradict each other'
          : 'Two of your ideas appear to contradict each other'),
      ideaId,
      threadId,
      payload: {
        kind: 'contradiction',
        partner_idea_id: partnerId,
        source_idea_id: pair.sourceIdeaId,
        target_idea_id: pair.targetIdeaId,
        source_thread_id: sourceThreadId,
        target_thread_id: targetThreadId,
      },
    })
  }
}
