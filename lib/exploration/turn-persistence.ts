import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  ExplorationSession,
  SessionGroundingOutcome,
  SessionPositionBearingPrecheck,
  SessionState,
  StateDelta,
} from '@/app/agents/explorer-types'
import type { Engagement } from '@/app/agents/explorer-turn-types'
import type { RetrievedIdea } from '@/app/agents/explorer-types'
import type { SearchResult } from '@/app/agents/explorer-types'
import {
  applyEngagementToState,
  applyPostTurnExplorerQuestion,
  applyUserNoChallengeFlag,
  normalizeSessionState,
  applyExplicitReasoningPreference,
} from '@/app/agents/explorer-engagement'
import {
  runCompressionIfDue,
  shouldCompress,
  updateStateFromDelta,
} from '@/app/agents/explorer-state'
import { extractArtifactsFromDeliverable } from '@/lib/exploration/save-deliverable-artifact'
import { ensureSessionHasProject } from '@/lib/exploration/project-assignment'
import { refreshProjectFromSession } from '@/lib/exploration/project-maintenance'
import { sanitizeVisibleExplorerReply, stripInternalState } from '@/lib/exploration/visible-response'
import { loadSessionMessageRange } from '@/lib/exploration/recent-messages'
import {
  mergeSurfacingNudges,
  scanProactiveSurfacing,
} from '@/lib/exploration/proactive-surfacing'
import {
  explorerErrorCode,
  isExplorerConflictCode,
} from '@/lib/exploration/explorer-sql-errors'

export type MessageStreamStatus = 'streaming' | 'partial' | 'complete'

export type TurnPersistenceHandles = {
  userMessageId: string
  assistantMessageId: string
  turnNumber: number
}

/** Insert user + streaming assistant rows before the model runs. */
export async function beginTurnPersistence(
  supabase: SupabaseClient,
  session: ExplorationSession,
  turnNumber: number,
  userContent: string,
  retrievedIdeas: RetrievedIdea[],
  searchOutput: { ran: boolean; query: string | null; results: SearchResult[] }
): Promise<TurnPersistenceHandles> {
  const { data, error } = await supabase.rpc('begin_explorer_turn', {
    p_session_id: session.id,
    p_turn_number: turnNumber,
    p_user_content: userContent,
    p_retrieved_idea_ids: retrievedIdeas.map((idea) => idea.id),
    p_search: searchOutput,
  }).single()
  if (error || !data) throw new Error(error?.message ?? 'Could not reserve the conversation turn')
  const rows = data as { user_message_id: string; assistant_message_id: string }
  return {
    userMessageId: rows.user_message_id,
    assistantMessageId: rows.assistant_message_id,
    turnNumber,
  }
}

type FinalizeTurnParams = {
  supabase: SupabaseClient
  session: ExplorationSession
  handles: TurnPersistenceHandles
  cleanText: string
  delta: StateDelta | null
  updatedTopics: Record<string, number>
  engagement: Engagement | null
  userRequestedNoChallenge: boolean
  streamStatus?: MessageStreamStatus
  entryAngle?: string
  userContent?: string
  retrievedIdeaIds?: string[]
  /** Silence synthesis: set pending proposal, or null to clear (accept/dismiss). */
  pendingSilenceProposal?: import('@/lib/threads/silence-synthesis').PendingSilenceProposal | null
  /** When true, apply pendingSilenceProposal to session state (including explicit clear). */
  silenceProposalStateTouched?: boolean
  /** Phase 4 action-item proposal pending chip — explicit accept/dismiss only. */
  pendingActionItemProposal?: import('@/lib/threads/action-item-proposal').PendingActionItemProposal | null
  actionItemProposalStateTouched?: boolean
  /** Phase 3c-i — race outcome already stamped after checkpoint 2; rewrite at close. */
  groundingOutcome?: SessionGroundingOutcome | null
  positionBearingPrecheck?: SessionPositionBearingPrecheck | null
  /** Phase 4a — 3d matching_agent; durable deliverable-vs-chat signal. */
  matchingAgent?: string | null
  /** When true, compression and thread surfacing run after the HTTP stream closes. */
  deferUnlockedFollowup?: boolean
}

