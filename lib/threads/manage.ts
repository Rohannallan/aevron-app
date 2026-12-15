import type { SupabaseClient } from '@supabase/supabase-js'
import { confirmThreadAssignment } from '@/lib/threads/classify'
import { companionIdeaIds } from '@/lib/threads/companions'
import { expandIdeaIdsWithChildren } from '@/lib/threads/inherit'
import { parseEmbedding } from '@/lib/threads/math'
import { rebuildThreadSpine } from '@/lib/threads/spine'
import { scheduleThreadPostConfirm } from '@/lib/threads/research-update'
import { mergeDomainTerms } from '@/lib/threads/vocabulary'

export type ManageResult = {
  ok: boolean
  error?: string
}

export { rebuildThreadSpine } from '@/lib/threads/spine'
export { companionIdeaIds } from '@/lib/threads/companions'

async function assertThreadOwner(
  supabase: SupabaseClient,
  userId: string,
  threadId: string
): Promise<ManageResult> {
  const { data } = await supabase
    .from('threads')
    .select('id')
    .eq('id', threadId)
    .eq('user_id', userId)
    .maybeSingle()
  if (!data) return { ok: false, error: 'Thread not found' }
  return { ok: true }
}

export async function addIdeasToThread(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  ideaIds: string[]
}): Promise<ManageResult & { attached: number; skipped: number }> {
  const owned = await assertThreadOwner(args.supabase, args.userId, args.threadId)
  if (!owned.ok) return { ...owned, attached: 0, skipped: 0 }

  const expanded = await expandIdeaIdsWithChildren(
    args.supabase,
    args.userId,
    args.ideaIds
  )

  const { data: ideas } = await args.supabase
    .from('ideas')
    .select('id, raw_content, embedding, is_child')
    .eq('user_id', args.userId)
    .in('id', expanded)

  const byId = new Map(
    (ideas ?? []).map((row) => [
      row.id as string,
      {
        raw_content: (row.raw_content as string) ?? '',
        embedding: parseEmbedding(row.embedding),
        is_child: row.is_child === true,
      },
    ])
  )

  const ordered = [
    ...expanded.filter((id) => !byId.get(id)?.is_child),
    ...expanded.filter((id) => byId.get(id)?.is_child),
  ]

  let attached = 0
  let skipped = 0

  for (const ideaId of ordered) {
    const idea = byId.get(ideaId)
    if (!idea?.embedding?.length) {
      skipped += 1
      continue
    }
    const result = await confirmThreadAssignment({
      supabase: args.supabase,
      userId: args.userId,
      ideaId,
      captureText: idea.raw_content,
      captureEmbedding: idea.embedding,
      threadId: args.threadId,
      assignmentSource: idea.is_child ? 'inherited' : 'override',
      confirmedBy: 'explicit',
      skipChildInherit: idea.is_child,
    })
    if (result.ok && result.threadId === args.threadId) {
      attached += 1
    } else {
      skipped += 1
    }
  }

  if (attached > 0) {
    scheduleThreadPostConfirm({
      supabase: args.supabase,
      userId: args.userId,
      threadId: args.threadId,
    })
  }

  return { ok: true, attached, skipped }
}

export async function removeIdeaFromThread(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  ideaId: string
}): Promise<ManageResult & { removed: string[] }> {
  const owned = await assertThreadOwner(args.supabase, args.userId, args.threadId)
  if (!owned.ok) return { ...owned, removed: [] }

  const { data: membership } = await args.supabase
    .from('thread_memberships')
    .select('id')
    .eq('thread_id', args.threadId)
    .eq('idea_id', args.ideaId)
    .eq('user_id', args.userId)
    .maybeSingle()

  if (!membership) {
    return { ok: false, error: 'Thought is not on this thread', removed: [] }
  }

  const toRemove = await companionIdeaIds(
    args.supabase,
    args.userId,
    args.ideaId,
    args.threadId
  )

  const { error } = await args.supabase
    .from('thread_memberships')
    .delete()
    .eq('thread_id', args.threadId)
    .eq('user_id', args.userId)
    .in('idea_id', toRemove)

  if (error) return { ok: false, error: error.message, removed: [] }

  const rebuilt = await rebuildThreadSpine(
    args.supabase,
    args.userId,
    args.threadId
  )
  if (!rebuilt.ok) return { ...rebuilt, removed: toRemove }

  scheduleThreadPostConfirm({
    supabase: args.supabase,
    userId: args.userId,
    threadId: args.threadId,
  })

  return { ok: true, removed: toRemove }
}

