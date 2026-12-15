import type { SupabaseClient } from '@supabase/supabase-js'
import { insertNotification } from '@/lib/notifications/insert'
import { confirmThreadAssignment } from '@/lib/threads/classify'
import { expandIdeaIdsWithChildren } from '@/lib/threads/inherit'
import { parseEmbedding } from '@/lib/threads/math'
import { scheduleThreadPostConfirm } from '@/lib/threads/research-update'

export type CreateManualThreadResult = {
  ok: boolean
  threadId?: string
  attached: number
  skipped: number
  error?: string
}

/**
 * Manually start a continuity thread and optionally attach existing thoughts.
 * Selecting a parent includes its children (same thread). Ideas already on
 * another thread are skipped (single primary home).
 */
export async function createManualThread(args: {
  supabase: SupabaseClient
  userId: string
  title: string
  ideaIds: string[]
}): Promise<CreateManualThreadResult> {
  const title = args.title.trim().slice(0, 200)
  if (!title) {
    return { ok: false, attached: 0, skipped: 0, error: 'Title is required' }
  }

  const uniqueIdeaIds = await expandIdeaIdsWithChildren(
    args.supabase,
    args.userId,
    args.ideaIds
  )

  const { data: created, error: createErr } = await args.supabase
    .from('threads')
    .insert({
      user_id: args.userId,
      title,
      centroid: null,
      domain_terms: [],
      capture_count: 0,
      status: 'active',
      last_activity_at: new Date().toISOString(),
    })
    .select('id')
    .single()

  if (createErr || !created) {
    return {
      ok: false,
      attached: 0,
      skipped: 0,
      error: createErr?.message ?? 'Failed to create thread',
    }
  }

  const threadId = created.id as string
  await insertNotification(args.supabase, {
    userId: args.userId,
    type: 'thread_formation',
    message: 'A new thread was formed.',
    threadId,
    payload: { source: 'manual' },
  })
  let attached = 0
  let skipped = 0

  if (uniqueIdeaIds.length) {
    const { data: ideas } = await args.supabase
      .from('ideas')
      .select('id, raw_content, embedding, is_child')
      .eq('user_id', args.userId)
      .in('id', uniqueIdeaIds)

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

    // Parents first so inherit runs once; listed children become no-ops if already joined
    const ordered = [
      ...uniqueIdeaIds.filter((id) => !byId.get(id)?.is_child),
      ...uniqueIdeaIds.filter((id) => byId.get(id)?.is_child),
    ]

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
        threadId,
        assignmentSource: idea.is_child ? 'inherited' : 'override',
        confirmedBy: 'explicit',
        skipChildInherit: idea.is_child,
      })

      if (result.ok && result.threadId === threadId && result.position != null) {
        attached += 1
      } else {
        skipped += 1
      }
    }
  }

  if (attached > 0) {
    scheduleThreadPostConfirm({
      supabase: args.supabase,
      userId: args.userId,
      threadId,
    })
  }

  return { ok: true, threadId, attached, skipped }
}
