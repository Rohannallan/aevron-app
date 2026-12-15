import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { classifyCaptureForThreads } from '@/lib/threads/classify'
import { parseEmbedding } from '@/lib/threads/math'

/**
 * Read-only batch thread suggestions for unthreaded ideas.
 * Writes still go through PATCH { action: 'add' } / confirmThreadAssignment.
 */
export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let body: { ideaIds?: unknown }
  try {
    body = (await request.json()) as { ideaIds?: unknown }
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const ideaIds = Array.isArray(body.ideaIds)
    ? body.ideaIds.filter((id): id is string => typeof id === 'string').slice(0, 50)
    : []
  if (!ideaIds.length) {
    return NextResponse.json({ error: 'ideaIds required' }, { status: 400 })
  }

  const { data: ideas, error } = await supabase
    .from('ideas')
    .select('id, raw_content, embedding')
    .eq('user_id', user.id)
    .in('id', ideaIds)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  const byId = new Map(
    (ideas ?? []).map((row) => [
      row.id as string,
      {
        raw_content: (row.raw_content as string) ?? '',
        embedding: parseEmbedding(row.embedding),
      },
    ])
  )

  const suggestions = await Promise.all(
    ideaIds.map(async (ideaId) => {
      const idea = byId.get(ideaId)
      if (!idea) {
        return {
          ideaId,
          state: 'missing' as const,
          proposedThreadId: null,
          proposedTitle: null,
          hasEmbedding: false,
          candidates: [] as Array<{ thread_id: string; title: string }>,
        }
      }
      if (!idea.embedding?.length) {
        return {
          ideaId,
          state: 'no_embedding' as const,
          proposedThreadId: null,
          proposedTitle: null,
          hasEmbedding: false,
          candidates: [] as Array<{ thread_id: string; title: string }>,
        }
      }
      const classification = await classifyCaptureForThreads(
        supabase,
        user.id,
        idea.raw_content,
        idea.embedding
      )
      return {
        ideaId,
        state: classification.state,
        proposedThreadId: classification.proposed?.thread_id ?? null,
        proposedTitle: classification.proposedTitle,
        hasEmbedding: true,
        candidates: classification.candidates.map((c) => ({
          thread_id: c.thread_id,
          title: c.title,
        })),
      }
    })
  )

  return NextResponse.json({ suggestions })
}
