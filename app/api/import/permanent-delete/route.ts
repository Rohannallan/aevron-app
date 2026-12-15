import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json().catch(() => null)
  if (body?.confirmation !== 'DELETE PERMANENTLY' || typeof body.session_id !== 'string') {
    return NextResponse.json({ error: 'Explicit confirmation and import id are required' }, { status: 400 })
  }
  const { data, error } = await supabase.rpc('permanently_delete_sources', { p_ids: [body.session_id], p_kind: 'import' })
  if (error) return NextResponse.json({ error: 'Permanent deletion failed' }, { status: 500 })
  return NextResponse.json({ deleted_count: data })
}
