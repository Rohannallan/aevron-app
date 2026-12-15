import type { SupabaseClient } from '@supabase/supabase-js'
import { confirmThreadAssignment } from '@/lib/threads/classify'
import { parseEmbedding } from '@/lib/threads/math'
import type { ThreadConfirmedBy } from '@/lib/threads/types'

/**
 * When a parent is on a thread, direct children join the same thread.
 * Children already on any thread are left alone (semantic split).
 */
export async function inheritChildrenOntoThread(args: {
  supabase: SupabaseClient
  userId: string
  parentIdeaId: string
  threadId: string
  confirmedBy: ThreadConfirmedBy
}): Promise<{ attached: number; skipped: number }> {
  const { data: children, error } = await args.supabase
    .from('ideas')
    .select('id, raw_content, embedding')
    .eq('user_id', args.userId)
    .eq('parent_idea_id', args.parentIdeaId)
    .eq('is_child', true)
    .order('decomposition_order', { ascending: true })

  if (error) {
    console.error('[threads/inherit] child fetch failed:', error.message)
    return { attached: 0, skipped: 0 }
  }

  let attached = 0
  let skipped = 0

  for (const child of children ?? []) {
    const childId = child.id as string

    // Do not rely on confirm short-circuit — leave children that already have a home.
    const { data: existing } = await args.supabase
      .from('thread_memberships')
      .select('idea_id')
      .eq('idea_id', childId)
      .maybeSingle()
    if (existing) {
      skipped += 1
      continue
    }

    const embedding = parseEmbedding(child.embedding)
    if (!embedding?.length) {
      skipped += 1
      continue
    }

    const result = await confirmThreadAssignment({
      supabase: args.supabase,
      userId: args.userId,
      ideaId: childId,
      captureText: (child.raw_content as string) ?? '',
      captureEmbedding: embedding,
      threadId: args.threadId,
      assignmentSource: 'inherited',
      confirmedBy: args.confirmedBy,
      skipChildInherit: true,
    })

    if (
      result.ok &&
      result.threadId === args.threadId &&
      result.assignment === 'newly_confirmed'
    ) {
      attached += 1
    } else {
      skipped += 1
    }
  }

  if (attached > 0) {
    console.log(
      '[threads/inherit] parent=%s thread=%s attached=%d skipped=%d',
      args.parentIdeaId,
      args.threadId,
      attached,
      skipped
    )
  }

  return { attached, skipped }
}

/** Expand a set of idea ids with direct children of any included parents. */
export async function expandIdeaIdsWithChildren(
  supabase: SupabaseClient,
  userId: string,
  ideaIds: string[]
): Promise<string[]> {
  const unique = [...new Set(ideaIds.filter(Boolean))]
  if (!unique.length) return unique

  const { data: children } = await supabase
    .from('ideas')
    .select('id, parent_idea_id')
    .eq('user_id', userId)
    .eq('is_child', true)
    .in('parent_idea_id', unique)

  const out = [...unique]
  for (const child of children ?? []) {
    const id = child.id as string
    if (!out.includes(id)) out.push(id)
  }
  return out
}
