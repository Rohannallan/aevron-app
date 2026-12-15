import { createClient } from '@/lib/supabase/server'
import { buildInquirySnapshot } from '@/lib/exploration/inquiry-snapshot'

export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const { data, error } = await supabase.from('exploration_sessions')
      .select('state').eq('id', id).eq('user_id', user.id).is('deleted_at', null).maybeSingle()
    if (error) throw error
    if (!data) return Response.json({ error: 'Session not found' }, { status: 404 })
    return Response.json({ snapshot: buildInquirySnapshot(data.state) }, {
      headers: { 'Cache-Control': 'private, no-store' },
    })
  } catch (error) {
    console.error('[exploration/inquiry] snapshot load failed:', error)
    return Response.json({ error: 'Could not load inquiry state' }, { status: 500 })
  }
}
