import { createClient } from '@/lib/supabase/server'
import { parseNotification } from '@/lib/notifications/types'
import { NextResponse } from 'next/server'

export async function GET() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ notifications: [] })

  const { data, error } = await supabase
    .from('notifications')
    .select(
      'id, idea_id, development_id, thread_id, session_id, type, message, payload, is_read, created_at'
    )
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
    .limit(20)

  if (error) {
    console.error('[api/notifications] GET failed:', error.message)
    return NextResponse.json({ notifications: [] }, { status: 500 })
  }

  const notifications = (data ?? [])
    .map((row) => parseNotification(row as Record<string, unknown>))
    .filter((row): row is NonNullable<typeof row> => row != null)

  return NextResponse.json({ notifications })
}
