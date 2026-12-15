import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { setEdgeExcludedFromAgents } from '@/lib/connections/apply-agency'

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
    const excluded = body?.excluded as boolean | undefined

    if (!edgeId || typeof excluded !== 'boolean') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    }

    const result = await setEdgeExcludedFromAgents(supabase, user.id, edgeId, excluded)
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status })
    }

    return NextResponse.json({
      status: 'ok',
      action: result.action,
      edge: result.edge,
    })
  } catch (error) {
    console.error('[api/connections/exclude] POST failed:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
