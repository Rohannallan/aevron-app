import { waitUntil } from '@vercel/functions'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { runExplorerExtractionJobs } from '@/lib/exploration/extraction-jobs'

export const maxDuration = 300

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: session, error: sessionError } = await supabase
    .from('exploration_sessions')
    .select('id')
    .eq('id', id)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .maybeSingle()
  if (sessionError) return NextResponse.json({ error: 'Unable to retry completion' }, { status: 503 })
  if (!session) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  const { data: retried, error } = await supabase.rpc('retry_explorer_extraction', {
    p_session_id: id,
  })
  if (error?.code === '42501') return NextResponse.json({ error: 'Not found' }, { status: 404 })
  if (error) return NextResponse.json({ error: 'Unable to retry completion' }, { status: 503 })
  if (!retried) return NextResponse.json({ error: 'Completion is not eligible for retry' }, { status: 409 })

  waitUntil(runExplorerExtractionJobs({ sessionId: id, limit: 1 }).catch(() => {
    console.error('[explorer-extraction] retry dispatch failed; scheduler will retry')
  }))
  return NextResponse.json({ status: 'queued' }, { status: 202 })
}
