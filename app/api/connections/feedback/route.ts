import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import {
  applyConnectionAgency,
  parseDismissReason,
} from '@/lib/connections/apply-agency'

type FeedbackBody = 'helpful' | 'not_helpful'
type ActionBody = 'helpful' | 'dismiss' | 'restore'

function resolveAction(body: {
  action?: unknown
  feedback?: unknown
}): ActionBody | null {
  if (body.action === 'helpful' || body.action === 'dismiss' || body.action === 'restore') {
    return body.action
  }
  if (body.feedback === 'helpful') return 'helpful'
  if (body.feedback === 'not_helpful') return 'dismiss'
  return null
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json().catch(() => null)
    const edgeId = body?.edge_id as string | undefined
    const action = resolveAction(body ?? {})

    if (!edgeId || !action) {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    }

    void (body?.feedback as FeedbackBody | undefined)

    const reason = parseDismissReason(body?.reason)
    const result = await applyConnectionAgency(supabase, user.id, edgeId, action, {
      reason: action === 'dismiss' ? reason : null,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status })
    }

    return NextResponse.json({
      status: 'ok',
      action: result.action,
      edge: result.edge,
    })
  } catch (error) {
    console.error('[api/connections/feedback] POST failed:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
