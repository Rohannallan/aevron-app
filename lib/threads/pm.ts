/**
 * Individual-scope PM mutations on continuity threads.
 * Stage 4 gate: action items + target_date require declared=true.
 * Priority and delivery status are independent of declaration.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { insertNotification } from '@/lib/notifications/insert'
import type { ThreadPriority, ThreadStatus } from '@/lib/threads/types'

export type PmResult<T = undefined> = {
  ok: boolean
  error?: string
  data?: T
}

export type ThreadActionItem = {
  id: string
  thread_id: string
  user_id: string
  content: string
  is_done: boolean
  created_at: string
  completed_at: string | null
  source: 'user' | 'explorer_proposed'
}

async function loadOwnedThread(
  supabase: SupabaseClient,
  userId: string,
  threadId: string
): Promise<{ id: string; declared: boolean; status: string } | null> {
  const { data } = await supabase
    .from('threads')
    .select('id, declared, status')
    .eq('id', threadId)
    .eq('user_id', userId)
    .maybeSingle()
  if (!data) return null
  return {
    id: data.id as string,
    declared: data.declared === true,
    status: data.status as string,
  }
}

export async function declareThread(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  /** Optional target_date set at declaration time (Phase 3 — not a standalone UI). */
  targetDate?: string | null
}): Promise<
  PmResult<{ declared: true; declared_at: string; target_date: string | null }>
> {
  const thread = await loadOwnedThread(args.supabase, args.userId, args.threadId)
  if (!thread) return { ok: false, error: 'Thread not found' }

  let target_date: string | null = null
  if (args.targetDate != null && args.targetDate !== '') {
    const trimmed = args.targetDate.trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return { ok: false, error: 'target_date must be YYYY-MM-DD' }
    }
    target_date = trimmed
  }

  if (thread.declared) {
    // Already declared — allow one-shot target_date set via this lighter path.
    if (target_date != null) {
      const set = await setThreadTargetDate({
        supabase: args.supabase,
        userId: args.userId,
        threadId: args.threadId,
        targetDate: target_date,
      })
      if (!set.ok) return { ok: false, error: set.error }
    }
    return {
      ok: true,
      data: {
        declared: true,
        declared_at: new Date().toISOString(),
        target_date,
      },
    }
  }

  const declared_at = new Date().toISOString()
  const update: Record<string, unknown> = { declared: true, declared_at }
  if (target_date != null) update.target_date = target_date

  const { error } = await args.supabase
    .from('threads')
    .update(update)
    .eq('id', args.threadId)
    .eq('user_id', args.userId)

  if (error) return { ok: false, error: error.message }
  await notifyThreadPmUpdate(
    args.supabase,
    args.userId,
    args.threadId,
    'declare',
    'A thread was declared.',
    { target_date }
  )
  return { ok: true, data: { declared: true, declared_at, target_date } }
}

export async function setThreadPriority(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  priority: ThreadPriority
}): Promise<PmResult<{ priority: ThreadPriority }>> {
  if (!['high', 'normal', 'low'].includes(args.priority)) {
    return { ok: false, error: 'Invalid priority' }
  }
  const thread = await loadOwnedThread(args.supabase, args.userId, args.threadId)
  if (!thread) return { ok: false, error: 'Thread not found' }

  const { error } = await args.supabase
    .from('threads')
    .update({ priority: args.priority })
    .eq('id', args.threadId)
    .eq('user_id', args.userId)

  if (error) return { ok: false, error: error.message }
  await notifyThreadPmUpdate(
    args.supabase,
    args.userId,
    args.threadId,
    'set_priority',
    `Thread priority set to ${args.priority}.`,
    { priority: args.priority }
  )
  return { ok: true, data: { priority: args.priority } }
}

