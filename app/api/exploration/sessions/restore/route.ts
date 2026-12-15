/**
 * Restore soft-deleted exploration sessions (clear deleted_at).
 * Mirrors restoreIdea — does not recreate or mutate related graph rows.
 */

import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { restoreSessions } from '@/lib/exploration/session-lifecycle'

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

    const result = await restoreSessions(supabase, user.id, sessionIds)
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }

    revalidatePath('/exploration')
    revalidatePath('/deleted')

    return NextResponse.json({ ok: true, restored_count: result.count })
  } catch (error) {
    console.error('[api/exploration/sessions/restore] failed:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