export async function moveIdeaToThread(args: {
  supabase: SupabaseClient
  userId: string
  fromThreadId: string
  toThreadId: string
  ideaId: string
}): Promise<ManageResult & { moved: string[] }> {
  if (args.fromThreadId === args.toThreadId) {
    return { ok: false, error: 'Already on that thread', moved: [] }
  }

  const fromOk = await assertThreadOwner(
    args.supabase,
    args.userId,
    args.fromThreadId
  )
  if (!fromOk.ok) return { ...fromOk, moved: [] }
  const toOk = await assertThreadOwner(args.supabase, args.userId, args.toThreadId)
  if (!toOk.ok) return { ...toOk, moved: [] }

  const { data: membership } = await args.supabase
    .from('thread_memberships')
    .select('id')
    .eq('thread_id', args.fromThreadId)
    .eq('idea_id', args.ideaId)
    .eq('user_id', args.userId)
    .maybeSingle()

  if (!membership) {
    return { ok: false, error: 'Thought is not on the source thread', moved: [] }
  }

  const toMove = await companionIdeaIds(
    args.supabase,
    args.userId,
    args.ideaId,
    args.fromThreadId
  )

  const { data: target } = await args.supabase
    .from('threads')
    .select('capture_count')
    .eq('id', args.toThreadId)
    .single()

  let position = (target?.capture_count as number) ?? 0
  const now = new Date().toISOString()

  for (const id of toMove) {
    position += 1
    const { error } = await args.supabase
      .from('thread_memberships')
      .update({
        thread_id: args.toThreadId,
        position,
        assignment_source: 'override',
        confirmed_by: 'explicit',
        confirmed_at: now,
      })
      .eq('idea_id', id)
      .eq('user_id', args.userId)

    if (error) return { ok: false, error: error.message, moved: [] }
  }

  const rebuiltFrom = await rebuildThreadSpine(
    args.supabase,
    args.userId,
    args.fromThreadId
  )
  if (!rebuiltFrom.ok) return { ...rebuiltFrom, moved: toMove }

  const rebuiltTo = await rebuildThreadSpine(
    args.supabase,
    args.userId,
    args.toThreadId
  )
  if (!rebuiltTo.ok) return { ...rebuiltTo, moved: toMove }

  scheduleThreadPostConfirm({
    supabase: args.supabase,
    userId: args.userId,
    threadId: args.toThreadId,
  })
  scheduleThreadPostConfirm({
    supabase: args.supabase,
    userId: args.userId,
    threadId: args.fromThreadId,
  })

  return { ok: true, moved: toMove }
}

/**
 * Merge source into target: all captures move to target; source is archived.
 */
export async function mergeThreads(args: {
  supabase: SupabaseClient
  userId: string
  sourceThreadId: string
  targetThreadId: string
}): Promise<ManageResult> {
  if (args.sourceThreadId === args.targetThreadId) {
    return { ok: false, error: 'Cannot merge a thread into itself' }
  }

  const sourceOk = await assertThreadOwner(
    args.supabase,
    args.userId,
    args.sourceThreadId
  )
  if (!sourceOk.ok) return sourceOk
  const targetOk = await assertThreadOwner(
    args.supabase,
    args.userId,
    args.targetThreadId
  )
  if (!targetOk.ok) return targetOk

  const { data: sourceMembers } = await args.supabase
    .from('thread_memberships')
    .select('idea_id, position')
    .eq('thread_id', args.sourceThreadId)
    .order('position', { ascending: true })

  const { data: target } = await args.supabase
    .from('threads')
    .select('capture_count, domain_terms, open_tensions, resolved_fronts, live_question')
    .eq('id', args.targetThreadId)
    .single()

  const { data: source } = await args.supabase
    .from('threads')
    .select('domain_terms, open_tensions, resolved_fronts, live_question, title')
    .eq('id', args.sourceThreadId)
    .single()

  let position = (target?.capture_count as number) ?? 0
  const now = new Date().toISOString()

  for (const member of sourceMembers ?? []) {
    position += 1
    const { error } = await args.supabase
      .from('thread_memberships')
      .update({
        thread_id: args.targetThreadId,
        position,
        assignment_source: 'override',
        confirmed_by: 'explicit',
        confirmed_at: now,
      })
      .eq('idea_id', member.idea_id as string)
      .eq('user_id', args.userId)

    if (error) return { ok: false, error: error.message }
  }

  const mergedTerms = mergeDomainTerms(
    (target?.domain_terms as string[] | null) ?? [],
    (source?.domain_terms as string[] | null) ?? []
  )
  const openTensions = [
    ...new Set([
      ...((target?.open_tensions as string[] | null) ?? []),
      ...((source?.open_tensions as string[] | null) ?? []),
    ]),
  ].slice(0, 12)
  const resolvedFronts = [
    ...new Set([
      ...((target?.resolved_fronts as string[] | null) ?? []),
      ...((source?.resolved_fronts as string[] | null) ?? []),
    ]),
  ].slice(0, 12)

  await args.supabase
    .from('threads')
    .update({
      domain_terms: mergedTerms,
      open_tensions: openTensions,
      resolved_fronts: resolvedFronts,
      live_question:
        (target?.live_question as string | null) ??
        (source?.live_question as string | null),
      last_activity_at: now,
      status: 'active',
    })
    .eq('id', args.targetThreadId)
    .eq('user_id', args.userId)

  await args.supabase
    .from('threads')
    .update({
      status: 'archived',
      capture_count: 0,
      centroid: null,
      last_activity_at: now,
    })
    .eq('id', args.sourceThreadId)
    .eq('user_id', args.userId)

  const rebuilt = await rebuildThreadSpine(
    args.supabase,
    args.userId,
    args.targetThreadId
  )
  if (!rebuilt.ok) return rebuilt

  scheduleThreadPostConfirm({
    supabase: args.supabase,
    userId: args.userId,
    threadId: args.targetThreadId,
  })

  return { ok: true }
}
