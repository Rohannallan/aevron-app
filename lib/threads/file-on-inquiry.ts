import type { SupabaseClient } from '@supabase/supabase-js'
import { createManualThread } from '@/lib/threads/create'
import { addIdeasToThread } from '@/lib/threads/manage'

/**
 * File already-captured ideas onto an inquiry.
 * Ideas without an embedding are still memberships; centroid updates wait
 * until an embedding exists. A stray capture never has to call this.
 */
export async function fileIdeasOnInquiry(args: {
  supabase: SupabaseClient
  userId: string
  ideaIds: string[]
  threadId?: string | null
  newTitle?: string | null
}): Promise<{ ok: boolean; threadId: string | null; error?: string }> {
  const ideaIds = [...new Set(args.ideaIds.filter(Boolean))]
  if (!ideaIds.length) return { ok: true, threadId: args.threadId ?? null }

  let threadId = args.threadId?.trim() || null
  if (!threadId && args.newTitle?.trim()) {
    const created = await createManualThread({
      supabase: args.supabase,
      userId: args.userId,
      title: args.newTitle,
      ideaIds: [],
    })
    if (!created.ok || !created.threadId) {
      return { ok: false, threadId: null, error: created.error ?? 'Could not start an inquiry' }
    }
    threadId = created.threadId
  }
  if (!threadId) return { ok: true, threadId: null }

  await addIdeasToThread({
    supabase: args.supabase,
    userId: args.userId,
    threadId,
    ideaIds,
  })
  await attachWithoutEmbedding({
    supabase: args.supabase,
    userId: args.userId,
    threadId,
    ideaIds,
  })
  return { ok: true, threadId }
}

async function attachWithoutEmbedding(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  ideaIds: string[]
}): Promise<void> {
  const { data: existing } = await args.supabase
    .from('thread_memberships')
    .select('idea_id')
    .eq('thread_id', args.threadId)
    .eq('user_id', args.userId)
    .in('idea_id', args.ideaIds)

  const have = new Set((existing ?? []).map((row) => row.idea_id as string))
  const missing = args.ideaIds.filter((id) => !have.has(id))
  if (!missing.length) return

  const { data: thread } = await args.supabase
    .from('threads')
    .select('capture_count')
    .eq('id', args.threadId)
    .eq('user_id', args.userId)
    .maybeSingle()
  let position = (thread?.capture_count as number) ?? 0
  const now = new Date().toISOString()

  for (const ideaId of missing) {
    position += 1
    const { error } = await args.supabase.from('thread_memberships').insert({
      thread_id: args.threadId,
      idea_id: ideaId,
      user_id: args.userId,
      position,
      assignment_source: 'override',
      confirmed_by: 'explicit',
      confirmed_at: now,
    })
    if (error) position -= 1
  }

  await args.supabase
    .from('threads')
    .update({ capture_count: position, last_activity_at: now })
    .eq('id', args.threadId)
    .eq('user_id', args.userId)
}
