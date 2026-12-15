import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { runMeridian } from '@/app/agents/meridian'

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json(
      { error: 'Unauthorized' }, 
      { status: 401 }
    )
  }

  const body = await request.json()
  const { ideaId, path } = body

  if (!ideaId || !path || 
      !['develop', 'explore'].includes(path)) {
    return NextResponse.json(
      { error: 'ideaId and path (develop|explore) required' },
      { status: 400 }
    )
  }

  console.log('[meridian route] called with:', { ideaId, path, userId: user.id })

  const result = await runMeridian(user.id, ideaId, path)

  console.log('[meridian route] result:', result)

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: 500 }
    )
  }

  return NextResponse.json({ ok: true, path })
}
