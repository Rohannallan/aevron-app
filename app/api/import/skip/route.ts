import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'

export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json()
  const { candidate_ids, session_id } = body as {
    candidate_ids: string[]
    session_id: string
  }

  if (!session_id || !Array.isArray(candidate_ids) || candidate_ids.length === 0) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }

  const { error } = await supabase
    .from('imported_idea_candidates')
    .update({ status: 'skipped' })
    .in('id', candidate_ids)
    .eq('user_id', user.id)
    .eq('import_session_id', session_id)
    .eq('status', 'pending')

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ skipped: candidate_ids.length })
}
