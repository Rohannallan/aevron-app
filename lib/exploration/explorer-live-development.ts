import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  ExtractionOutput,
  SessionGroundingOutcome,
} from '@/app/agents/explorer-types'
import { looksLikeCopyableArtifact } from '@/lib/exploration/copy-artifact'
import {
  ARTIFACT_GENERATION_AGENTS,
  formatExplorerSessionContext,
  generateMatchedAgentDevelopment,
  type MatchedAgentDevelopmentPayload,
} from '@/lib/exploration/matched-agent-generation'
import { loadOutputAgentGate, writeOutputAgentGate } from '@/lib/capture/output-agent-gate'
import { scheduleCaptureOrchestrate } from '@/lib/agents/capture-orchestrate'
import {
  buildOrchestrateCaptureMetaFromSession,
  buildSessionContextFromMessages,
  type SessionMessageForOrchestrate,
} from '@/lib/capture/session-orchestrate-context'
import {
  hasAgentOutput,
  IDEA_AGENT_STATUS_COLUMNS,
} from '@/lib/ideas/agent-output-status'

/**
 * Agents whose 3d discipline means this turn called for a real artifact,
 * not a strict-check or a short conversational reply. Validator fires
 * discipline for evidence-checking — that is not a development.
 */
const ARTIFACT_MATCHING_AGENTS = ARTIFACT_GENERATION_AGENTS

const PLACEHOLDER_THESIS = new Set(['', 'session completed.', 'session completed'])

type SessionMessageRow = SessionMessageForOrchestrate

export type ExplorerLiveWriteReason =
  | 'wrote'
  | 'no_idea'
  | 'reply_only'
  | 'race_not_won'
  | 'not_deliverable'
  | 'not_substantial'
  | 'already_wrote_session'
  | 'session_gated'
  | 'orchestrate_scheduled'
  | 'error'

export type ExplorerLiveWriteResult = {
  wrote: boolean
  reason: ExplorerLiveWriteReason
  developmentId?: string
  versionNumber?: number
  matchingAgent?: string
  generationMs?: number
  inputTokens?: number | null
  outputTokens?: number | null
  estimatedUsd?: number | null
}

export type ExplorerLiveModeOutput = {
  source: 'explorer_live'
  session_id: string
  turn_number: number | null
  origin: 'race_won' | 'session_end'
  matching_agent?: string
  generation_ms?: number
  input_tokens?: number | null
  output_tokens?: number | null
  estimated_usd?: number | null
  agent_output?: Record<string, unknown>
}

export type GenerateMatchedDevelopment = (args: {
  userId: string
  ideaId: string
  matchingAgent: string
  sessionContext: string
}) => Promise<MatchedAgentDevelopmentPayload | null>

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length
}

function isPlaceholderThesis(thesis: string | null | undefined): boolean {
  return PLACEHOLDER_THESIS.has((thesis ?? '').trim().toLowerCase())
}

/** True when 3d assigned an artifact agent and the reply is actually an artifact. */
export function isExplorerLiveDeliverableShaped(
  matchingAgent: string | null | undefined,
  content: string
): boolean {
  if (!matchingAgent || !ARTIFACT_MATCHING_AGENTS.has(matchingAgent)) return false
  const trimmed = content.trim()
  if (!trimmed) return false
  return looksLikeCopyableArtifact(trimmed)
}

function ideaPersistDecisionIsMint(
  ideaPersistDecision: string | null | undefined
): boolean {
  return ideaPersistDecision === 'mint'
}

export function shouldWriteExplorerLiveFromRaceWon(args: {
  ideaId: string | null | undefined
  /** ideas.persist_decision — not exploration_sessions.persist_decision. */
  ideaPersistDecision?: string | null
  groundingOutcome: SessionGroundingOutcome | null | undefined
  matchingAgent: string | null | undefined
  content: string
}): boolean {
  if (!args.ideaId) return false
  if (!ideaPersistDecisionIsMint(args.ideaPersistDecision)) return false
  if (args.groundingOutcome !== 'tier1_caught') return false
  return isExplorerLiveDeliverableShaped(args.matchingAgent, args.content)
}

