import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

type SessionMoved = 'yes' | 'no'

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: sessionId } = await params

    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json().catch(() => null)
    const moved = body?.moved as SessionMoved | undefined

    if (moved !== 'yes' && moved !== 'no') {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    }

    const { data: session, error: sessionError } = await supabase
      .from('exploration_sessions')
      .select('id, user_id, status')
      .eq('id', sessionId)
      .single()

    if (sessionError || !session || session.user_id !== user.id) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    // Accept 'ending' as well as 'completed' — /end now returns before
    // extraction finishes, so the yes/no signal would otherwise race.
    if (session.status !== 'completed' && session.status !== 'ending') {
      return NextResponse.json(
        { error: 'Session must be ending or completed before recording moved signal' },
        { status: 400 }
      )
    }

    const { error: updateError } = await supabase
      .from('exploration_sessions')
      .update({
        session_moved: moved,
        session_moved_given_at: new Date().toISOString(),
      })
      .eq('id', sessionId)

    if (updateError) {
      console.error('[api/exploration/sessions/moved] update session:', updateError)
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
    }

    return NextResponse.json({ status: 'ok' })
  } catch (error) {
    console.error('[api/exploration/sessions/moved] POST failed:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
