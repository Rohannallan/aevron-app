import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { reparentChild } from '@/lib/connections/apply-agency'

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
    const childIdeaId = body?.child_idea_id as string | undefined
    const parentIdeaId = body?.parent_idea_id as string | undefined

    if (!childIdeaId || !parentIdeaId) {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    }

    const result = await reparentChild(supabase, user.id, childIdeaId, parentIdeaId)
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status })
    }

    return NextResponse.json({
      status: 'ok',
      action: result.action,
      edge: result.edge,
    })
  } catch (error) {
    console.error('[api/ideas/reparent] POST failed:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
