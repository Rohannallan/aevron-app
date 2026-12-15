import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import type { StartSessionRequest, StartSessionResponse } from '@/app/agents/explorer-types'
import { createExplorationSession } from '@/lib/exploration/create-session'
import { emitCaptureOrchestratorCorrection } from '@/lib/capture/capture-orchestrator-corrections'
import { parseOutputAgentGate } from '@/lib/capture/output-agent-gate'

export async function POST(request: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = (await request.json()) as StartSessionRequest

    if (!body.entry_angle || typeof body.entry_angle !== 'string' || !body.entry_angle.trim()) {
      return NextResponse.json({ error: 'entry_angle is required' }, { status: 400 })
    }
    if (
      body.entry_type !== 'angle' &&
      body.entry_type !== 'question' &&
      body.entry_type !== 'free'
    ) {
      return NextResponse.json(
        { error: 'entry_type must be angle, question, or free' },
        { status: 400 }
      )
    }

    if (body.idea_id) {
      const { data: ideaRow } = await supabase
        .from('ideas')
        .select('raw_content, output_agent_gate')
        .eq('id', body.idea_id)
        .eq('user_id', user.id)
        .maybeSingle()
      const gate = parseOutputAgentGate(ideaRow?.output_agent_gate)
      if (gate?.status === 'SILENT') {
        void emitCaptureOrchestratorCorrection({
          user_id: user.id,
          idea_id: body.idea_id,
          capture_text: (ideaRow?.raw_content as string) ?? body.entry_angle,
          model_state: 'SILENT',
          effective_state: 'SILENT',
          confidence: null,
          event_type: 'silent_to_explorer',
        })
      }
    }

    const created = await createExplorationSession({
      supabase,
      userId: user.id,
      entryAngle: body.entry_angle,
      entryType: body.entry_type,
      ideaId: body.idea_id,
      previousSessionId: body.previous_session_id,
      projectId: body.project_id,
      autoStart: body.auto_start === true,
    })

    if (!created.ok) {
      return NextResponse.json({ error: created.error }, { status: created.status })
    }

    if (created.resumed) {
      const response: StartSessionResponse = {
        session_id: created.sessionId,
        resumed: true,
      }
      return NextResponse.json(response, { status: 200 })
    }

    const response: StartSessionResponse = {
      session_id: created.sessionId,
      static_context: created.staticContext,
    }

    return NextResponse.json(response, { status: 201 })
  } catch (error) {
    console.error('[api/exploration/sessions] POST failed:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
