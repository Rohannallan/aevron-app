import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  acceptActionItemProposal,
  clearPendingActionItemProposal,
  type PendingActionItemProposal,
} from '@/lib/threads/action-item-proposal'

export const dynamic = 'force-dynamic'

function readPending(state: unknown): PendingActionItemProposal | null {
  if (!state || typeof state !== 'object') return null
  const raw = (state as { pending_action_item_proposal?: unknown })
    .pending_action_item_proposal
  if (!raw || typeof raw !== 'object') return null
  const p = raw as Record<string, unknown>
  if (
    typeof p.thread_id !== 'string' ||
    typeof p.thread_title !== 'string' ||
    typeof p.content !== 'string' ||
    typeof p.proposed_at_turn !== 'number'
  ) {
    return null
  }
  return {
    thread_id: p.thread_id,
    thread_title: p.thread_title,
    content: p.content,
    proposed_at_turn: p.proposed_at_turn,
    similarity: typeof p.similarity === 'number' ? p.similarity : 0,
  }
}

/**
 * Explorer-proposed action item chip — same poll/POST shape as silence-proposal.
 * Explicit accept/dismiss only. No auto-accept / timeout path.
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
          content: proposal.content,
          proposed_at_turn: proposal.proposed_at_turn,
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

  let body: { action?: string }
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
    await clearPendingActionItemProposal(supabase, sessionId)
    console.log(
      `[threads/action-item-proposal] dismissed_ui session=${sessionId} thread=${proposal.thread_id}`
    )
    return NextResponse.json({ ok: true, action: 'dismiss' })
  }

  const result = await acceptActionItemProposal({
    supabase,
    userId: user.id,
    proposal,
  })

  if (!result.ok) {
    console.error(
      `[threads/action-item-proposal] accept_ui_failed session=${sessionId} error=${result.error}`
    )
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: 500 }
    )
  }

  await clearPendingActionItemProposal(supabase, sessionId)
  console.log(
    `[threads/action-item-proposal] accept_ui_ok session=${sessionId} item=${result.actionItemId} thread=${proposal.thread_id}`
  )
  return NextResponse.json({
    ok: true,
    action: 'accept',
    actionItemId: result.actionItemId,
    threadId: proposal.thread_id,
    threadTitle: proposal.thread_title,
  })
}
