import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  ThreadEntailedClaimView,
  ThreadClosedItemView,
  ThreadSubproblemView,
  ThreadWorkingConjectureView,
} from '@/lib/threads/types'

export async function loadThreadInquiryState(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
}): Promise<{
  pending_entailed_claims: ThreadEntailedClaimView[]
  working_conjectures: ThreadWorkingConjectureView[]
  subproblems: ThreadSubproblemView[]
  closed_items: ThreadClosedItemView[]
  pinned_conjecture_id: string | null
}> {
  const { supabase, userId, threadId } = args

  const [
    { data: pending },
    { data: conjectures },
    { data: subproblems },
    { data: closedItems },
    { data: thread },
  ] =
    await Promise.all([
      supabase
        .from('thread_entailed_claims')
        .select(
          'id, claim_text, premise_idea_ids, falsifier, reasoning, status, created_at'
        )
        .eq('thread_id', threadId)
        .eq('user_id', userId)
        .eq('status', 'pending')
        .order('created_at', { ascending: false }),
      supabase
        .from('thread_working_conjectures')
        .select(
          'id, claim_text, premise_idea_ids, falsifier, pinned, kept_at, entailed_claim_id'
        )
        .eq('thread_id', threadId)
        .eq('user_id', userId)
        .order('kept_at', { ascending: false }),
      supabase
        .from('thread_subproblems')
        .select('id, text, capture_ids, created_at')
        .eq('thread_id', threadId)
        .eq('user_id', userId)
        .is('closed_at', null)
        .order('created_at', { ascending: false }),
      supabase
        .from('thread_closed_items')
        .select('id, text, closed_by_capture_id, closed_by_claim_id, created_at')
        .eq('thread_id', threadId)
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(20),
      supabase
        .from('threads')
        .select('pinned_conjecture_id')
        .eq('id', threadId)
        .eq('user_id', userId)
        .maybeSingle(),
    ])

  return {
    pending_entailed_claims: (pending ?? []).map((row) => ({
      id: row.id as string,
      claim_text: row.claim_text as string,
      premise_idea_ids: (row.premise_idea_ids as string[]) ?? [],
      falsifier: (row.falsifier as string | null) ?? null,
      reasoning: (row.reasoning as string | null) ?? null,
      status: row.status as ThreadEntailedClaimView['status'],
      created_at: row.created_at as string,
    })),
    working_conjectures: (conjectures ?? []).map((row) => ({
      id: row.id as string,
      claim_text: row.claim_text as string,
      premise_idea_ids: (row.premise_idea_ids as string[]) ?? [],
      falsifier: (row.falsifier as string | null) ?? null,
      pinned: row.pinned === true,
      kept_at: row.kept_at as string,
      entailed_claim_id: (row.entailed_claim_id as string | null) ?? null,
    })),
    subproblems: (subproblems ?? []).map((row) => ({
      id: row.id as string,
      text: row.text as string,
      capture_ids: (row.capture_ids as string[]) ?? [],
      created_at: row.created_at as string,
    })),
    closed_items: (closedItems ?? []).map((row) => ({
      id: row.id as string,
      text: row.text as string,
      closed_by_capture_id: (row.closed_by_capture_id as string | null) ?? null,
      closed_by_claim_id: (row.closed_by_claim_id as string | null) ?? null,
      created_at: row.created_at as string,
    })),
    pinned_conjecture_id:
      (thread?.pinned_conjecture_id as string | null) ?? null,
  }
}
