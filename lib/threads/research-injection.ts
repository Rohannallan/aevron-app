import type { SupabaseClient } from '@supabase/supabase-js'
import { isThreadsResearchModelEnabled } from '@/lib/threads/research-flags'
import type { ThreadActivityEntry } from '@/lib/threads/types'

export type ThreadResearchSummary = {
  working_question: string | null
  working_conjectures_summary: string[]
  open_subproblems: string[]
  pending_entailed_c_count: number
}

const EMPTY_SUMMARY: ThreadResearchSummary = {
  working_question: null,
  working_conjectures_summary: [],
  open_subproblems: [],
  pending_entailed_c_count: 0,
}

/** Anchor text for silence / similarity checks when research model is on. */
export function threadAnchorQuestion(entry: ThreadActivityEntry): string | null {
  if (isThreadsResearchModelEnabled()) {
    return (
      entry.working_question?.trim() ||
      entry.live_question?.trim() ||
      null
    )
  }
  return entry.live_question?.trim() || null
}

export function formatThreadResearchInjection(args: {
  title: string
  working_question: string | null
  working_conjectures: string[]
  open_subproblems: string[]
  pending_entailed_c_count: number
}): string {
  const conjectures =
    args.working_conjectures.length > 0
      ? args.working_conjectures.map((c) => `- ${c}`).join('\n')
      : 'none'
  const subproblems =
    args.open_subproblems.length > 0
      ? args.open_subproblems.map((s) => `- ${s}`).join('\n')
      : 'none'

  return [
    `THREAD: ${args.title}`,
    `WORKING QUESTION: ${args.working_question?.trim() || '(none)'}`,
    `WORKING CONJECTURES:\n${conjectures}`,
    `OPEN SUBPROBLEMS:\n${subproblems}`,
    `PENDING ENTAILED C: ${args.pending_entailed_c_count}`,
  ].join('\n')
}

export async function loadThreadResearchSummaries(
  supabase: SupabaseClient,
  userId: string,
  threadIds: string[]
): Promise<Map<string, ThreadResearchSummary>> {
  const out = new Map<string, ThreadResearchSummary>()
  if (!isThreadsResearchModelEnabled() || threadIds.length === 0) {
    return out
  }

  const uniqueIds = [...new Set(threadIds)]
  for (const id of uniqueIds) out.set(id, { ...EMPTY_SUMMARY })

  const [{ data: threads }, { data: conjectures }, { data: subproblems }, { data: pending }] =
    await Promise.all([
      supabase
        .from('threads')
        .select('id, working_question')
        .eq('user_id', userId)
        .in('id', uniqueIds),
      supabase
        .from('thread_working_conjectures')
        .select('thread_id, claim_text')
        .eq('user_id', userId)
        .in('thread_id', uniqueIds)
        .order('kept_at', { ascending: false }),
      supabase
        .from('thread_subproblems')
        .select('thread_id, text')
        .eq('user_id', userId)
        .in('thread_id', uniqueIds)
        .is('closed_at', null)
        .order('created_at', { ascending: false }),
      supabase
        .from('thread_entailed_claims')
        .select('thread_id')
        .eq('user_id', userId)
        .in('thread_id', uniqueIds)
        .eq('status', 'pending'),
    ])

  for (const row of threads ?? []) {
    const id = row.id as string
    const current = out.get(id) ?? { ...EMPTY_SUMMARY }
    current.working_question = (row.working_question as string | null) ?? null
    out.set(id, current)
  }

  for (const row of conjectures ?? []) {
    const id = row.thread_id as string
    const current = out.get(id) ?? { ...EMPTY_SUMMARY }
    const text = (row.claim_text as string | undefined)?.trim()
    if (text) current.working_conjectures_summary.push(text)
    out.set(id, current)
  }

  for (const row of subproblems ?? []) {
    const id = row.thread_id as string
    const current = out.get(id) ?? { ...EMPTY_SUMMARY }
    const text = (row.text as string | undefined)?.trim()
    if (text) current.open_subproblems.push(text)
    out.set(id, current)
  }

  for (const row of pending ?? []) {
    const id = row.thread_id as string
    const current = out.get(id) ?? { ...EMPTY_SUMMARY }
    current.pending_entailed_c_count += 1
    out.set(id, current)
  }

  return out
}

export type ThreadResearchListCounts = {
  pending_entailed_c_count: number
  open_subproblems_count: number
  working_conjectures_count: number
}

const EMPTY_LIST_COUNTS: ThreadResearchListCounts = {
  pending_entailed_c_count: 0,
  open_subproblems_count: 0,
  working_conjectures_count: 0,
}

/** Batch counts for thread list cards — no claim/subproblem text. */
export async function loadThreadResearchListCounts(
  supabase: SupabaseClient,
  userId: string,
  threadIds: string[]
): Promise<Map<string, ThreadResearchListCounts>> {
  const out = new Map<string, ThreadResearchListCounts>()
  if (!isThreadsResearchModelEnabled() || threadIds.length === 0) {
    return out
  }

  const uniqueIds = [...new Set(threadIds)]
  for (const id of uniqueIds) out.set(id, { ...EMPTY_LIST_COUNTS })

  const [{ data: pending }, { data: subproblems }, { data: conjectures }] =
    await Promise.all([
      supabase
        .from('thread_entailed_claims')
        .select('thread_id')
        .eq('user_id', userId)
        .in('thread_id', uniqueIds)
        .eq('status', 'pending'),
      supabase
        .from('thread_subproblems')
        .select('thread_id')
        .eq('user_id', userId)
        .in('thread_id', uniqueIds)
        .is('closed_at', null),
      supabase
        .from('thread_working_conjectures')
        .select('thread_id')
        .eq('user_id', userId)
        .in('thread_id', uniqueIds),
    ])

  for (const row of pending ?? []) {
    const id = row.thread_id as string
    const current = out.get(id) ?? { ...EMPTY_LIST_COUNTS }
    current.pending_entailed_c_count += 1
    out.set(id, current)
  }

  for (const row of subproblems ?? []) {
    const id = row.thread_id as string
    const current = out.get(id) ?? { ...EMPTY_LIST_COUNTS }
    current.open_subproblems_count += 1
    out.set(id, current)
  }

  for (const row of conjectures ?? []) {
    const id = row.thread_id as string
    const current = out.get(id) ?? { ...EMPTY_LIST_COUNTS }
    current.working_conjectures_count += 1
    out.set(id, current)
  }

  return out
}

export async function loadThreadResearchSummary(
  supabase: SupabaseClient,
  userId: string,
  threadId: string
): Promise<ThreadResearchSummary> {
  const map = await loadThreadResearchSummaries(supabase, userId, [threadId])
  return map.get(threadId) ?? { ...EMPTY_SUMMARY }
}
