import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { maybeHandoffAccompanyingMessage } from '@/lib/capture/explorer-handoff'
import { fileIdeasOnInquiry } from '@/lib/threads/file-on-inquiry'
import { isThreadsResearchModelEnabled } from '@/lib/threads/research-flags'

export const maxDuration = 60

export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json()
  const { candidate_ids, session_id, accompanyingMessage, thread_id, new_thread_title } = body as {
    candidate_ids: string[]
    session_id: string
    accompanyingMessage?: string
    thread_id?: string | null
    new_thread_title?: string | null
  }

  if (!session_id || !Array.isArray(candidate_ids) || candidate_ids.length === 0) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }

  const { data: candidates } = await supabase
    .from('imported_idea_candidates')
    .select('id, raw_content, evidence_refs')
    .in('id', candidate_ids)
    .eq('user_id', user.id)
    .eq('import_session_id', session_id)
    .eq('status', 'pending')

  if (!candidates?.length) {
    return NextResponse.json({ error: 'No candidates found' }, { status: 404 })
  }

  const ideaIds: string[] = []
  const capturedCandidateIds: string[] = []
  const serviceClient = createServiceClient()

  for (const candidate of candidates) {
    const { data: approvedId, error } = await serviceClient.rpc('approve_evidenced_idea', {
      p_user_id: user.id,
      p_key: `import:${candidate.id}`,
      p_content: candidate.raw_content,
      p_refs: candidate.evidence_refs ?? [],
      p_import_id: session_id,
      p_candidate_id: candidate.id,
      p_gate: 'SILENT',
    })
    if (error) {
      return NextResponse.json(
        {
          error: error.message,
          approved: ideaIds.length,
          idea_ids: ideaIds,
          candidate_ids: capturedCandidateIds,
        },
        { status: 500 }
      )
    }
    if (approvedId) {
      ideaIds.push(approvedId as string)
      capturedCandidateIds.push(candidate.id)
    }
  }

  let filedThreadId: string | null = null
  if (isThreadsResearchModelEnabled() && ideaIds.length) {
    const filed = await fileIdeasOnInquiry({
      supabase,
      userId: user.id,
      ideaIds,
      threadId: thread_id,
      newTitle: new_thread_title,
    })
    if (!filed.ok) {
      return NextResponse.json(
        { error: filed.error ?? 'Ideas were captured but could not be filed on an inquiry', idea_ids: ideaIds },
        { status: 500 }
      )
    }
    filedThreadId = filed.threadId
  }

  const explorerSessionId = ideaIds[0]
    ? await maybeHandoffAccompanyingMessage({
        supabase,
        userId: user.id,
        ideaId: ideaIds[0],
        accompanyingMessage,
        scheduleTurn: 'waitUntil',
      })
    : undefined

  return NextResponse.json({
    approved: ideaIds.length,
    thread_id: filedThreadId,
    idea_ids: ideaIds,
    candidate_ids: capturedCandidateIds,
    sessionId: explorerSessionId ?? null,
  })
}
