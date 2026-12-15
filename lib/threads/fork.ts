/**
 * Thread forking (Phase 8) — propose after ≥2 persisted pivots; accept splits
 * at the FIRST counted pivot (position >= first_pivot → new thread).
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { insertNotification } from '@/lib/notifications/insert'
import { THREAD_FORK_PIVOT_COUNT_THRESHOLD } from '@/lib/threads/constants'
import { rebuildThreadSpine } from '@/lib/threads/spine'
import { scheduleThreadPostConfirm } from '@/lib/threads/research-update'

export type ThreadForkProposalRow = {
  id: string
  user_id: string
  thread_id: string
  first_pivot_idea_id: string
  first_pivot_position: number
  pivot_count: number
  status: 'pending' | 'accepted' | 'dismissed'
  new_thread_id: string | null
  created_at: string
  resolved_at: string | null
}

export type ThreadForkProposalView = {
  id: string
  thread_id: string
  first_pivot_idea_id: string
  first_pivot_position: number
  pivot_count: number
  status: 'pending'
  created_at: string
}

type PivotMove = {
  idea_id: string | null
  created_at: string
  capture_count_after: number
}

/**
 * After a confirm persists direction='pivot', maybe open a fork proposal.
 * Dismissed proposals do not block — only an existing pending row does
 * (natural re-arm on a later pivot).
 */
export async function maybeProposeThreadFork(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
}): Promise<{ proposed: boolean; reason: string; proposalId?: string }> {
  const { supabase, userId, threadId } = args

  const { data: pendingExisting } = await supabase
    .from('thread_fork_proposals')
    .select('id')
    .eq('thread_id', threadId)
    .eq('status', 'pending')
    .maybeSingle()

  if (pendingExisting) {
    return { proposed: false, reason: 'pending_exists' }
  }

  const { data: pivots, error: pivotErr } = await supabase
    .from('thread_centroid_moves')
    .select('idea_id, created_at, capture_count_after')
    .eq('thread_id', threadId)
    .eq('direction', 'pivot')
    .order('created_at', { ascending: true })

  if (pivotErr) {
    console.error('[threads/fork] pivot count failed:', pivotErr.message)
    return { proposed: false, reason: 'pivot_query_failed' }
  }

  const pivotRows = (pivots ?? []).filter(
    (p): p is PivotMove & { idea_id: string } => typeof p.idea_id === 'string'
  )
  if (pivotRows.length < THREAD_FORK_PIVOT_COUNT_THRESHOLD) {
    return {
      proposed: false,
      reason: `pivot_count_${pivotRows.length}_lt_${THREAD_FORK_PIVOT_COUNT_THRESHOLD}`,
    }
  }

  const first = pivotRows[0]!
  const { data: membership } = await supabase
    .from('thread_memberships')
    .select('position')
    .eq('thread_id', threadId)
    .eq('idea_id', first.idea_id)
    .maybeSingle()

  const firstPivotPosition =
    typeof membership?.position === 'number'
      ? (membership.position as number)
      : first.capture_count_after

  const { data: inserted, error: insertErr } = await supabase
    .from('thread_fork_proposals')
    .insert({
      user_id: userId,
      thread_id: threadId,
      first_pivot_idea_id: first.idea_id,
      first_pivot_position: firstPivotPosition,
      pivot_count: pivotRows.length,
      status: 'pending',
    })
    .select('id')
    .single()

  if (insertErr) {
    // Unique pending index — race with concurrent confirm
    if (insertErr.code === '23505') {
      return { proposed: false, reason: 'pending_race' }
    }
    console.error('[threads/fork] propose insert failed:', insertErr.message)
    return { proposed: false, reason: 'insert_failed' }
  }

  console.log(
    `[threads/fork] proposed thread=${threadId} pivots=${pivotRows.length} first_pivot_idea=${first.idea_id} first_pos=${firstPivotPosition} proposal=${inserted.id}`
  )
  return { proposed: true, reason: 'created', proposalId: inserted.id as string }
}

export async function getPendingForkProposal(
  supabase: SupabaseClient,
  userId: string,
  threadId: string
): Promise<ThreadForkProposalView | null> {
  const { data, error } = await supabase
    .from('thread_fork_proposals')
    .select(
      'id, thread_id, first_pivot_idea_id, first_pivot_position, pivot_count, status, created_at'
    )
    .eq('user_id', userId)
    .eq('thread_id', threadId)
    .eq('status', 'pending')
    .maybeSingle()

  if (error) {
    console.error('[threads/fork] get pending:', error.message)
    return null
  }
  if (!data || data.status !== 'pending') return null
  return {
    id: data.id as string,
    thread_id: data.thread_id as string,
    first_pivot_idea_id: data.first_pivot_idea_id as string,
    first_pivot_position: data.first_pivot_position as number,
    pivot_count: data.pivot_count as number,
    status: 'pending',
    created_at: data.created_at as string,
  }
}

