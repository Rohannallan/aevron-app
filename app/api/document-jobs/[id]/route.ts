import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'

type RouteContext = {
  params: Promise<{ id: string }>
}

export async function GET(_: Request, context: RouteContext) {
  const { id } = await context.params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: job, error } = await supabase
    .from('document_jobs')
    .select(
      'id, file_name, status, char_count, word_count, total_chunks, chunks_completed, candidates_count, processing_note, error_message, created_at'
    )
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle()

  if (error) {
    console.error('[document-jobs] status failed:', error)
    return NextResponse.json({ error: 'Failed to load document job' }, { status: 500 })
  }

  if (!job) {
    return NextResponse.json({ error: 'Document job not found' }, { status: 404 })
  }

  const { data: candidates, error: candidatesError } = await supabase
    .from('document_job_candidates')
    .select('id, raw_content, dimension_label, potential_bucket, scoring_rationale, chunk_index')
    .eq('job_id', id)
    .eq('user_id', user.id)
    .eq('status', 'pending')
    .order('chunk_index', { ascending: true })
    .order('created_at', { ascending: true })

  if (candidatesError) {
    console.error('[document-jobs] candidates failed:', candidatesError)
    return NextResponse.json({ error: 'Failed to load document candidates' }, { status: 500 })
  }

  return NextResponse.json({ job, candidates: candidates ?? [] })
}
