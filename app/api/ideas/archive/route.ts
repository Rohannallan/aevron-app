import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'

export async function GET() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  }

  const { data, error } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('id, raw_content, themes, status, created_at, updated_at')
      .eq('user_id', user.id)
      .eq('status', 'dormant')
  ).order('updated_at', { ascending: false })

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json(data ?? [], { status: 200 })
}
