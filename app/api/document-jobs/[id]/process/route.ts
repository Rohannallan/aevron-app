import { NextResponse } from 'next/server'
import { processDocumentJobBatch } from '@/lib/document-jobs'
import { createClient } from '@/lib/supabase/server'

export const maxDuration = 60

type RouteContext = {
  params: Promise<{ id: string }>
}

export async function POST(_: Request, context: RouteContext) {
  const { id } = await context.params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: job, error } = await supabase
    .from('document_jobs')
    .select('id, status, error_message')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle()

  if (error) {
    console.error('[document-jobs] process auth check failed:', error)
    return NextResponse.json({ error: 'Failed to load document job' }, { status: 500 })
  }

  if (!job) {
    return NextResponse.json({ error: 'Document job not found' }, { status: 404 })
  }

  if (job.status === 'failed') {
    return NextResponse.json(
      { error: job.error_message ?? 'Document processing failed' },
      { status: 409 }
    )
  }

  if (job.status === 'ready_for_review') {
    return NextResponse.json({
      processed: 0,
      complete: true,
      chunksCompleted: 0,
      totalChunks: 0,
      candidatesCount: 0,
    })
  }

  const result = await processDocumentJobBatch(id)
  return NextResponse.json(result)
}
