import type { SupabaseClient } from '@supabase/supabase-js'
import { loadOutputAgentGate, writeOutputAgentGate } from '@/lib/capture/output-agent-gate'
import {
  evaluateStaleExplorerGateState,
  isExplorerGateStatus,
  type StaleExplorerGateState,
} from '@/lib/capture/stale-explorer-gate'

export type ResolveExplorerGateResult = StaleExplorerGateState & {
  gateStatus: string | null
  downgraded: boolean
  activeSessionId: string | null
}

async function sessionHasAssistantReply(
  supabase: SupabaseClient,
  sessionIds: string[]
): Promise<boolean> {
  if (!sessionIds.length) return false

  const { count, error } = await supabase
    .from('session_messages')
    .select('id', { count: 'exact', head: true })
    .in('session_id', sessionIds)
    .eq('role', 'assistant')

  if (error) {
    console.warn('[resolve-explorer-gate] assistant message lookup failed:', error.message)
    return false
  }

  return (count ?? 0) > 0
}

export async function resolveExplorerGateForIdea(args: {
  supabase: SupabaseClient
  userId: string
  ideaId: string
  applyDowngrade?: boolean
}): Promise<ResolveExplorerGateResult> {
  const { data: idea, error: ideaError } = await args.supabase
    .from('ideas')
    .select('id, status, created_at, output_agent_gate')
    .eq('id', args.ideaId)
    .eq('user_id', args.userId)
    .maybeSingle()

  if (ideaError) throw ideaError
  if (!idea) {
    return {
      gateStatus: null,
      downgraded: false,
      activeSessionId: null,
      explorerPending: false,
      shouldDowngradeToSilent: false,
      hasActiveSession: false,
      hasSubstantiveSession: false,
      reason: null,
    }
  }

  const gate = await loadOutputAgentGate(args.supabase, args.ideaId)
  const gateStatus = gate?.status ?? null

  if (!isExplorerGateStatus(gateStatus)) {
    return {
      gateStatus,
      downgraded: false,
      activeSessionId: null,
      explorerPending: false,
      shouldDowngradeToSilent: false,
      hasActiveSession: false,
      hasSubstantiveSession: false,
      reason: null,
    }
  }

  const { data: sessions, error: sessionError } = await args.supabase
    .from('exploration_sessions')
    .select('id, status')
    .eq('idea_id', args.ideaId)
    .eq('user_id', args.userId)
    .is('deleted_at', null)

  if (sessionError) throw sessionError

  const rows = sessions ?? []
  const activeSession = rows.find(
    (row) => row.status === 'active' || row.status === 'ending'
  )
  const hasActiveSession = Boolean(activeSession)
  const terminalSessionIds = rows
    .filter(
      (row) =>
        row.status === 'completed' ||
        row.status === 'abandoned' ||
        row.status === 'ending'
    )
    .map((row) => row.id as string)
  const hasAssistantReplyInSessions = await sessionHasAssistantReply(
    args.supabase,
    terminalSessionIds
  )

  const evaluation = evaluateStaleExplorerGateState({
    gateStatus,
    ideaStatus: idea.status as string,
    createdAt: idea.created_at as string,
    hasActiveSession,
    hasAssistantReplyInSessions,
  })

  let downgraded = false
  let effectiveGateStatus = gateStatus

  if (args.applyDowngrade !== false && evaluation.shouldDowngradeToSilent) {
    await writeOutputAgentGate(args.supabase, args.ideaId, { status: 'SILENT' })
    downgraded = true
    effectiveGateStatus = 'SILENT'

    const { emitCaptureOrchestratorCorrection } = await import(
      '@/lib/capture/capture-orchestrator-corrections'
    )
    const { data: contentRow } = await args.supabase
      .from('ideas')
      .select('raw_content')
      .eq('id', args.ideaId)
      .maybeSingle()

    void emitCaptureOrchestratorCorrection({
      user_id: args.userId,
      idea_id: args.ideaId,
      capture_text: (contentRow?.raw_content as string) ?? '',
      model_state: 'EXPLORER',
      effective_state: 'SILENT',
      confidence: null,
      event_type: 'explorer_stale_downgrade',
    })

    console.log(
      `[resolve-explorer-gate] downgraded EXPLORER→SILENT idea=${args.ideaId} reason=${evaluation.reason}`
    )
  }

  return {
    ...evaluation,
    explorerPending: downgraded ? false : evaluation.explorerPending,
    gateStatus: effectiveGateStatus,
    downgraded,
    activeSessionId: (activeSession?.id as string | undefined) ?? null,
  }
}
