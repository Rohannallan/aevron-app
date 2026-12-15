import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { mergeThreads } from '@/lib/threads/manage'

/** Merge source thread into target; source is archived. */
export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let body: { sourceThreadId?: unknown; targetThreadId?: unknown }
  try {
    body = (await request.json()) as {
      sourceThreadId?: unknown
      targetThreadId?: unknown
    }
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  if (
    typeof body.sourceThreadId !== 'string' ||
    typeof body.targetThreadId !== 'string'
  ) {
    return NextResponse.json(
      { error: 'sourceThreadId and targetThreadId required' },
      { status: 400 }
    )
  }

  const result = await mergeThreads({
    supabase,
    userId: user.id,
    sourceThreadId: body.sourceThreadId,
    targetThreadId: body.targetThreadId,
  })

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 })
  }

  return NextResponse.json({ ok: true, targetThreadId: body.targetThreadId })
}
