import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ ideaId: string }> }
) {
  const { ideaId } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ ok: false, error: 'Not authenticated' }, { status: 401 })
  }

  const { data, error } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .update({ status: 'tagged' })
      .eq('id', ideaId)
      .eq('user_id', user.id)
      .eq('status', 'dormant')
  )
    .select('id')
    .maybeSingle()

  if (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  }

  if (!data) {
    return NextResponse.json(
      { ok: false, error: 'Idea not found or not dormant' },
      { status: 400 }
    )
  }

  return NextResponse.json({ ok: true }, { status: 200 })
}
