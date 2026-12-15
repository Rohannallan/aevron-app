import { NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'

export async function POST(request: Request) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json().catch(() => null)
  if (body?.confirmation !== 'DELETE PERMANENTLY' || !Array.isArray(body.session_ids) ||
    !body.session_ids.length || body.session_ids.length > 100 || body.session_ids.some((id: unknown) => typeof id !== 'string')) {
    return NextResponse.json({ error: 'Explicit confirmation and session ids are required' }, { status: 400 })
  }
  const { data, error } = await supabase.rpc('permanently_delete_sources', { p_ids: body.session_ids, p_kind: 'session' })
  if (error) return NextResponse.json({ error: 'Permanent deletion failed' }, { status: 500 })
  revalidatePath('/deleted')
  return NextResponse.json({ deleted_count: data })
}
