import { NextResponse } from 'next/server'
import { prepareDocumentJob } from '@/lib/document-jobs'
import { createClient } from '@/lib/supabase/server'

export const maxDuration = 300

export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = (await request.json().catch(() => null)) as {
    storagePath?: string
    fileName?: string
    mimeType?: string
    fileSizeBytes?: number
    instruction?: string
  } | null

  const storagePath = body?.storagePath?.trim()
  const fileName = body?.fileName?.trim()

  if (!storagePath || !fileName) {
    return NextResponse.json({ error: 'Missing storagePath or fileName' }, { status: 400 })
  }

  if (!storagePath.startsWith(`${user.id}/`)) {
    return NextResponse.json({ error: 'Unauthorized storage path' }, { status: 403 })
  }

  const { data: job, error } = await supabase
    .from('document_jobs')
    .insert({
      user_id: user.id,
      storage_path: storagePath,
      file_name: fileName,
      mime_type: body?.mimeType ?? null,
      file_size_bytes: body?.fileSizeBytes ?? null,
      instruction: body?.instruction?.trim() || null,
      status: 'queued',
    })
    .select('id')
    .single()

  if (error || !job) {
    console.error('[document-jobs] create failed:', error)
    return NextResponse.json({ error: 'Failed to start document processing' }, { status: 500 })
  }

  await prepareDocumentJob(job.id)

  return NextResponse.json({ job_id: job.id }, { status: 202 })
}
