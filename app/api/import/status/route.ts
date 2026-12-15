import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import { formatImportDbError } from '@/lib/import/db-errors'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const sessionId = searchParams.get('session_id')?.trim()

    if (!sessionId) {
      return NextResponse.json({ error: 'session_id query parameter is required' }, { status: 400 })
    }

    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const { data: session, error: sessionError } = await supabase
      .from('import_sessions')
      .select('status, ideas_extracted, cognitive_map_updated, error_message, content_truncated')
      .eq('id', sessionId)
      .eq('user_id', user.id)
      .maybeSingle()

    if (sessionError) {
      console.error('[import/status] query failed:', sessionError)
      return NextResponse.json(
        {
          error: formatImportDbError(sessionError),
          code: sessionError.code ?? null,
        },
        { status: 503 }
      )
    }

    if (!session) {
      return NextResponse.json({ error: 'Import session not found' }, { status: 404 })
    }

    if (session.status === 'failed') {
      return NextResponse.json({
        status: 'failed',
        error: session.error_message ?? 'Import failed',
        contentTruncated: Boolean(session.content_truncated),
      })
    }

    if (session.status !== 'complete') {
      return NextResponse.json({
        status: session.status,
        contentTruncated: Boolean(session.content_truncated),
      })
    }

    const { data: candidates, error: candidatesError } = await supabase
      .from('imported_idea_candidates')
      .select(
        'id, raw_content, source_context, evidence_refs, suggested_agent_type, potential_bucket, scoring_rationale, status'
      )
      .eq('import_session_id', sessionId)
      .eq('user_id', user.id)
      .order('potential_bucket', { ascending: true })

    if (candidatesError) {
      console.error('[import/status] candidates query failed:', candidatesError)
      return NextResponse.json({ error: candidatesError.message }, { status: 500 })
    }

    return NextResponse.json({
      status: 'complete',
      ideas_extracted: session.ideas_extracted,
      cognitive_map_updated: session.cognitive_map_updated,
      contentTruncated: Boolean(session.content_truncated),
      candidates: candidates ?? [],
    })
  } catch (err) {
    console.error('[import/status] unhandled error:', err)
    return NextResponse.json({ error: 'Status check failed unexpectedly' }, { status: 500 })
  }
}