/** Compression and thread surfacing after stream_status is already complete. */
export async function runUnlockedTurnFollowup(params: {
  supabase: SupabaseClient
  session: ExplorationSession
  handles: TurnPersistenceHandles
  userContent: string
  retrievedIdeaIds: string[]
  newState: SessionState
}): Promise<SessionState> {
  const { supabase, session, handles, userContent, retrievedIdeaIds } = params
  let newState = params.newState

  try {
    const allMessages = shouldCompress(handles.turnNumber, newState.compression_turn)
      ? await loadSessionMessageRange(session.id, supabase, 1, handles.turnNumber)
      : []
    newState = await runCompressionIfDue(
      session.id,
      handles.turnNumber,
      newState,
      allMessages
    )
  } catch (error) {
    console.error('[turn-persistence] compression failed:', error)
  }

  try {
    const freshNudges = await scanProactiveSurfacing({
      supabase,
      userId: session.user_id,
      sessionId: session.id,
      projectId: session.project_id,
      ideaId: session.idea_id,
      state: newState,
      message: userContent,
      retrievedIdeaIds,
      turnNumber: handles.turnNumber,
    })
    newState = {
      ...newState,
      pending_surfacing: mergeSurfacingNudges(
        newState.pending_surfacing,
        freshNudges,
        handles.turnNumber
      ),
    }
  } catch (error) {
    console.error('[turn-persistence] surfacing failed:', error)
  }

  const { data: busy } = await supabase
    .from('session_messages')
    .select('id')
    .eq('session_id', session.id)
    .eq('stream_status', 'streaming')
    .limit(1)
  if (busy?.length) return newState

  const { error } = await supabase
    .from('exploration_sessions')
    .update({ state: newState })
    .eq('id', session.id)
    .eq('user_id', session.user_id)
    .eq('turn_count', handles.turnNumber)
  if (error) {
    console.error('[turn-persistence] followup state failed:', error.message)
  }
  return newState
}

