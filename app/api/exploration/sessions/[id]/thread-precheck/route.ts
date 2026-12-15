import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { normalizeSessionState } from '@/app/agents/explorer-engagement'
import { computeThreadRoutingAccuracy } from '@/lib/threads/accuracy'
import type { ThreadClassification } from '@/lib/threads/types'
import type { ThreadProposalRow } from '@/lib/threads/proposals'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: sessionId } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: session, error } = await supabase
    .from('exploration_sessions')
    .select('id, idea_id, user_id, state')
    .eq('id', sessionId)
    .eq('user_id', user.id)
    .maybeSingle()

  if (error || !session) {
    return NextResponse.json({ error: 'Session not found' }, { status: 404 })
  }

  const state = normalizeSessionState(session.state)
  const classification = state.thread_centroid_precheck ?? null
  const ideaId =
    typeof session.idea_id === 'string' && session.idea_id ? session.idea_id : null

  const accuracy = await computeThreadRoutingAccuracy(supabase, user.id)

  return NextResponse.json({
    proposal: classificationToProposal(classification, ideaId ?? sessionId, user.id),
    ideaId,
    defaultAccept: {
      enabled: accuracy.defaultAcceptEnabled,
      accuracy: accuracy.accuracy,
      sampleSize: accuracy.sampleSize,
      gate: accuracy.gate,
      reason: accuracy.reason,
    },
  })
}

function classificationToProposal(
  classification: ThreadClassification | null,
  ideaId: string,
  userId: string
): ThreadProposalRow | null {
  if (!classification) return null
  const proposed = classification.proposed
  const proposedId = proposed?.thread_id ?? null
  return {
    idea_id: ideaId,
    user_id: userId,
    state: classification.state,
    proposed_thread_id: proposedId,
    proposed_title: classification.proposedTitle,
    candidates: classification.candidates,
    second_best_thread_id: classification.secondBest?.thread_id ?? null,
    status: 'pending',
    layer1_score: proposed?.layer1_score ?? null,
    layer2_score: proposed?.layer2_score ?? null,
    combined_score: proposed?.combined_score ?? null,
    created_at: new Date().toISOString(),
    resolved_at: null,
    outcome: null,
    first_attempt_correct: null,
    classifier_proposed_thread_id: proposedId,
  }
}
