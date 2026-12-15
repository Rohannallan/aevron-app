import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Ideas on the same thread that should travel with a parent (direct children).
 * Shared by confirm reassignment and manage move/remove — kept out of manage.ts
 * so classify can import without a circular dependency.
 */
export async function companionIdeaIds(
  supabase: SupabaseClient,
  userId: string,
  ideaId: string,
  threadId: string
): Promise<string[]> {
  const { data: idea } = await supabase
    .from('ideas')
    .select('id, is_parent')
    .eq('id', ideaId)
    .eq('user_id', userId)
    .maybeSingle()

  if (!idea?.is_parent) return [ideaId]

  const { data: children } = await supabase
    .from('ideas')
    .select('id')
    .eq('user_id', userId)
    .eq('parent_idea_id', ideaId)
    .eq('is_child', true)

  const childIds = (children ?? []).map((c) => c.id as string)
  if (!childIds.length) return [ideaId]

  const { data: onThread } = await supabase
    .from('thread_memberships')
    .select('idea_id')
    .eq('thread_id', threadId)
    .in('idea_id', childIds)

  const companions = (onThread ?? []).map((m) => m.idea_id as string)
  return [ideaId, ...companions]
}
