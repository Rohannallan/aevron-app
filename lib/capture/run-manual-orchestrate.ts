import type { SupabaseClient } from '@supabase/supabase-js'
import { scheduleCaptureOrchestrate } from '@/lib/agents/capture-orchestrate'
import { writeOutputAgentGate } from '@/lib/capture/output-agent-gate'
import {
  buildOrchestrateCaptureMetaFromSession,
  buildSessionContextFromMessages,
  loadLatestSessionMessagesForIdea,
} from '@/lib/capture/session-orchestrate-context'

export type ManualOrchestrateResult =
  | { ok: true; scheduled: true; hadSessionContext: boolean }
  | { ok: false; error: string }

/**
 * User-initiated Tier-2 for SILENT / optional EXPLORER ideas.
 * Upgrades gate to AUTO_OUTPUT and schedules orchestrate (with latest session transcript when present).
 */
export async function runManualOrchestrateForIdea(args: {
  supabase: SupabaseClient
  userId: string
  ideaId: string
  sessionId?: string | null
}): Promise<ManualOrchestrateResult> {
  const { data: idea, error: ideaError } = await args.supabase
    .from('ideas')
    .select('id, raw_content, status')
    .eq('id', args.ideaId)
    .eq('user_id', args.userId)
    .maybeSingle()

  if (ideaError) {
    return { ok: false, error: ideaError.message }
  }
  if (!idea) {
    return { ok: false, error: 'Idea not found' }
  }

  const ideaContent = (idea.raw_content as string | undefined)?.trim()
  if (!ideaContent) {
    return { ok: false, error: 'Idea has no content' }
  }

  const status = idea.status as string | undefined
  if (
    status !== 'connected' &&
    status !== 'held' &&
    status !== 'developed' &&
    status !== 'tagged'
  ) {
    return { ok: false, error: 'Idea is not ready for output agents yet' }
  }

  const { sessionId, messages } = await loadLatestSessionMessagesForIdea({
    supabase: args.supabase,
    userId: args.userId,
    ideaId: args.ideaId,
    sessionId: args.sessionId,
  })

  const sessionContext = buildSessionContextFromMessages(messages)
  const captureMeta = buildOrchestrateCaptureMetaFromSession(messages)

  await writeOutputAgentGate(args.supabase, args.ideaId, { status: 'AUTO_OUTPUT' })

  await scheduleCaptureOrchestrate({
    ideaId: args.ideaId,
    userId: args.userId,
    ideaContent,
    captureMeta,
    sessionContext,
    sessionId: sessionId ?? undefined,
  })

  return { ok: true, scheduled: true, hadSessionContext: Boolean(sessionContext) }
}
