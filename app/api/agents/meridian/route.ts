import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { runMeridian } from '@/app/agents/meridian'

export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json().catch(() => ({}))
  const ideaId = body.idea_id as string | undefined
  const path = body.path as 'develop' | 'explore' | undefined

  if (!ideaId || (path !== 'develop' && path !== 'explore')) {
    return NextResponse.json(
      { error: 'idea_id and path (develop|explore) are required' },
      { status: 400 }
    )
  }

  const result = await runMeridian(user.id, ideaId, path)
  if (!result.ok) {
    return NextResponse.json({ error: result.error ?? 'Meridian failed' }, { status: 400 })
  }

  return NextResponse.json({ ok: true, path })
}
