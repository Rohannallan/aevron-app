import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: session } = await supabase
    .from('exploration_sessions')
    .select('status, extraction_output, extraction_reviewed_at')
    .eq('id', id)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .single()

  if (!session) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: job, error: jobError } = await supabase
    .from('explorer_extraction_jobs')
    .select('status, attempts, next_attempt_at')
    .eq('session_id', id)
    .eq('user_id', user.id)
    .maybeSingle()
  if (jobError) {
    return NextResponse.json({ error: 'Unable to load completion status' }, { status: 503 })
  }
  const ready = session.status === 'completed' && (!job || job.status === 'completed')

  return NextResponse.json({
    session_status: session.status,
    extraction: ready ? session.extraction_output ?? null : null,
    reviewed_at: session.extraction_reviewed_at ?? null,
    completion_job: job ?? null,
  }, { headers: { 'Cache-Control': 'private, no-store' } })
}
