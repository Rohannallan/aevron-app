import { waitUntil } from '@vercel/functions'
import { NextResponse } from 'next/server'
import type { EndSessionResponse } from '@/app/agents/explorer-types'
import { runExplorerExtractionJobs } from '@/lib/exploration/extraction-jobs'
import { createClient } from '@/lib/supabase/server'
import { insertNotification } from '@/lib/notifications/insert'
import { isExplorerConflictCode } from '@/lib/exploration/explorer-sql-errors'

// Immediate processing is opportunistic; the persisted job and scheduler provide recovery.
export const maxDuration = 300

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: sessionId } = await params

    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { data: session } = await supabase
      .from('exploration_sessions')
      .select('id, user_id, idea_id, status, turn_count, project_id')
      .eq('id', sessionId)
      .eq('user_id', user.id)
      .is('deleted_at', null)
      .single()

    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 })
    }

    if (session.status === 'completed' || session.status === 'abandoned') {
      return NextResponse.json({ error: 'Session already ended' }, { status: 409 })
    }

    const response: EndSessionResponse = {
      session_id: sessionId,
      status: 'ending',
    }

    const { data: updated, error: updateError } = await supabase.rpc('begin_explorer_session_end', {
      p_session_id: sessionId,
    })

    if (updateError) {
      if (isExplorerConflictCode(updateError.code)) {
        return NextResponse.json({ error: updateError.message }, { status: 409 })
      }
      if (updateError.code === '42501') {
        return NextResponse.json({ error: 'Session not found' }, { status: 404 })
      }
      console.error('[api/exploration/sessions] end status update failed:', updateError)
      return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
    }

    // Queue insertion and ending are already committed together, even on repeat requests.
    waitUntil(runExplorerExtractionJobs({ sessionId, limit: 1 }).then(async ({ completed }) => {
      // Preserve the existing request-authenticated, best-effort follow-up.
      // Cookies are never persisted in the durable job or forwarded by cron.
      if (!completed || !session.idea_id || (session.turn_count ?? 0) >= 3) return
      const { data: idea } = await supabase.from('ideas').select('raw_content')
        .eq('id', session.idea_id).eq('user_id', user.id).maybeSingle()
      if (!idea) return
      const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000'
      await fetch(`${siteUrl}/api/emails/re-engagement`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: request.headers.get('cookie') ?? '' },
        body: JSON.stringify({ ideaContent: idea.raw_content, ideaId: session.idea_id, trigger: 'exploration_ended' }),
      })
    }).catch(() => {
      console.error('[explorer-extraction] immediate processing or optional follow-up interrupted')
    }))
    if (!updated) return NextResponse.json(response, { status: 200 })

    waitUntil(insertNotification(supabase, {
      userId: user.id,
      type: 'explorer_session',
      message: 'An Explorer session ended.',
      ideaId: session.idea_id,
      sessionId,
      payload: { turn_count: session.turn_count },
    }).catch(() => { console.error('[explorer-extraction] end notification failed') }))

    waitUntil((async () => {
      // Learning signal: short abandoned Explorer may be over-called EXPLORER.
      if (session.idea_id && (session.turn_count ?? 0) < 3) {
        const { emitCaptureOrchestratorCorrection } = await import(
          '@/lib/capture/capture-orchestrator-corrections'
        )
        const { data: ideaRow } = await supabase
          .from('ideas')
          .select('raw_content, output_agent_gate')
          .eq('id', session.idea_id)
          .maybeSingle()
        const gateStatus =
          ideaRow?.output_agent_gate &&
          typeof ideaRow.output_agent_gate === 'object' &&
          typeof (ideaRow.output_agent_gate as { status?: unknown }).status === 'string'
            ? (ideaRow.output_agent_gate as { status: string }).status
            : null
        if (gateStatus === 'EXPLORER' || gateStatus === 'AUTO_OUTPUT' || gateStatus === 'SILENT') {
          await emitCaptureOrchestratorCorrection({
            user_id: user.id,
            idea_id: session.idea_id,
            capture_text: (ideaRow?.raw_content as string) ?? '',
            model_state: gateStatus,
            effective_state: gateStatus,
            confidence: null,
            event_type: 'explorer_abandoned',
          })
        }
      }
    })().catch(() => { console.error('[explorer-extraction] end feedback failed') }))

    return NextResponse.json(response, { status: 200 })
  } catch (error) {
    console.error('[api/exploration/sessions] end POST failed:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