export function isExplorerLiveSessionEndSubstantial(args: {
  ideaId: string | null | undefined
  /** ideas.persist_decision — not exploration_sessions.persist_decision. */
  ideaPersistDecision?: string | null
  extraction: Pick<
    ExtractionOutput,
    'session_thesis' | 'new_ideas' | 'position_updates' | 'thinker_pattern_notes'
  >
  assistantContents: string[]
}): boolean {
  if (!args.ideaId) return false
  if (!ideaPersistDecisionIsMint(args.ideaPersistDecision)) return false
  if (isPlaceholderThesis(args.extraction.session_thesis)) return false

  const extractionRich =
    args.extraction.new_ideas.length +
      args.extraction.position_updates.length +
      args.extraction.thinker_pattern_notes.length >
    0

  const hasArtifact = args.assistantContents.some((c) => looksLikeCopyableArtifact(c))
  const hasLongReply = args.assistantContents.some((c) => wordCount(c) >= 150)

  return extractionRich || hasArtifact || hasLongReply
}

async function getNextDevelopmentVersionNumber(
  supabase: SupabaseClient,
  ideaId: string
): Promise<number> {
  const { data: rows, error } = await supabase
    .from('developments')
    .select('version_number')
    .eq('idea_id', ideaId)
    .order('version_number', { ascending: false })
    .limit(1)

  if (error) throw error
  return (rows?.[0]?.version_number ?? 0) + 1
}

/** Mint lives on ideas.persist_decision. Session persist_decision cannot be 'mint'. */
async function loadIdeaPersistDecision(
  supabase: SupabaseClient,
  ideaId: string
): Promise<string | null> {
  const { data, error } = await supabase
    .from('ideas')
    .select('persist_decision')
    .eq('id', ideaId)
    .maybeSingle()
  if (error) throw error
  return typeof data?.persist_decision === 'string' ? data.persist_decision : null
}

async function markAllDevelopmentsNotLatest(
  supabase: SupabaseClient,
  ideaId: string
): Promise<void> {
  const { error } = await supabase
    .from('developments')
    .update({ is_latest: false })
    .eq('idea_id', ideaId)
    .eq('is_latest', true)

  if (error) throw error
}

async function latestTriggeredScore(
  supabase: SupabaseClient,
  ideaId: string
): Promise<number | null> {
  const { data } = await supabase
    .from('developments')
    .select('triggered_score')
    .eq('idea_id', ideaId)
    .eq('is_latest', true)
    .maybeSingle()
  const score = data?.triggered_score
  return typeof score === 'number' ? score : null
}

export async function hasExplorerLiveForSession(
  supabase: SupabaseClient,
  ideaId: string,
  sessionId: string
): Promise<boolean> {
  const { data, error } = await supabase
    .from('developments')
    .select('id, mode_output')
    .eq('idea_id', ideaId)
    .eq('triggered_by', 'explorer_live')

  if (error) throw error
  return (data ?? []).some((row) => {
    const output = row.mode_output as ExplorerLiveModeOutput | null
    return output?.session_id === sessionId
  })
}

async function loadSessionUserId(
  supabase: SupabaseClient,
  sessionId: string
): Promise<string | null> {
  const { data, error } = await supabase
    .from('exploration_sessions')
    .select('user_id')
    .eq('id', sessionId)
    .maybeSingle()
  if (error) throw error
  return typeof data?.user_id === 'string' ? data.user_id : null
}

