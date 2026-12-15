import type { SupabaseClient } from '@supabase/supabase-js'
import { logBehavioralEvent } from '@/lib/behavioral-events'
import type {
  ExplorationSession,
  SessionEntryType,
  StaticContextBlock,
} from '@/app/agents/explorer-types'
import {
  buildFreeStaticContext,
  buildStaticContext,
  serializeStaticContext,
} from '@/app/agents/explorer-context'
import { initSessionState } from '@/app/agents/explorer-state'
import {
  buildExplorerSystemPrompt,
  deriveOpenerTurnPlan,
  parseStateDelta,
} from '@/app/agents/explorer'
import { getAnthropic } from '@/lib/anthropic/client'
import { fetchDisplayName } from '@/lib/user/display-name'
import { loadWorldClockForUser } from '@/lib/world-clock'
import { fetchSessionsForThreadMerge } from '@/lib/data/fetch-exploration-threads'
import { buildPriorExplorationContext } from '@/lib/data/fetch-prior-exploration-context'
import { resolveThreadMerge } from '@/lib/exploration/threads'
import { buildAmbientExplorerContext } from '@/lib/exploration/universal-context/router'
import { assignSessionToProject } from '@/lib/exploration/project-assignment'
import type { SessionPersistDecision } from '@/lib/capture/persist-decision'

export type CreateExplorationSessionInput = {
  supabase: SupabaseClient
  userId: string
  entryAngle: string
  entryType: SessionEntryType
  ideaId?: string | null
  previousSessionId?: string | null
  projectId?: string | null
  autoStart?: boolean
  persistDecision?: SessionPersistDecision | null
  /** Capture handoff: always insert a new session, never resume/merge. */
  skipThreadMerge?: boolean
}

export type CreateExplorationSessionResult =
  | {
      ok: true
      sessionId: string
      resumed: true
    }
  | {
      ok: true
      sessionId: string
      resumed: false
      session: ExplorationSession
      staticContext: StaticContextBlock
    }
  | { ok: false; error: string; status: number }

async function generateAutoOpener(
  session: ExplorationSession,
  staticContext: StaticContextBlock,
  supabase: SupabaseClient,
  firstName: string
): Promise<void> {
  try {
    const serializedStatic = serializeStaticContext(staticContext)
    const nameInstruction =
      firstName !== 'there'
        ? `\n\nTHINKER'S NAME: ${firstName}. Use their name once in your opening message — naturally, not as a greeting formula. Do not use it on subsequent turns.`
        : ''
    const openerPlan = deriveOpenerTurnPlan()
    const worldClock = await loadWorldClockForUser(supabase, session.user_id)
    const systemPrompt =
      buildExplorerSystemPrompt(session, serializedStatic, openerPlan, null, worldClock) +
      nameInstruction

    const hasPriorOutputs = staticContext.prior_agent_outputs.length > 0
    const openerPrompt = hasPriorOutputs
      ? `Open the exploration. Reference what the agents already found on this idea. Start from where they left off — do not re-introduce the idea from scratch.`
      : `Open the exploration. Reference the idea content and any connected ideas.`

    const message = await getAnthropic().messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: openerPlan.max_tokens,
      system: systemPrompt,
      messages: [{ role: 'user', content: openerPrompt }],
    })

    const rawText = message.content
      .filter((b) => b.type === 'text')
      .map((b) => (b as { type: 'text'; text: string }).text)
      .join('')

    const { cleanText } = parseStateDelta(rawText)

    await supabase.from('session_messages').insert({
      session_id: session.id,
      user_id: session.user_id,
      role: 'assistant',
      content: cleanText,
      turn_number: 1,
      retrieved_idea_ids: [],
      search_ran: false,
      search_query: null,
      search_results: null,
      state_delta: null,
    })

    await supabase
      .from('exploration_sessions')
      .update({
        turn_count: 1,
        last_message_preview:
          cleanText.length > 140 ? `${cleanText.slice(0, 139)}…` : cleanText.trim(),
      })
      .eq('id', session.id)
  } catch (error) {
    console.error('[create-session] generateAutoOpener failed:', error)
  }
}

/**
 * A Just-capture leave keeps the session row so this snapshot can be reused.
 * Only an unopened session counts — a live conversation is a newer context.
 */
async function findReusableExplorerSnapshot(
  supabase: SupabaseClient,
  userId: string,
  ideaId: string
): Promise<string | null> {
  const { data, error } = await supabase
    .from('exploration_sessions')
    .select('id')
    .eq('user_id', userId)
    .eq('idea_id', ideaId)
    .eq('status', 'active')
    .eq('turn_count', 0)
    .is('deleted_at', null)
    .not('static_context', 'is', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) {
    console.error('[create-session] reusable snapshot lookup failed:', error.message)
    return null
  }
  return (data?.id as string | undefined) ?? null
}

