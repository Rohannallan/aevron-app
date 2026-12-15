import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: session } = await supabase
    .from('exploration_sessions')
    .select('id, status')
    .eq('id', id)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .maybeSingle()

  if (!session) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (session.status !== 'ending' && session.status !== 'completed') {
    return NextResponse.json({ error: 'Session is not ready for review' }, { status: 409 })
  }

  const now = new Date().toISOString()
  const { error } = await supabase
    .from('exploration_sessions')
    .update({ extraction_reviewed_at: now })
    .eq('id', id)
    .eq('user_id', user.id)
    .is('extraction_reviewed_at', null)

  if (error) {
    console.error('[api/exploration/sessions/review] stamp failed:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }

  return NextResponse.json({ ok: true, reviewed_at: now })
}
