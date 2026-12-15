import type { SupabaseClient } from '@supabase/supabase-js'
import { logBehavioralEvent } from '@/lib/behavioral-events'
import {
  connectionPairKey,
  isPairClaimKilled,
  synthesisClaimKey,
  withClaimVerdict,
  type ClaimPrior,
  type ClaimPriorSource,
  type ClaimVerdict,
  type ConnectionPriors,
} from '@/lib/connections/agency'
import { updateConnectionPriors } from '@/lib/connections/apply-agency'
import { truncateAtBoundary } from '@/lib/threads/truncate'

export type ApplyClaimVerdictInput = {
  action: ClaimVerdict
  source: ClaimPriorSource
  claim: string
  ideaIds: string[]
  synthesisId?: string | null
}

export type ApplyClaimVerdictResult =
  | { ok: true; action: ClaimVerdict; keys: string[] }
  | { ok: false; status: number; error: string }

export function claimKeysForVerdict(input: ApplyClaimVerdictInput): string[] {
  const keys: string[] = []
  const ids = input.ideaIds.map((id) => id.trim()).filter(Boolean)
  if (ids.length >= 2) keys.push(connectionPairKey(ids[0]!, ids[1]!))
  if (input.source === 'synthesis' && input.synthesisId?.trim()) {
    keys.push(synthesisClaimKey(input.synthesisId))
  }
  return [...new Set(keys)]
}

export function implicationSurvivesPriors(
  priors: ConnectionPriors,
  premiseAId: string | null | undefined,
  premiseBId: string | null | undefined,
  verdict?: string | null
): boolean {
  if (verdict === 'kill' || verdict === 'keep') return false
  if (!premiseAId || !premiseBId) return true
  const key = connectionPairKey(premiseAId, premiseBId)
  if (isPairClaimKilled(priors, premiseAId, premiseBId)) return false
  return !(priors.accepted_claims ?? []).some((c) => c.key === key)
}

export async function applyClaimVerdict(
  supabase: SupabaseClient,
  userId: string,
  input: ApplyClaimVerdictInput
): Promise<ApplyClaimVerdictResult> {
  const action = input.action
  const claim = input.claim.trim()
  if (action !== 'keep' && action !== 'kill') {
    return { ok: false, status: 400, error: 'Invalid action' }
  }
  if (!claim) {
    return { ok: false, status: 400, error: 'Claim is required' }
  }
  if (input.source !== 'implication' && input.source !== 'synthesis') {
    return { ok: false, status: 400, error: 'Invalid source' }
  }

  const ideaIds = input.ideaIds.map((id) => id.trim()).filter(Boolean)
  const synthesisId = input.synthesisId?.trim() || null
  if (input.source === 'implication' && ideaIds.length < 2) {
    return { ok: false, status: 400, error: 'Implication verdict needs two ideas' }
  }
  if (input.source === 'synthesis' && !synthesisId) {
    return { ok: false, status: 400, error: 'Synthesis id is required' }
  }

  const keys = claimKeysForVerdict({
    action,
    source: input.source,
    claim,
    ideaIds,
    synthesisId,
  })
  if (!keys.length) {
    return { ok: false, status: 400, error: 'No claim key' }
  }

  if (input.source === 'synthesis' && synthesisId) {
    const { data: synthesis, error } = await supabase
      .from('syntheses')
      .select('id, user_id, cluster_idea_ids')
      .eq('id', synthesisId)
      .maybeSingle()
    if (error || !synthesis || synthesis.user_id !== userId) {
      return { ok: false, status: 403, error: 'Forbidden' }
    }
  }

  await updateConnectionPriors(supabase, userId, (priors) => {
    let next = priors
    for (const key of keys) {
      const prior: ClaimPrior = {
        key,
        claim,
        at: new Date().toISOString(),
        source: input.source,
        source_id: synthesisId,
      }
      next = withClaimVerdict(next, prior, action)
    }
    return next
  })

  if (ideaIds.length >= 2) {
    await stampImplicationVerdicts(supabase, userId, ideaIds[0]!, ideaIds[1]!, action)
  }

  if (input.source === 'synthesis' && synthesisId) {
    const surprise = action === 'keep' ? 'yes_new' : 'already_knew'
    const { error: updateError } = await supabase
      .from('syntheses')
      .update({
        surprise_reaction: surprise,
        surprise_given_at: new Date().toISOString(),
      })
      .eq('id', synthesisId)
      .eq('user_id', userId)
    if (updateError) {
      console.error('[claims/verdict] synthesis stamp failed:', updateError.message)
    }
    await logBehavioralEvent(supabase, {
      eventType: action === 'keep' ? 'confirmed_synthesis' : 'rejected_synthesis',
      ideaId: ideaIds[0] ?? null,
      metadata: { synthesis_id: synthesisId, claim_verdict: action },
    })
  }

  if (action === 'keep') {
    await updateLiveQuestion(supabase, userId, ideaIds, claim)
  }

  return { ok: true, action, keys }
}

async function stampImplicationVerdicts(
  supabase: SupabaseClient,
  userId: string,
  ideaA: string,
  ideaB: string,
  verdict: ClaimVerdict
): Promise<void> {
  const pairKey = connectionPairKey(ideaA, ideaB)
  const { data: rows, error } = await supabase
    .from('idea_progressions')
    .select('id, derived_implications')
    .eq('user_id', userId)
    .eq('agent_type', 'implication')
    .order('created_at', { ascending: false })
    .limit(16)

  if (error) {
    console.error('[claims/verdict] implication read failed:', error.message)
    return
  }

  for (const row of rows ?? []) {
    const derived = row.derived_implications
    if (!derived || typeof derived !== 'object') continue
    const payload = derived as { implications?: Array<Record<string, unknown>> }
    const list = Array.isArray(payload.implications) ? payload.implications : []
    let changed = false
    const next = list.map((item) => {
      const a = typeof item.premise_a_id === 'string' ? item.premise_a_id : ''
      const b = typeof item.premise_b_id === 'string' ? item.premise_b_id : ''
      if (!a || !b || connectionPairKey(a, b) !== pairKey) return item
      changed = true
      return { ...item, verdict }
    })
    if (!changed) continue
    const { error: writeError } = await supabase
      .from('idea_progressions')
      .update({ derived_implications: { ...payload, implications: next } })
      .eq('id', row.id)
      .eq('user_id', userId)
    if (writeError) {
      console.error('[claims/verdict] implication stamp failed:', writeError.message)
    }
  }
}

async function updateLiveQuestion(
  supabase: SupabaseClient,
  userId: string,
  ideaIds: string[],
  claim: string
): Promise<void> {
  const live = truncateAtBoundary(claim, 280)
  if (!live) return
  for (const ideaId of ideaIds) {
    const { data } = await supabase
      .from('thread_memberships')
      .select('thread_id')
      .eq('user_id', userId)
      .eq('idea_id', ideaId)
      .maybeSingle()
    if (!data?.thread_id) continue
    const { error } = await supabase
      .from('threads')
      .update({ live_question: live })
      .eq('id', data.thread_id)
      .eq('user_id', userId)
    if (error) {
      console.error('[claims/verdict] live_question update failed:', error.message)
    }
    return
  }
}
