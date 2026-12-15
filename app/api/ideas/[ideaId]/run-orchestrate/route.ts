import { waitUntil } from '@vercel/functions'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { trackFireAndForget } from '@/lib/agents/track-fire-and-forget'
import { runManualOrchestrateForIdea } from '@/lib/capture/run-manual-orchestrate'

export const maxDuration = 300

export async function POST(
  request: Request,
  { params }: { params: Promise<{ ideaId: string }> }
) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { ideaId } = await params

  let sessionId: string | undefined
  try {
    const body = (await request.json()) as { sessionId?: unknown }
    if (typeof body?.sessionId === 'string' && body.sessionId.trim()) {
      sessionId = body.sessionId.trim()
    }
  } catch {
    // empty body is fine
  }

  const gateStatus = await (async () => {
    const { data } = await supabase
      .from('ideas')
      .select('output_agent_gate, raw_content')
      .eq('id', ideaId)
      .eq('user_id', user.id)
      .maybeSingle()
    if (!data) return { found: false as const }

    const status =
      data.output_agent_gate &&
      typeof data.output_agent_gate === 'object' &&
      typeof (data.output_agent_gate as { status?: unknown }).status === 'string'
        ? (data.output_agent_gate as { status: string }).status
        : null

    return { found: true as const, gateStatus: status, rawContent: data.raw_content as string }
  })()

  if (!gateStatus.found) {
    return NextResponse.json({ error: 'Idea not found' }, { status: 404 })
  }

  if (gateStatus.gateStatus === 'SILENT') {
    const { emitCaptureOrchestratorCorrection } = await import(
      '@/lib/capture/capture-orchestrator-corrections'
    )
    void emitCaptureOrchestratorCorrection({
      user_id: user.id,
      idea_id: ideaId,
      capture_text: gateStatus.rawContent ?? '',
      model_state: 'SILENT',
      effective_state: 'SILENT',
      confidence: null,
      event_type: 'silent_to_develop',
    })
  }

  const serviceClient = createServiceClient()

  waitUntil(
    trackFireAndForget('run-orchestrate-manual', { userId: user.id, ideaId }, async () => {
      const result = await runManualOrchestrateForIdea({
        supabase: serviceClient,
        userId: user.id,
        ideaId,
        sessionId,
      })
      if (!result.ok) {
        console.error('[api/ideas/run-orchestrate] failed:', ideaId, result.error)
      }
    })
  )

  return NextResponse.json({ ok: true, ideaId, accepted: true })
}