async function loadSessionMessages(
  supabase: SupabaseClient,
  sessionId: string,
  throughTurn?: number
): Promise<SessionMessageRow[]> {
  let query = supabase
    .from('session_messages')
    .select('role, content, turn_number, matching_agent')
    .eq('session_id', sessionId)
    .in('role', ['user', 'assistant'])
    .order('turn_number', { ascending: true })

  if (throughTurn != null) {
    query = query.lte('turn_number', throughTurn)
  }

  const { data, error } = await query
  if (error) throw error
  return (data ?? []).map((row) => ({
    role: typeof row.role === 'string' ? row.role : '',
    content: typeof row.content === 'string' ? row.content : '',
    turn_number: typeof row.turn_number === 'number' ? row.turn_number : null,
    matching_agent: typeof row.matching_agent === 'string' ? row.matching_agent : null,
  }))
}

/** Same insert/version-bump Developer uses. Does not write idea_progressions. */
export async function insertExplorerLiveDevelopment(args: {
  supabase: SupabaseClient
  ideaId: string
  sessionId: string
  turnNumber: number | null
  origin: 'race_won' | 'session_end'
  opening_paragraph: string
  suggested_angles: string
  questions_to_explore: string[]
  development_mode: 'generative' | 'analytical' | 'conceptual'
  matchingAgent?: string
  generationMs?: number
  inputTokens?: number | null
  outputTokens?: number | null
  estimatedUsd?: number | null
  agentOutput?: Record<string, unknown>
}): Promise<{ developmentId: string; versionNumber: number }> {
  const nextVersion = await getNextDevelopmentVersionNumber(args.supabase, args.ideaId)
  const triggeredScore = await latestTriggeredScore(args.supabase, args.ideaId)
  await markAllDevelopmentsNotLatest(args.supabase, args.ideaId)

  const modeOutput: ExplorerLiveModeOutput = {
    source: 'explorer_live',
    session_id: args.sessionId,
    turn_number: args.turnNumber,
    origin: args.origin,
    matching_agent: args.matchingAgent,
    generation_ms: args.generationMs,
    input_tokens: args.inputTokens ?? null,
    output_tokens: args.outputTokens ?? null,
    estimated_usd: args.estimatedUsd ?? null,
    agent_output: args.agentOutput,
  }

  const { data, error } = await args.supabase
    .from('developments')
    .insert({
      idea_id: args.ideaId,
      suggested_angles: args.suggested_angles,
      opening_paragraph: args.opening_paragraph,
      questions_to_explore: args.questions_to_explore,
      development_mode: args.development_mode,
      mode_output: modeOutput,
      generated_at: new Date().toISOString(),
      version_number: nextVersion,
      is_latest: true,
      triggered_score: triggeredScore,
      triggered_by: 'explorer_live',
    })
    .select('id, version_number')
    .single()

  if (error || !data) {
    throw error ?? new Error('explorer_live development insert returned no row')
  }

  return { developmentId: data.id as string, versionNumber: data.version_number as number }
}