/** Shared Explorer session insert. Used by POST /api/exploration/sessions and capture handoff. */
export async function createExplorationSession(
  input: CreateExplorationSessionInput
): Promise<CreateExplorationSessionResult> {
  const {
    supabase,
    userId,
    autoStart = false,
    persistDecision = null,
    skipThreadMerge = false,
    projectId = null,
  } = input

  const entryAngle = input.entryAngle.trim()
  if (!entryAngle) {
    return { ok: false, error: 'entry_angle is required', status: 400 }
  }
  if (
    input.entryType !== 'angle' &&
    input.entryType !== 'question' &&
    input.entryType !== 'free'
  ) {
    return { ok: false, error: 'entry_type must be angle, question, or free', status: 400 }
  }

  const isFree = input.entryType === 'free'
  const ideaId =
    input.ideaId != null && typeof input.ideaId === 'string' && input.ideaId.trim()
      ? input.ideaId.trim()
      : null

  if (!isFree && !ideaId) {
    return { ok: false, error: 'idea_id is required', status: 400 }
  }

  const previousSessionIdFromBody = input.previousSessionId ?? null

  let previousSessionId = previousSessionIdFromBody
  let sessionEntryAngle = entryAngle
  let sessionIdeaId = ideaId

  if (!skipThreadMerge) {
    const mergeSessions = await fetchSessionsForThreadMerge(supabase, userId)
    const merge = resolveThreadMerge(entryAngle, ideaId, mergeSessions, {
      forceContinuation: Boolean(previousSessionIdFromBody),
      previousSessionId: previousSessionIdFromBody,
    })

    if (merge.action === 'open') {
      return { ok: true, sessionId: merge.sessionId, resumed: true }
    }

    previousSessionId =
      merge.action === 'continue' ? merge.previousSessionId : previousSessionIdFromBody
    sessionEntryAngle = merge.action === 'continue' ? merge.entryAngle : entryAngle
    sessionIdeaId = merge.action === 'continue' ? merge.ideaId : ideaId
  }

  if (!skipThreadMerge && !previousSessionId && sessionIdeaId) {
    const reusableId = await findReusableExplorerSnapshot(supabase, userId, sessionIdeaId)
    if (reusableId) {
      return { ok: true, sessionId: reusableId, resumed: true }
    }
  }

  let previousSessionSummary: string | null = null
  if (previousSessionId) {
    previousSessionSummary = await buildPriorExplorationContext(
      supabase,
      previousSessionId,
      userId
    )
  } else if (isFree) {
    const { data: userSession } = await supabase
      .from('user_sessions')
      .select('last_visited_at')
      .eq('user_id', userId)
      .maybeSingle()
    previousSessionSummary = await buildAmbientExplorerContext(
      supabase,
      userId,
      userSession?.last_visited_at ?? null
    )
  }

  let staticContext: StaticContextBlock
  try {
    if (isFree) {
      staticContext = await buildFreeStaticContext(
        userId,
        sessionEntryAngle,
        supabase,
        previousSessionSummary
      )
    } else {
      const { data: idea } = await supabase
        .from('ideas')
        .select('id')
        .eq('id', sessionIdeaId!)
        .eq('user_id', userId)
        .single()

      if (!idea) {
        return { ok: false, error: 'Idea not found', status: 404 }
      }

      staticContext = await buildStaticContext(
        userId,
        sessionIdeaId!,
        supabase,
        previousSessionSummary
      )
    }
  } catch (error) {
    console.error('[create-session] buildStaticContext failed:', error)
    return { ok: false, error: 'Internal server error', status: 500 }
  }

  const state = initSessionState()

  const preview =
    sessionEntryAngle.length > 140
      ? `${sessionEntryAngle.slice(0, 139)}…`
      : sessionEntryAngle

  const insertRow: Record<string, unknown> = {
    user_id: userId,
    idea_id: sessionIdeaId,
    entry_angle: sessionEntryAngle,
    entry_type: input.entryType,
    status: 'active',
    state,
    static_context: staticContext,
    turn_count: 0,
    last_message_preview: preview,
  }
  if (persistDecision) {
    insertRow.persist_decision = persistDecision
  }

  const { data: session, error } = await supabase
    .from('exploration_sessions')
    .insert(insertRow)
    .select()
    .single()

  if (error || !session) {
    console.error('[create-session] insert failed:', error)
    return { ok: false, error: 'Internal server error', status: 500 }
  }

  try {
    let inheritProjectId = projectId
    if (!inheritProjectId && previousSessionId) {
      const { data: previousSession } = await supabase
        .from('exploration_sessions')
        .select('project_id')
        .eq('id', previousSessionId)
        .eq('user_id', userId)
        .maybeSingle()
      inheritProjectId = (previousSession?.project_id as string | null) ?? null
    }

    await assignSessionToProject({
      supabase,
      userId,
      sessionId: session.id,
      entryAngle: sessionEntryAngle,
      ideaId: sessionIdeaId,
      explicitProjectId: inheritProjectId,
    })
  } catch (assignError) {
    console.error('[create-session] project assignment failed:', assignError)
  }

  void logBehavioralEvent(supabase, {
    eventType: 'started_session',
    ideaId: sessionIdeaId ?? undefined,
    sessionId: session.id,
    metadata: {
      entry_angle: sessionEntryAngle,
      entry_type: input.entryType,
      continued_from: previousSessionId ?? undefined,
    },
  })

  const typedSession = session as ExplorationSession

  if (autoStart === true) {
    const firstName = await fetchDisplayName(supabase, userId)
    await generateAutoOpener(typedSession, staticContext, supabase, firstName)
  }

  return {
    ok: true,
    sessionId: session.id as string,
    resumed: false,
    session: typedSession,
    staticContext,
  }
}
