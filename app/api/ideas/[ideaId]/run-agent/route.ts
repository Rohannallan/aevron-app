import { NextResponse } from 'next/server'
import { waitUntil } from '@vercel/functions'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { trackFireAndForget } from '@/lib/agents/track-fire-and-forget'
import {
  buildSessionContextFromMessages,
  loadLatestSessionMessagesForIdea,
} from '@/lib/capture/session-orchestrate-context'

// Executor runs external search + LLM generation (~90–120s). Without this,
// Vercel terminates waitUntil before the agent finishes.
export const maxDuration = 300
import { runValidator } from '@/app/agents/validator'
import { runAdvisor } from '@/app/agents/advisor'
import { runAnalyst } from '@/app/agents/analyst'
import { runExecutor } from '@/app/agents/executor'
import { runExplainer } from '@/app/agents/explainer'
import { runDeveloper } from '@/app/agents/developer'

const VALID_AGENTS = new Set([
  'validator',
  'advisor',
  'analyst',
  'executor',
  'explainer',
  'developer',
])

export async function POST(
  request: Request,
  { params }: { params: Promise<{ ideaId: string }> }
) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { ideaId } = await params
  const { agent } = await request.json()

  if (!agent || !VALID_AGENTS.has(agent)) {
    return NextResponse.json({ error: 'Invalid agent' }, { status: 400 })
  }

  const { data: idea } = await supabase
    .from('ideas')
    .select('id, user_id, raw_content, output_agent_gate')
    .eq('id', ideaId)
    .eq('user_id', user.id)
    .single()

  if (!idea) {
    return NextResponse.json({ error: 'Idea not found' }, { status: 404 })
  }

  const gateStatus =
    idea.output_agent_gate &&
    typeof idea.output_agent_gate === 'object' &&
    typeof (idea.output_agent_gate as { status?: unknown }).status === 'string'
      ? (idea.output_agent_gate as { status: string }).status
      : null

  if (gateStatus === 'SILENT') {
    const { emitCaptureOrchestratorCorrection } = await import(
      '@/lib/capture/capture-orchestrator-corrections'
    )
    void emitCaptureOrchestratorCorrection({
      user_id: user.id,
      idea_id: ideaId,
      capture_text: (idea.raw_content as string) ?? '',
      model_state: 'SILENT',
      effective_state: 'SILENT',
      confidence: null,
      event_type: 'silent_to_develop',
    })
  }

  const userId = user.id

  async function runAgent(): Promise<void> {
    const serviceClient = createServiceClient()
    const { messages } = await loadLatestSessionMessagesForIdea({
      supabase: serviceClient,
      userId,
      ideaId,
    })
    const sessionContext = buildSessionContextFromMessages(messages)
    const agentOptions = sessionContext ? { sessionContext } : undefined

    switch (agent) {
      case 'validator':
        await runValidator(userId, ideaId, agentOptions)
        break
      case 'advisor':
        await runAdvisor(userId, ideaId, agentOptions)
        break
      case 'analyst':
        await runAnalyst(userId, ideaId, agentOptions)
        break
      case 'executor':
        await runExecutor(userId, ideaId, agentOptions)
        break
      case 'explainer':
        await runExplainer(userId, ideaId, undefined, agentOptions)
        break
      case 'developer':
        await runDeveloper(
          userId,
          ideaId,
          undefined,
          1,
          undefined,
          undefined,
          sessionContext ? { extraContext: sessionContext } : undefined
        )
        break
    }
  }

  waitUntil(trackFireAndForget('run-agent-manual', { userId, ideaId, agent }, runAgent))

  return NextResponse.json({ ok: true, agent, ideaId })
}