async function generateAndInsert(args: {
  supabase: SupabaseClient
  userId: string
  ideaId: string
  sessionId: string
  turnNumber: number | null
  origin: 'race_won' | 'session_end'
  matchingAgent: string
  sessionContext: string
  generate?: GenerateMatchedDevelopment
  sessionThesis?: string | null
}): Promise<ExplorerLiveWriteResult> {
  const generate = args.generate ?? generateMatchedAgentDevelopment
  const payload = await generate({
    userId: args.userId,
    ideaId: args.ideaId,
    matchingAgent: args.matchingAgent,
    sessionContext: args.sessionContext,
  })

  if (!payload) {
    console.error(
      `[explorer-live] matched agent generation returned nothing agent=${args.matchingAgent} idea=${args.ideaId}`
    )
    return { wrote: false, reason: 'error', matchingAgent: args.matchingAgent }
  }

  if (
    args.origin === 'session_end' &&
    (await hasExplorerLiveForSession(args.supabase, args.ideaId, args.sessionId))
  ) {
    return { wrote: false, reason: 'already_wrote_session', matchingAgent: args.matchingAgent }
  }

  const inserted = await insertExplorerLiveDevelopment({
    supabase: args.supabase,
    ideaId: args.ideaId,
    sessionId: args.sessionId,
    turnNumber: args.turnNumber,
    origin: args.origin,
    opening_paragraph: payload.opening_paragraph,
    suggested_angles: payload.suggested_angles,
    questions_to_explore: payload.questions_to_explore,
    development_mode: payload.development_mode,
    matchingAgent: payload.matching_agent,
    generationMs: payload.generation_ms,
    inputTokens: payload.input_tokens,
    outputTokens: payload.output_tokens,
    estimatedUsd: payload.estimated_usd,
    agentOutput: payload.agent_output,
  })

  const thesis = args.sessionThesis?.trim()
  if (thesis) {
    const { error: thesisError } = await args.supabase
      .from('developments')
      .update({ session_thesis: thesis })
      .eq('id', inserted.developmentId)
    if (thesisError) {
      console.error(
        '[explorer-live] session_thesis overlay failed:',
        thesisError.message
      )
    }
  }

  console.log(
    `[explorer-live] ${args.origin} idea=${args.ideaId} session=${args.sessionId} agent=${payload.matching_agent} v=${inserted.versionNumber} generation_ms=${payload.generation_ms} input_tokens=${payload.input_tokens ?? 'n/a'} output_tokens=${payload.output_tokens ?? 'n/a'} estimated_usd=${payload.estimated_usd ?? 'n/a'}`
  )

  return {
    wrote: true,
    reason: 'wrote',
    developmentId: inserted.developmentId,
    versionNumber: inserted.versionNumber,
    matchingAgent: payload.matching_agent,
    generationMs: payload.generation_ms,
    inputTokens: payload.input_tokens,
    outputTokens: payload.output_tokens,
    estimatedUsd: payload.estimated_usd,
  }
}

export async function maybeWriteExplorerLiveFromRaceWon(args: {
  supabase: SupabaseClient
  ideaId: string | null | undefined
  sessionId: string
  turnNumber: number
  groundingOutcome: SessionGroundingOutcome | null | undefined
  matchingAgent: string | null | undefined
  content: string
  generate?: GenerateMatchedDevelopment
}): Promise<ExplorerLiveWriteResult> {
  try {
    if (!args.ideaId) return { wrote: false, reason: 'no_idea' }
    // Capture-initiated Explorer: wait for session end (not race_won).
    const gate = await loadOutputAgentGate(args.supabase, args.ideaId)
    if (gate?.status === 'EXPLORER' || gate?.status === 'session') {
      return { wrote: false, reason: 'session_gated' }
    }
    if (args.groundingOutcome !== 'tier1_caught') {
      return { wrote: false, reason: 'race_not_won' }
    }
    if (!isExplorerLiveDeliverableShaped(args.matchingAgent, args.content)) {
      return { wrote: false, reason: 'not_deliverable' }
    }
    const ideaPersistDecision = await loadIdeaPersistDecision(args.supabase, args.ideaId)
    if (!ideaPersistDecisionIsMint(ideaPersistDecision)) {
      return { wrote: false, reason: 'reply_only' }
    }

    const userId = await loadSessionUserId(args.supabase, args.sessionId)
    if (!userId) return { wrote: false, reason: 'error' }

    const messages = await loadSessionMessages(
      args.supabase,
      args.sessionId,
      args.turnNumber
    )
    const sessionContext = formatExplorerSessionContext(messages)

    return await generateAndInsert({
      supabase: args.supabase,
      userId,
      ideaId: args.ideaId,
      sessionId: args.sessionId,
      turnNumber: args.turnNumber,
      origin: 'race_won',
      matchingAgent: args.matchingAgent as string,
      sessionContext,
      generate: args.generate,
    })
  } catch (error) {
    console.error('[explorer-live] race_won write failed:', error)
    return { wrote: false, reason: 'error' }
  }
}

