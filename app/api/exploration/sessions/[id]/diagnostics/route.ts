import { createClient } from '@/lib/supabase/server'

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
  const { data: session } = await supabase.from('exploration_sessions').select('id')
    .eq('id', id).eq('user_id', user.id).is('deleted_at', null).maybeSingle()
  if (!session) return Response.json({ error: 'Session not found' }, { status: 404 })
  const messageId = new URL(request.url).searchParams.get('messageId')
  if (!messageId || !/^[0-9a-f-]{36}$/i.test(messageId)) return Response.json({ error: 'Invalid message ID' }, { status: 400 })
  const { data, error } = await supabase.from('explorer_turn_diagnostics')
    .select('attempt,metadata,created_at').eq('session_id', id).eq('user_id', user.id)
    .eq('assistant_message_id', messageId).order('attempt', { ascending: false }).limit(10)
  if (error) return Response.json({ error: 'Diagnostics unavailable' }, { status: 503 })
  return Response.json({ diagnostics: data }, { headers: { 'Cache-Control': 'private, no-store' } })
}