export async function dismissForkProposal(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  proposalId?: string
}): Promise<{ ok: boolean; error?: string }> {
  let query = args.supabase
    .from('thread_fork_proposals')
    .update({
      status: 'dismissed',
      resolved_at: new Date().toISOString(),
    })
    .eq('user_id', args.userId)
    .eq('thread_id', args.threadId)
    .eq('status', 'pending')

  if (args.proposalId) {
    query = query.eq('id', args.proposalId)
  }

  const { data, error } = await query.select('id')
  if (error) return { ok: false, error: error.message }
  if (!data?.length) return { ok: false, error: 'No pending fork proposal' }
  console.log(
    `[threads/fork] dismissed thread=${args.threadId} proposal=${data[0]!.id}`
  )
  return { ok: true }
}

export type ThreadSplitResult =
  | {
      ok: true
      newThreadId: string
      movedIdeaIds: string[]
      splitPosition: number
      originalCaptureCount: number
      newCaptureCount: number
    }
  | { ok: false; error: string }

/**
 * Shared execution core for system-proposed forks and user-initiated splits:
 * move memberships with position >= splitPosition onto a new thread, rebuild
 * both spines, write the cross-link back-reference.
 */
export async function executeThreadSplit(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  splitPosition: number
  triggerIdeaId: string
  newTitle: string
  source: 'fork' | 'user_split'
}): Promise<ThreadSplitResult> {
  const { supabase, userId, threadId, splitPosition, triggerIdeaId } = args
  const newTitle = args.newTitle.trim().slice(0, 200)
  if (!newTitle) return { ok: false, error: 'Title is required' }

  const { data: toMoveRows, error: moveQueryErr } = await supabase
    .from('thread_memberships')
    .select('idea_id, position')
    .eq('thread_id', threadId)
    .eq('user_id', userId)
    .gte('position', splitPosition)
    .order('position', { ascending: true })

  if (moveQueryErr) return { ok: false, error: moveQueryErr.message }
  const toMove = toMoveRows ?? []
  if (!toMove.length) {
    return { ok: false, error: 'Nothing to move at split point' }
  }

  const { data: created, error: createErr } = await supabase
    .from('threads')
    .insert({
      user_id: userId,
      title: newTitle,
      centroid: null,
      domain_terms: [],
      capture_count: 0,
      status: 'active',
      last_activity_at: new Date().toISOString(),
    })
    .select('id')
    .single()

  if (createErr || !created) {
    return { ok: false, error: createErr?.message ?? 'Failed to create fork thread' }
  }

  const newThreadId = created.id as string
  const now = new Date().toISOString()
  const movedIdeaIds: string[] = []

  // Decision A batch reassignment: update memberships, then rebuild both spines
  let position = 0
  for (const row of toMove) {
    position += 1
    const ideaId = row.idea_id as string
    const { error: updErr } = await supabase
      .from('thread_memberships')
      .update({
        thread_id: newThreadId,
        position,
        assignment_source: 'override',
        confirmed_by: 'explicit',
        confirmed_at: now,
      })
      .eq('idea_id', ideaId)
      .eq('user_id', userId)
      .eq('thread_id', threadId)

    if (updErr) {
      return { ok: false, error: updErr.message }
    }
    movedIdeaIds.push(ideaId)
  }

  const rebuiltOriginal = await rebuildThreadSpine(supabase, userId, threadId)
  if (!rebuiltOriginal.ok) {
    return {
      ok: false,
      error: rebuiltOriginal.error ?? 'Failed to rebuild original thread',
    }
  }

  const rebuiltNew = await rebuildThreadSpine(supabase, userId, newThreadId)
  if (!rebuiltNew.ok) {
    return {
      ok: false,
      error: rebuiltNew.error ?? 'Failed to rebuild new thread',
    }
  }

  await insertNotification(supabase, {
    userId,
    type: 'thread_formation',
    message: 'A thread was split into a new thread.',
    ideaId: triggerIdeaId,
    threadId: newThreadId,
    payload: {
      source: args.source,
      source_thread_id: threadId,
      split_position: splitPosition,
    },
  })

  const { error: linkErr } = await supabase.from('thread_cross_links').insert({
    user_id: userId,
    source_thread_id: newThreadId,
    target_thread_id: threadId,
    trigger_idea_id: triggerIdeaId,
    layer1_score: null,
    layer2_score: null,
  })
  if (linkErr) {
    console.error('[threads/fork] cross_link failed:', linkErr.message)
    return { ok: false, error: linkErr.message }
  }

  await insertNotification(supabase, {
    userId,
    type: 'cross_thread',
    message: 'A new thread was linked back to its source thread.',
    ideaId: triggerIdeaId,
    threadId: newThreadId,
    payload: {
      kind: args.source === 'user_split' ? 'user_split_backlink' : 'fork_backlink',
      source_thread_id: newThreadId,
      target_thread_id: threadId,
    },
  })

  scheduleThreadPostConfirm({ supabase, userId, threadId })
  scheduleThreadPostConfirm({ supabase, userId, threadId: newThreadId })

  const { data: origAfter } = await supabase
    .from('threads')
    .select('capture_count')
    .eq('id', threadId)
    .maybeSingle()
  const { data: newAfter } = await supabase
    .from('threads')
    .select('capture_count')
    .eq('id', newThreadId)
    .maybeSingle()

  console.log(
    `[threads/fork] ${args.source} thread=${threadId} → new=${newThreadId} split_pos=${splitPosition} moved=${movedIdeaIds.length}`
  )

  return {
    ok: true,
    newThreadId,
    movedIdeaIds,
    splitPosition,
    originalCaptureCount: (origAfter?.capture_count as number) ?? 0,
    newCaptureCount: (newAfter?.capture_count as number) ?? 0,
  }
}