export async function setThreadTargetDate(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  /** ISO date (YYYY-MM-DD) or null to clear. */
  targetDate: string | null
}): Promise<PmResult<{ target_date: string | null }>> {
  const thread = await loadOwnedThread(args.supabase, args.userId, args.threadId)
  if (!thread) return { ok: false, error: 'Thread not found' }
  if (!thread.declared) {
    return {
      ok: false,
      error: 'Target date requires declaration (Stage 4)',
    }
  }

  let target_date: string | null = null
  if (args.targetDate != null) {
    const trimmed = args.targetDate.trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      return { ok: false, error: 'target_date must be YYYY-MM-DD' }
    }
    target_date = trimmed
  }

  const { error } = await args.supabase
    .from('threads')
    .update({ target_date })
    .eq('id', args.threadId)
    .eq('user_id', args.userId)

  if (error) return { ok: false, error: error.message }
  await notifyThreadPmUpdate(
    args.supabase,
    args.userId,
    args.threadId,
    'set_target_date',
    target_date ? `Thread target date set to ${target_date}.` : 'Thread target date cleared.',
    { target_date }
  )
  return { ok: true, data: { target_date } }
}

function normalizeCompletionNote(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const note = raw.trim().slice(0, 500)
  return note.length > 0 ? note : null
}

/**
 * Thinker-declared delivery. Requires a non-empty completion_note (Phase 3) —
 * persisted on threads, not discarded after the gate.
 */
export async function markThreadDelivered(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  completionNote: string
}): Promise<
  PmResult<{ status: 'delivered'; completion_note: string }>
> {
  const thread = await loadOwnedThread(args.supabase, args.userId, args.threadId)
  if (!thread) return { ok: false, error: 'Thread not found' }
  if (thread.status === 'archived') {
    return { ok: false, error: 'Archived threads cannot be marked delivered' }
  }
  if (thread.status === 'delivered') {
    return { ok: false, error: 'Thread is already delivered' }
  }

  const completion_note = normalizeCompletionNote(args.completionNote)
  if (!completion_note) {
    return {
      ok: false,
      error: 'completion_note required — one sentence on what was delivered',
    }
  }

  const { error } = await args.supabase
    .from('threads')
    .update({
      status: 'delivered' satisfies ThreadStatus,
      completion_note,
    })
    .eq('id', args.threadId)
    .eq('user_id', args.userId)

  if (error) return { ok: false, error: error.message }
  await notifyThreadPmUpdate(
    args.supabase,
    args.userId,
    args.threadId,
    'mark_delivered',
    'A thread was marked delivered.',
    { completion_note }
  )
  return { ok: true, data: { status: 'delivered', completion_note } }
}

/**
 * Deliberate archive (abandon / supersede) — distinct from passive quiet.
 * Requires a non-empty completion_note explaining the outcome.
 */
export async function markThreadArchived(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  completionNote: string
}): Promise<PmResult<{ status: 'archived'; completion_note: string }>> {
  const thread = await loadOwnedThread(args.supabase, args.userId, args.threadId)
  if (!thread) return { ok: false, error: 'Thread not found' }
  if (thread.status === 'delivered') {
    return { ok: false, error: 'Delivered threads cannot be archived' }
  }
  if (thread.status === 'archived') {
    return { ok: false, error: 'Thread is already archived' }
  }

  const completion_note = normalizeCompletionNote(args.completionNote)
  if (!completion_note) {
    return {
      ok: false,
      error: 'completion_note required — one sentence on why this arc ended',
    }
  }

  const { error } = await args.supabase
    .from('threads')
    .update({
      status: 'archived' satisfies ThreadStatus,
      completion_note,
    })
    .eq('id', args.threadId)
    .eq('user_id', args.userId)

  if (error) return { ok: false, error: error.message }
  await notifyThreadPmUpdate(
    args.supabase,
    args.userId,
    args.threadId,
    'mark_archived',
    'A thread was archived.',
    { completion_note }
  )
  return { ok: true, data: { status: 'archived', completion_note } }
}

export async function listThreadActionItems(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
}): Promise<PmResult<ThreadActionItem[]>> {
  const thread = await loadOwnedThread(args.supabase, args.userId, args.threadId)
  if (!thread) return { ok: false, error: 'Thread not found' }
  if (!thread.declared) {
    return { ok: true, data: [] }
  }

  const { data, error } = await args.supabase
    .from('thread_action_items')
    .select('id, thread_id, user_id, content, is_done, created_at, completed_at, source')
    .eq('thread_id', args.threadId)
    .eq('user_id', args.userId)
    .order('created_at', { ascending: true })

  if (error) return { ok: false, error: error.message }
  return {
    ok: true,
    data: (data ?? []).map((row) => ({
      id: row.id as string,
      thread_id: row.thread_id as string,
      user_id: row.user_id as string,
      content: row.content as string,
      is_done: row.is_done === true,
      created_at: row.created_at as string,
      completed_at: (row.completed_at as string | null) ?? null,
      source:
        row.source === 'explorer_proposed' ? 'explorer_proposed' : 'user',
    })),
  }
}