/** Finalize assistant content, session state, and turn count after generation. */
export async function finalizeTurnPersistence(params: FinalizeTurnParams): Promise<SessionState> {
  const {
    supabase,
    session,
    handles,
    cleanText,
    delta,
    updatedTopics,
    engagement,
    userRequestedNoChallenge,
    streamStatus = 'complete',
    entryAngle = session.entry_angle,
    userContent = '',
    retrievedIdeaIds = [],
    pendingSilenceProposal,
    silenceProposalStateTouched = false,
    pendingActionItemProposal,
    actionItemProposalStateTouched = false,
    groundingOutcome,
    positionBearingPrecheck,
    matchingAgent,
    deferUnlockedFollowup = false,
  } = params

  const visibleText = sanitizeVisibleExplorerReply(cleanText).trim()

  try {
    let newState: SessionState = {
      ...applyExplicitReasoningPreference(normalizeSessionState(session.state), userContent),
      topics_circled: updatedTopics,
    }

    newState = applyEngagementToState(newState, engagement, handles.turnNumber)
    newState = applyUserNoChallengeFlag(newState, userRequestedNoChallenge)

    if (delta && streamStatus === 'complete') {
      newState = updateStateFromDelta(newState, delta, handles.turnNumber)
    }

    if (silenceProposalStateTouched) {
      newState = {
        ...newState,
        pending_silence_proposal: pendingSilenceProposal ?? null,
      }
    }

    if (actionItemProposalStateTouched) {
      newState = {
        ...newState,
        pending_action_item_proposal: pendingActionItemProposal ?? null,
      }
    }

    if (streamStatus === 'complete' && visibleText) {
      newState = applyPostTurnExplorerQuestion(newState, visibleText)
    }

    // Unlock the turn before compression / thread surfacing. Those jobs can
    // take seconds and must not keep stream_status='streaming', which blocks
    // the next send.
    const committed = await supabase.rpc('finalize_explorer_turn', {
      p_session_id: session.id,
      p_assistant_id: handles.assistantMessageId,
      p_state: newState,
      p_response: {
        content: visibleText,
        state_delta: streamStatus === 'complete' ? delta : null,
        stream_status: streamStatus,
        grounding_outcome: groundingOutcome ?? null,
        position_bearing_precheck: positionBearingPrecheck ?? null,
        matching_agent: matchingAgent ?? null,
      },
    })
    if (committed.error) throw committed.error

    if (streamStatus === 'complete' && !deferUnlockedFollowup) {
      newState = await runUnlockedTurnFollowup({
        supabase,
        session,
        handles,
        userContent,
        retrievedIdeaIds,
        newState,
      })
    }

    let projectId = session.project_id
    if (!projectId && streamStatus === 'complete') {
      projectId = await ensureSessionHasProject(
        supabase,
        session.user_id,
        session.id,
        entryAngle,
        session.idea_id,
        session.project_id
      ).catch((error) => {
        console.error('[turn-persistence] project assignment failed:', error)
        return null
      })
    }

    if (projectId && streamStatus === 'complete') {
      void refreshProjectFromSession(supabase, { ...session, project_id: projectId }, newState).catch(
        (err) => {
          console.error('[turn-persistence] project refresh failed:', err)
        }
      )
    }

    if (streamStatus === 'complete' && visibleText.length > 80) {
      void extractArtifactsFromDeliverable(
        supabase,
        session.id,
        session.user_id,
        session.idea_id,
        visibleText,
        entryAngle
      ).catch((err) => {
        console.error('[turn-persistence] deliverable artifact save failed:', err)
      })
    }
    return newState
  } catch (error) {
    console.error('[turn-persistence] finalize failed:', error)
    if (isExplorerConflictCode(explorerErrorCode(error))) throw error
    // Unexpected failures: try once to leave a recoverable partial. Already-saved
    // attempts no-op inside finalize_explorer_turn and must not be retried as 40001.
    const recovered = await supabase.rpc('finalize_explorer_turn', {
      p_session_id: session.id,
      p_assistant_id: handles.assistantMessageId,
      p_state: normalizeSessionState(session.state),
      p_response: { content: visibleText, state_delta: null, stream_status: 'partial' },
    })
    if (recovered.error) console.error('[turn-persistence] recovery failed:', recovered.error.message)
    throw error
  }
}

/** Save partial assistant output when the client aborts or the stream fails. */
export async function partialTurnPersistence(
  supabase: SupabaseClient,
  session: ExplorationSession,
  handles: TurnPersistenceHandles,
  partialText: string,
  updatedTopics: Record<string, number>
): Promise<void> {
  const trimmed = stripInternalState(partialText)
  await finalizeTurnPersistence({
    supabase,
    session,
    handles,
    cleanText: trimmed,
    delta: null,
    updatedTopics,
    engagement: null,
    userRequestedNoChallenge: false,
    streamStatus: 'partial',
  })
}

/** Legacy path when write-ahead handles are missing — insert both rows at once. */
export async function insertTurnMessagesLegacy(
  supabase: SupabaseClient,
  session: ExplorationSession,
  turnNumber: number,
  userContent: string,
  cleanText: string,
  delta: StateDelta | null,
  retrievedIdeas: RetrievedIdea[],
  searchOutput: { ran: boolean; query: string | null; results: SearchResult[] },
  updatedTopics: Record<string, number>,
  engagement: Engagement | null,
  userRequestedNoChallenge: boolean
): Promise<void> {
  const handles = await beginTurnPersistence(
    supabase,
    session,
    turnNumber,
    userContent,
    retrievedIdeas,
    searchOutput
  )
  if (!handles) return

  await finalizeTurnPersistence({
    supabase,
    session,
    handles,
    cleanText,
    delta,
    updatedTopics,
    engagement,
    userRequestedNoChallenge,
    streamStatus: 'complete',
    userContent,
    retrievedIdeaIds: retrievedIdeas.map((idea) => idea.id),
  })
}