/**
 * User-initiated split: same membership-move / spine / cross-link as a
 * fork accept, but the cut is an explicit position rather than a proposal pivot.
 */
export async function splitThreadAtPosition(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  splitPosition: number
  newTitle?: string | null
}): Promise<ThreadSplitResult> {
  const { supabase, userId, threadId } = args
  if (!Number.isFinite(args.splitPosition) || args.splitPosition < 1) {
    return { ok: false, error: 'splitPosition must be a positive number' }
  }
  const splitPosition = Math.floor(args.splitPosition)

  const { data: sourceThread, error: sourceErr } = await supabase
    .from('threads')
    .select('id, title')
    .eq('id', threadId)
    .eq('user_id', userId)
    .maybeSingle()

  if (sourceErr || !sourceThread) {
    return { ok: false, error: sourceErr?.message ?? 'Thread not found' }
  }

  const { data: memberships, error: memErr } = await supabase
    .from('thread_memberships')
    .select('idea_id, position')
    .eq('thread_id', threadId)
    .eq('user_id', userId)
    .order('position', { ascending: true })

  if (memErr) return { ok: false, error: memErr.message }
  const rows = memberships ?? []
  const staying = rows.filter((row) => (row.position as number) < splitPosition)
  const moving = rows.filter((row) => (row.position as number) >= splitPosition)
  if (!staying.length) {
    return {
      ok: false,
      error: 'Choose a cut after the first capture so the original thread keeps at least one thought',
    }
  }
  if (!moving.length) {
    return { ok: false, error: 'Nothing to move at split point' }
  }

  const triggerIdeaId = moving[0]!.idea_id as string
  const sourceTitle = ((sourceThread.title as string) || 'Untitled').trim()
  const provided = args.newTitle?.trim() ?? ''
  const newTitle = (provided || `Split from ${sourceTitle}`).slice(0, 200)

  return executeThreadSplit({
    supabase,
    userId,
    threadId,
    splitPosition,
    triggerIdeaId,
    newTitle,
    source: 'user_split',
  })
}

/**
 * Accept fork: move memberships with position >= first pivot to a new thread
 * (Decision A-style batch reassignment + rebuildThreadSpine on both sides),
 * cross-link the pair, synthesize both.
 */
export async function acceptForkProposal(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  proposalId?: string
}): Promise<ThreadSplitResult> {
  const { supabase, userId, threadId } = args

  let pendingQuery = supabase
    .from('thread_fork_proposals')
    .select('*')
    .eq('user_id', userId)
    .eq('thread_id', threadId)
    .eq('status', 'pending')

  if (args.proposalId) {
    pendingQuery = pendingQuery.eq('id', args.proposalId)
  }

  const { data: proposal, error: propErr } = await pendingQuery.maybeSingle()
  if (propErr) return { ok: false, error: propErr.message }
  if (!proposal) return { ok: false, error: 'No pending fork proposal' }

  const firstPivotIdeaId = proposal.first_pivot_idea_id as string

  const { data: sourceThread, error: sourceErr } = await supabase
    .from('threads')
    .select('id, title')
    .eq('id', threadId)
    .eq('user_id', userId)
    .maybeSingle()

  if (sourceErr || !sourceThread) {
    return { ok: false, error: sourceErr?.message ?? 'Thread not found' }
  }

  const { data: pivotMembership } = await supabase
    .from('thread_memberships')
    .select('position')
    .eq('thread_id', threadId)
    .eq('idea_id', firstPivotIdeaId)
    .maybeSingle()

  if (!pivotMembership || typeof pivotMembership.position !== 'number') {
    return {
      ok: false,
      error: 'First pivot capture is no longer on this thread',
    }
  }

  const splitPosition = pivotMembership.position as number
  const sourceTitle = ((sourceThread.title as string) || 'Untitled').trim()
  const newTitle = `${sourceTitle.slice(0, 160)} (split)`.slice(0, 200)

  const result = await executeThreadSplit({
    supabase,
    userId,
    threadId,
    splitPosition,
    triggerIdeaId: firstPivotIdeaId,
    newTitle,
    source: 'fork',
  })
  if (!result.ok) return result

  const { error: resolveErr } = await supabase
    .from('thread_fork_proposals')
    .update({
      status: 'accepted',
      new_thread_id: result.newThreadId,
      resolved_at: new Date().toISOString(),
      first_pivot_position: splitPosition,
    })
    .eq('id', proposal.id as string)

  if (resolveErr) {
    console.error('[threads/fork] resolve update failed:', resolveErr.message)
  }

  return result
}
