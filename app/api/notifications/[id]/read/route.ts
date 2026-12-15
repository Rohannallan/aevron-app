import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'

export async function PATCH(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 })

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data, error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('id', id)
    .eq('user_id', user.id)
    .eq('is_read', false)
    .select('id')
    .maybeSingle()

  if (error) {
    console.error('[api/notifications] mark read failed:', error.message)
    return NextResponse.json({ error: 'Failed to mark read' }, { status: 500 })
  }

  return NextResponse.json({ ok: true, updated: Boolean(data) })
}
