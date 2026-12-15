/**
 * Soft-delete one or more exploration sessions (set deleted_at).
 * Does NOT hard-delete and does NOT touch session_messages, thread_memberships,
 * or ideas.
 */

import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { softDeleteSessions } from '@/lib/exploration/session-lifecycle'

export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = (await request.json().catch(() => null)) as {
      session_ids?: unknown
    } | null
    const sessionIds = Array.isArray(body?.session_ids)
      ? body!.session_ids.filter((id): id is string => typeof id === 'string')
      : []

    const result = await softDeleteSessions(supabase, user.id, sessionIds)
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }

    revalidatePath('/exploration')
    revalidatePath('/deleted')

    return NextResponse.json({ ok: true, deleted_count: result.count })
  } catch (error) {
    console.error('[api/exploration/sessions/delete] failed:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
