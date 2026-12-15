import { after } from 'next/server'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { formConnection } from '@/lib/connections/apply-agency'
import { runConnector } from '@/app/agents/connector'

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
    const sourceIdeaId = body?.source_idea_id as string | undefined
    const targetIdeaId = body?.target_idea_id as string | undefined

    if (!sourceIdeaId || !targetIdeaId) {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    }

    const result = await formConnection(
      supabase,
      user.id,
      sourceIdeaId,
      targetIdeaId
    )

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status })
    }

    // Score + write insight for the new edge (autonomy still explains)
    after(() => {
      void runConnector(user.id, sourceIdeaId).catch((err) => {
        console.error('[api/connections/form] connector after form:', err)
      })
    })

    return NextResponse.json({
      status: 'ok',
      action: result.action,
      edge: result.edge,
    })
  } catch (error) {
    console.error('[api/connections/form] POST failed:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
