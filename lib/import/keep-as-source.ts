import type { SupabaseClient } from '@supabase/supabase-js'
import { extractExpressionSampleText } from '@/lib/extract-expression-sample'
import { fileIdeasOnInquiry } from '@/lib/threads/file-on-inquiry'
import { isThreadsResearchModelEnabled } from '@/lib/threads/research-flags'

const MAX_SOURCE_CHARS = 80_000

export type KeepAsSourceResult =
  | { ok: true; ideaId: string; threadId: string | null; truncated: boolean }
  | { ok: false; error: string; status: number }

/**
 * Import a document as one literature row. No idea split and no agent run.
 */
export async function keepImportAsSource(args: {
  supabase: SupabaseClient
  userId: string
  fileName: string
  bytes: ArrayBuffer
  threadId?: string | null
  newTitle?: string | null
}): Promise<KeepAsSourceResult> {
  const ext = args.fileName.split('.').pop()?.toLowerCase()
  let text = ''
  if (ext === 'txt' || ext === 'md' || ext === 'json') {
    text = new TextDecoder().decode(args.bytes).trim()
    if (!text) return { ok: false, error: 'Could not read this file', status: 400 }
  } else {
    const extracted = await extractExpressionSampleText(args.fileName, args.bytes)
    if (!extracted.ok) return { ok: false, error: extracted.error, status: 400 }
    text = extracted.text
  }
  const truncated = text.length > MAX_SOURCE_CHARS
  const clipped = truncated ? text.slice(0, MAX_SOURCE_CHARS) : text
  const body = truncated
    ? `${clipped}\n\n[Imported source truncated at ${MAX_SOURCE_CHARS} characters.]`
    : clipped

  const { data: session, error: sessionError } = await args.supabase
    .from('import_sessions')
    .insert({
      user_id: args.userId,
      file_name: args.fileName,
      source_type: 'plain_text',
      source_content: body,
      status: 'complete',
    })
    .select('id')
    .single()

  if (sessionError || !session) {
    return { ok: false, error: sessionError?.message ?? 'Could not save the import', status: 500 }
  }

  const { data: idea, error: ideaError } = await args.supabase
    .from('ideas')
    .insert({
      user_id: args.userId,
      raw_content: body,
      status: 'raw',
      persist_decision: 'mint',
      source: 'import',
      import_session_id: session.id,
      output_agent_gate: { status: 'SILENT' },
    })
    .select('id')
    .single()

  if (ideaError || !idea) {
    return { ok: false, error: ideaError?.message ?? 'Could not save the source', status: 500 }
  }

  let threadId: string | null = null
  if (isThreadsResearchModelEnabled()) {
    const filed = await fileIdeasOnInquiry({
      supabase: args.supabase,
      userId: args.userId,
      ideaIds: [idea.id as string],
      threadId: args.threadId,
      newTitle: args.newTitle,
    })
    if (!filed.ok) {
      return { ok: false, error: filed.error ?? 'Could not file the source', status: 500 }
    }
    threadId = filed.threadId
    if (threadId) {
      await args.supabase
        .from('thread_memberships')
        .update({
          capture_role: 'literature',
          evidence_status: 'candidate',
          literature_source: args.fileName.slice(0, 280),
        })
        .eq('thread_id', threadId)
        .eq('user_id', args.userId)
        .eq('idea_id', idea.id)
    }
  }

  return { ok: true, ideaId: idea.id as string, threadId, truncated }
}
