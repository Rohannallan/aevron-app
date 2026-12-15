import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { applyClaimVerdict } from '@/lib/claims/apply-verdict'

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
    const action = body?.action
    const source = body?.source
    const claim = typeof body?.claim === 'string' ? body.claim : ''
    const ideaIds = Array.isArray(body?.idea_ids)
      ? body.idea_ids.filter((id: unknown): id is string => typeof id === 'string')
      : []
    const synthesisId =
      typeof body?.synthesis_id === 'string' ? body.synthesis_id : null

    if (action !== 'keep' && action !== 'kill') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    }
    if (source !== 'implication' && source !== 'synthesis') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    }

    const result = await applyClaimVerdict(supabase, user.id, {
      action,
      source,
      claim,
      ideaIds,
      synthesisId,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status })
    }

    return NextResponse.json({
      status: 'ok',
      action: result.action,
      keys: result.keys,
    })
  } catch (error) {
    console.error('[api/claims/verdict] POST failed:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