export async function maybeWriteExplorerLiveFromSessionEnd(args: {
  supabase: SupabaseClient
  ideaId: string | null | undefined
  sessionId: string
  extraction: Pick<
    ExtractionOutput,
    'session_thesis' | 'new_ideas' | 'position_updates' | 'thinker_pattern_notes'
  >
  generate?: GenerateMatchedDevelopment
}): Promise<ExplorerLiveWriteResult> {
  try {
    if (!args.ideaId) return { wrote: false, reason: 'no_idea' }
    const ideaPersistDecision = await loadIdeaPersistDecision(args.supabase, args.ideaId)
    if (!ideaPersistDecisionIsMint(ideaPersistDecision)) {
      return { wrote: false, reason: 'reply_only' }
    }

    const gate = await loadOutputAgentGate(args.supabase, args.ideaId)
    const wasExplorerSession =
      gate?.status === 'EXPLORER' ||
      gate?.status === 'session' ||
      gate?.status === 'hold'

    const messages = await loadSessionMessages(args.supabase, args.sessionId)
    const assistantContents = messages
      .filter((m) => m.role === 'assistant')
      .map((m) => m.content)
      .filter(Boolean)
    const hasAssistantReply = assistantContents.length >= 1

    if (!hasAssistantReply) {
      if (wasExplorerSession) {
        await writeOutputAgentGate(args.supabase, args.ideaId, { status: 'SILENT' })
        console.log(
          `[explorer-live] post-Explorer abandoned (0 assistant replies) idea=${args.ideaId}`
        )
      }
      return { wrote: false, reason: 'not_substantial' }
    }

    const { data: agentStatusRow } = await args.supabase
      .from('ideas')
      .select(IDEA_AGENT_STATUS_COLUMNS)
      .eq('id', args.ideaId)
      .maybeSingle()
    if (hasAgentOutput(agentStatusRow)) {
      console.log(
        `[explorer-live] orchestrate skipped — output agents already completed idea=${args.ideaId}`
      )
      return { wrote: false, reason: 'already_wrote_session' }
    }

    // Any mint idea with a real Explorer conversation → Tier-2 with session transcript.
    await writeOutputAgentGate(args.supabase, args.ideaId, { status: 'AUTO_OUTPUT' })
    console.log(
      `[explorer-live] post-Explorer release AUTO_OUTPUT idea=${args.ideaId} was_capture_explorer=${wasExplorerSession}`
    )

    await schedulePostExplorerOrchestrate(
      args.supabase,
      args.ideaId,
      args.sessionId,
      messages
    )

    return { wrote: false, reason: 'orchestrate_scheduled' }
  } catch (error) {
    console.error('[explorer-live] session_end write failed:', error)
    return { wrote: false, reason: 'error' }
  }
}

async function schedulePostExplorerOrchestrate(
  supabase: SupabaseClient,
  ideaId: string,
  sessionId: string,
  messages: SessionMessageRow[] = []
): Promise<void> {
  const userId = await loadSessionUserId(supabase, sessionId)
  if (!userId) {
    console.warn(`[explorer-live] orchestrate aborted — no userId session=${sessionId}`)
    return
  }

  const { data: idea } = await supabase
    .from('ideas')
    .select('raw_content')
    .eq('id', ideaId)
    .maybeSingle()

  const ideaContent = (idea?.raw_content as string | undefined)?.trim() || ''
  if (!ideaContent) {
    console.warn(`[explorer-live] orchestrate aborted — empty content idea=${ideaId}`)
    return
  }

  const captureMeta = buildOrchestrateCaptureMetaFromSession(messages)
  const sessionContext = buildSessionContextFromMessages(messages)
  console.log(
    `[explorer-live] scheduling post-Explorer orchestrate idea=${ideaId} ` +
      `validation=${captureMeta.requiresValidation} execution=${captureMeta.requiresExecution} ` +
      `recommendation=${captureMeta.requiresRecommendation} analysis=${captureMeta.requiresAnalysis} ` +
      `explanation=${captureMeta.requiresExplanation} session_ctx=${sessionContext ? 'yes' : 'no'}`
  )
  await scheduleCaptureOrchestrate({
    ideaId,
    userId,
    ideaContent,
    captureMeta,
    sessionContext,
    sessionId,
  })
}