async function notifyThreadPmUpdate(
  supabase: SupabaseClient,
  userId: string,
  threadId: string,
  action: string,
  message: string,
  payload: Record<string, unknown> = {}
): Promise<void> {
  await insertNotification(supabase, {
    userId,
    type: 'thread_pm_update',
    message,
    threadId,
    payload: { action, ...payload },
  })
}

export async function addThreadActionItem(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  content: string
  /** Provenance — default user; Explorer proposals use explorer_proposed. */
  source?: 'user' | 'explorer_proposed'
}): Promise<PmResult<ThreadActionItem>> {
  const thread = await loadOwnedThread(args.supabase, args.userId, args.threadId)
  if (!thread) return { ok: false, error: 'Thread not found' }
  if (!thread.declared) {
    return {
      ok: false,
      error: 'Action items require declaration (Stage 4)',
    }
  }

  const content = args.content.trim().slice(0, 500)
  if (!content) return { ok: false, error: 'content required' }
  const source = args.source === 'explorer_proposed' ? 'explorer_proposed' : 'user'

  const { data, error } = await args.supabase
    .from('thread_action_items')
    .insert({
      thread_id: args.threadId,
      user_id: args.userId,
      content,
      is_done: false,
      source,
    })
    .select(
      'id, thread_id, user_id, content, is_done, created_at, completed_at, source'
    )
    .single()

  if (error || !data) {
    return { ok: false, error: error?.message ?? 'Insert failed' }
  }

  await notifyThreadPmUpdate(
    args.supabase,
    args.userId,
    args.threadId,
    'action_item_add',
    'An action item was added.',
    { action_item_id: data.id, content, source }
  )

  return {
    ok: true,
    data: {
      id: data.id as string,
      thread_id: data.thread_id as string,
      user_id: data.user_id as string,
      content: data.content as string,
      is_done: data.is_done === true,
      created_at: data.created_at as string,
      completed_at: (data.completed_at as string | null) ?? null,
      source:
        data.source === 'explorer_proposed' ? 'explorer_proposed' : 'user',
    },
  }
}

export async function setThreadActionItemDone(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  actionItemId: string
  isDone: boolean
}): Promise<PmResult<ThreadActionItem>> {
  const thread = await loadOwnedThread(args.supabase, args.userId, args.threadId)
  if (!thread) return { ok: false, error: 'Thread not found' }
  if (!thread.declared) {
    return {
      ok: false,
      error: 'Action items require declaration (Stage 4)',
    }
  }

  const completed_at = args.isDone ? new Date().toISOString() : null
  const { data, error } = await args.supabase
    .from('thread_action_items')
    .update({ is_done: args.isDone, completed_at })
    .eq('id', args.actionItemId)
    .eq('thread_id', args.threadId)
    .eq('user_id', args.userId)
    .select('id, thread_id, user_id, content, is_done, created_at, completed_at, source')
    .maybeSingle()

  if (error) return { ok: false, error: error.message }
  if (!data) return { ok: false, error: 'Action item not found' }

  await notifyThreadPmUpdate(
    args.supabase,
    args.userId,
    args.threadId,
    'action_item_toggle',
    args.isDone ? 'An action item was completed.' : 'An action item was reopened.',
    { action_item_id: data.id, is_done: args.isDone }
  )

  return {
    ok: true,
    data: {
      id: data.id as string,
      thread_id: data.thread_id as string,
      user_id: data.user_id as string,
      content: data.content as string,
      is_done: data.is_done === true,
      created_at: data.created_at as string,
      completed_at: (data.completed_at as string | null) ?? null,
      source:
        data.source === 'explorer_proposed' ? 'explorer_proposed' : 'user',
    },
  }
}
