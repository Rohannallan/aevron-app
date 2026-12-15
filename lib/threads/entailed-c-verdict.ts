import type { SupabaseClient } from '@supabase/supabase-js'
import {
  connectionPairKey,
  threadEntailedClaimKey,
  withClaimVerdict,
  type ClaimPrior,
} from '@/lib/connections/agency'
import { updateConnectionPriors } from '@/lib/connections/apply-agency'
import type {
  ThreadEntailedClaimView,
  ThreadWorkingConjectureView,
} from '@/lib/threads/types'

type Verdict = 'keep' | 'kill'

export type EntailedClaimVerdictResult =
  | {
      ok: true
      verdict: Verdict
      conjecture?: ThreadWorkingConjectureView
    }
  | { ok: false; error: string }

async function stampConnectionPriors(args: {
  supabase: SupabaseClient
  userId: string
  claim: string
  premiseIds: string[]
  verdict: Verdict
  entailedClaimId: string
}): Promise<void> {
  const keys: ClaimPrior[] = []
  const ids = args.premiseIds.map((id) => id.trim()).filter(Boolean)
  if (ids.length >= 2) {
    keys.push({
      key: connectionPairKey(ids[0]!, ids[1]!),
      claim: args.claim,
      at: new Date().toISOString(),
      source: 'implication',
    })
  }
  keys.push({
    key: threadEntailedClaimKey(args.entailedClaimId),
    claim: args.claim,
    at: new Date().toISOString(),
    source: 'thread_entailed',
    source_id: args.entailedClaimId,
  })

  await updateConnectionPriors(args.supabase, args.userId, (priors) => {
    let next = priors
    for (const prior of keys) {
      next = withClaimVerdict(next, prior, args.verdict)
    }
    return next
  })
}

export async function applyEntailedClaimVerdict(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  entailedClaimId: string
  verdict: Verdict
}): Promise<EntailedClaimVerdictResult> {
  const { supabase, userId, threadId, entailedClaimId, verdict } = args

  const { data: row, error } = await supabase
    .from('thread_entailed_claims')
    .select(
      'id, claim_text, premise_idea_ids, falsifier, reasoning, status, created_at'
    )
    .eq('id', entailedClaimId)
    .eq('thread_id', threadId)
    .eq('user_id', userId)
    .maybeSingle()

  if (error || !row) {
    return { ok: false, error: 'Entailed claim not found' }
  }
  if (row.status !== 'pending') {
    return { ok: false, error: 'Claim already resolved' }
  }

  const resolvedAt = new Date().toISOString()
  const claim = (row.claim_text as string).trim()
  const premiseIds = (row.premise_idea_ids as string[]) ?? []

  if (verdict === 'kill') {
    const { error: updateErr } = await supabase
      .from('thread_entailed_claims')
      .update({ status: 'killed', resolved_at: resolvedAt })
      .eq('id', entailedClaimId)
      .eq('user_id', userId)
      .eq('status', 'pending')

    if (updateErr) {
      return { ok: false, error: updateErr.message }
    }

    await stampConnectionPriors({
      supabase,
      userId,
      claim,
      premiseIds,
      verdict: 'kill',
      entailedClaimId,
    })

    console.log('[thread-entailed-c] killed', { threadId, entailedClaimId })
    return { ok: true, verdict: 'kill' }
  }

  const { error: updateErr } = await supabase
    .from('thread_entailed_claims')
    .update({ status: 'kept', resolved_at: resolvedAt })
    .eq('id', entailedClaimId)
    .eq('user_id', userId)
    .eq('status', 'pending')

  if (updateErr) {
    return { ok: false, error: updateErr.message }
  }

  const { data: conjecture, error: insertErr } = await supabase
    .from('thread_working_conjectures')
    .insert({
      thread_id: threadId,
      user_id: userId,
      entailed_claim_id: entailedClaimId,
      claim_text: claim,
      premise_idea_ids: premiseIds,
      falsifier: (row.falsifier as string | null) ?? null,
      pinned: false,
    })
    .select(
      'id, claim_text, premise_idea_ids, falsifier, pinned, kept_at, entailed_claim_id'
    )
    .single()

  if (insertErr || !conjecture) {
    return { ok: false, error: insertErr?.message ?? 'Could not keep claim' }
  }

  await stampConnectionPriors({
    supabase,
    userId,
    claim,
    premiseIds,
    verdict: 'keep',
    entailedClaimId,
  })

  console.log('[thread-entailed-c] kept', {
    threadId,
    entailedClaimId,
    conjectureId: conjecture.id,
  })

  return {
    ok: true,
    verdict: 'keep',
    conjecture: {
      id: conjecture.id as string,
      claim_text: conjecture.claim_text as string,
      premise_idea_ids: (conjecture.premise_idea_ids as string[]) ?? [],
      falsifier: (conjecture.falsifier as string | null) ?? null,
      pinned: conjecture.pinned === true,
      kept_at: conjecture.kept_at as string,
      entailed_claim_id: (conjecture.entailed_claim_id as string | null) ?? null,
    },
  }
}

export async function pinThreadConjecture(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  conjectureId: string
}): Promise<{ ok: boolean; error?: string }> {
  const { supabase, userId, threadId, conjectureId } = args

  const { data: row, error } = await supabase
    .from('thread_working_conjectures')
    .select('id')
    .eq('id', conjectureId)
    .eq('thread_id', threadId)
    .eq('user_id', userId)
    .maybeSingle()

  if (error || !row) {
    return { ok: false, error: 'Conjecture not found' }
  }

  const { error: clearErr } = await supabase
    .from('thread_working_conjectures')
    .update({ pinned: false })
    .eq('thread_id', threadId)
    .eq('user_id', userId)

  if (clearErr) {
    return { ok: false, error: clearErr.message }
  }

  const { error: pinErr } = await supabase
    .from('thread_working_conjectures')
    .update({ pinned: true })
    .eq('id', conjectureId)
    .eq('user_id', userId)

  if (pinErr) {
    return { ok: false, error: pinErr.message }
  }

  const { error: threadErr } = await supabase
    .from('threads')
    .update({ pinned_conjecture_id: conjectureId })
    .eq('id', threadId)
    .eq('user_id', userId)

  if (threadErr) {
    return { ok: false, error: threadErr.message }
  }

  return { ok: true }
}

export async function unpinThreadConjecture(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
}): Promise<{ ok: boolean; error?: string }> {
  const { supabase, userId, threadId } = args

  const { error: clearErr } = await supabase
    .from('thread_working_conjectures')
    .update({ pinned: false })
    .eq('thread_id', threadId)
    .eq('user_id', userId)

  if (clearErr) {
    return { ok: false, error: clearErr.message }
  }

  const { error: threadErr } = await supabase
    .from('threads')
    .update({ pinned_conjecture_id: null })
    .eq('id', threadId)
    .eq('user_id', userId)

  if (threadErr) {
    return { ok: false, error: threadErr.message }
  }

  return { ok: true }
}
