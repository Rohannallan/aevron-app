import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import {
  acceptSilenceSynthesisProposal,
  clearPendingSilenceProposal,
  type PendingSilenceProposal,
} from '@/lib/threads/silence-synthesis'
import { maybeHandoffAccompanyingMessage } from '@/lib/capture/explorer-handoff'

export const dynamic = 'force-dynamic'

function readPending(
  state: unknown
): PendingSilenceProposal | null {
  if (!state || typeof state !== 'object') return null
  const raw = (state as { pending_silence_proposal?: unknown })
    .pending_silence_proposal
  if (!raw || typeof raw !== 'object') return null
  const p = raw as Record<string, unknown>
  if (
    typeof p.thread_id !== 'string' ||
    typeof p.thread_title !== 'string' ||
    typeof p.contribution_text !== 'string' ||
    typeof p.live_question !== 'string' ||
    typeof p.proposed_at_turn !== 'number'
  ) {
    return null
  }
  return {
    thread_id: p.thread_id,
    thread_title: p.thread_title,
    live_question: p.live_question,
    contribution_text: p.contribution_text,
    proposed_at_turn: p.proposed_at_turn,
    similarity: typeof p.similarity === 'number' ? p.similarity : 0,
  }
}

/**
 * Silence-synthesis proposal for an Explorer session.
 * Same poll/POST shape as capture-side GET/POST /api/ideas/[ideaId]/thread.
 */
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

  const { data: session } = await supabase
    .from('exploration_sessions')
    .select('id, state')
    .eq('id', sessionId)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .maybeSingle()

  if (!session) {
    return NextResponse.json({ error: 'Session not found' }, { status: 404 })
  }

  const proposal = readPending(session.state)
  return NextResponse.json({
    proposal: proposal
      ? {
          thread_id: proposal.thread_id,
          thread_title: proposal.thread_title,
          proposed_at_turn: proposal.proposed_at_turn,
          live_question: proposal.live_question,
          similarity: proposal.similarity,
        }
      : null,
  })
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: sessionId } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let body: { action?: string; accompanyingMessage?: string }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const action = body.action
  if (action !== 'accept' && action !== 'dismiss') {
    return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
  }

  const { data: session } = await supabase
    .from('exploration_sessions')
    .select('id, state')
    .eq('id', sessionId)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .maybeSingle()

  if (!session) {
    return NextResponse.json({ error: 'Session not found' }, { status: 404 })
  }

  const proposal = readPending(session.state)
  if (!proposal) {
    return NextResponse.json(
      { ok: false, error: 'No pending proposal' },
      { status: 409 }
    )
  }

  if (action === 'dismiss') {
    await clearPendingSilenceProposal(supabase, sessionId)
    console.log(
      `[threads/silence] dismissed_ui session=${sessionId} thread=${proposal.thread_id}`
    )
    return NextResponse.json({ ok: true, action: 'dismiss' })
  }

  const service = createServiceClient()
  const result = await acceptSilenceSynthesisProposal({
    supabase,
    serviceClient: service,
    userId: user.id,
    proposal,
    accompanyingMessage: body.accompanyingMessage,
  })

  if (!result.ok) {
    console.error(
      `[threads/silence] accept_ui_failed session=${sessionId} error=${result.error}`
    )
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: 500 }
    )
  }

  await clearPendingSilenceProposal(supabase, sessionId)

  const explorerSessionId = await maybeHandoffAccompanyingMessage({
    supabase,
    userId: user.id,
    ideaId: result.ideaId,
    accompanyingMessage: result.accompanyingMessage,
    scheduleTurn: 'waitUntil',
  })

  console.log(
    `[threads/silence] accept_ui_ok session=${sessionId} idea=${result.ideaId} thread=${proposal.thread_id}`
  )
  return NextResponse.json({
    ok: true,
    action: 'accept',
    ideaId: result.ideaId,
    sessionId: explorerSessionId ?? null,
    threadId: proposal.thread_id,
    threadTitle: proposal.thread_title,
  })
}
