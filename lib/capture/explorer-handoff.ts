import type { SupabaseClient } from '@supabase/supabase-js'
import { waitUntil } from '@vercel/functions'
import { after } from 'next/server'
import { runExplorerTurn } from '@/app/agents/explorer'
import type { ExplorationSession } from '@/app/agents/explorer-types'
import {
  createExplorationSession,
  type CreateExplorationSessionResult,
} from '@/lib/exploration/create-session'
import {
  explorerEntryTypeForReply,
  type SessionPersistDecision,
} from '@/lib/capture/persist-decision'

export async function consumeExplorerTurnStream(
  stream: ReadableStream<Uint8Array>
): Promise<void> {
  const reader = stream.getReader()
  try {
    while (true) {
      const { done } = await reader.read()
      if (done) break
    }
  } finally {
    reader.releaseLock()
  }
}

export async function stampSessionTurnPersistDecision(
  supabase: SupabaseClient,
  sessionId: string,
  persistDecision: SessionPersistDecision
): Promise<void> {
  const { error } = await supabase
    .from('session_messages')
    .update({ persist_decision: persistDecision })
    .eq('session_id', sessionId)
    .eq('role', 'user')
    .eq('turn_number', 1)
  if (error) {
    console.error('[explorer-handoff] persist_decision stamp failed:', error.message)
  }
}

export async function runExplorerReplyTurn(args: {
  session: ExplorationSession
  content: string
  supabase: SupabaseClient
  persistDecision?: SessionPersistDecision | null
  /** Test-only checkpoint-2 wait override. Production never sets this. */
  tier1WaitMs?: number
}): Promise<ReadableStream<Uint8Array>> {
  const { data: userSession } = await args.supabase
    .from('user_sessions')
    .select('last_visited_at')
    .eq('user_id', args.session.user_id)
    .maybeSingle()

  // Mint+reply (and accompanying-message after mint): session.idea_id is the
  // idea minted in this same request. Reply-only handoff leaves it null —
  // do not pass mintedIdeaId, so Explorer skips the Tier 1 wait.
  const mintedIdeaId = args.session.idea_id ?? undefined

  return runExplorerTurn(args.session, args.content, args.supabase, {
    sinceLastVisit: userSession?.last_visited_at ?? null,
    turnAction: 'normal',
    mintedIdeaId,
    tier1WaitMs: args.tier1WaitMs,
  })
}

export type CaptureExplorerHandoffInput = {
  supabase: SupabaseClient
  userId: string
  content: string
  ideaId?: string | null
  persistDecision: SessionPersistDecision
  /** `after` for server actions, `waitUntil` for route handlers, `await` to block. */
  scheduleTurn?: 'after' | 'waitUntil' | 'await' | 'none'
  /** Test-only checkpoint-2 wait override. Production never sets this. */
  tier1WaitMs?: number
}

export type CaptureExplorerHandoffResult =
  | { ok: true; sessionId: string; resumed: boolean }
  | { ok: false; error: string }

async function persistReplyTurn(
  supabase: SupabaseClient,
  session: ExplorationSession,
  content: string,
  persistDecision: SessionPersistDecision,
  tier1WaitMs?: number
): Promise<void> {
  const stream = await runExplorerReplyTurn({
    session,
    content,
    supabase,
    persistDecision,
    tier1WaitMs,
  })
  await consumeExplorerTurnStream(stream)
  await stampSessionTurnPersistDecision(supabase, session.id, persistDecision)
}

/**
 * Create an Explorer session for a capture-originated reply and run the first turn.
 * Never sets auto_start — the thinker's typed content is the first real turn.
 */
export async function handoffCaptureToExplorer(
  input: CaptureExplorerHandoffInput
): Promise<CaptureExplorerHandoffResult> {
  const {
    supabase,
    userId,
    content,
    ideaId = null,
    persistDecision,
    scheduleTurn = 'after',
    tier1WaitMs,
  } = input

  const trimmed = content.trim()
  if (!trimmed) return { ok: false, error: 'content is required' }

  const hasIdea = Boolean(ideaId)
  const created = await createExplorationSession({
    supabase,
    userId,
    entryAngle: trimmed,
    entryType: explorerEntryTypeForReply(trimmed, hasIdea),
    ideaId,
    autoStart: false,
    persistDecision,
    skipThreadMerge: true,
  })

  if (!created.ok) {
    return { ok: false, error: created.error }
  }

  if (created.resumed) {
    return { ok: true, sessionId: created.sessionId, resumed: true }
  }

  const schedule = async (work: () => Promise<void>) => {
    if (scheduleTurn === 'after') {
      after(async () => {
        await work()
      })
    } else if (scheduleTurn === 'waitUntil') {
      waitUntil(work())
    } else if (scheduleTurn === 'await') {
      await work()
    }
  }

  await schedule(() =>
    persistReplyTurn(supabase, created.session, trimmed, persistDecision, tier1WaitMs)
  )

  return { ok: true, sessionId: created.sessionId, resumed: false }
}

/** Phase 1c: after always-mint, optionally start a live Explorer turn on the minted idea. */
export async function maybeHandoffAccompanyingMessage(args: {
  supabase: SupabaseClient
  userId: string
  ideaId: string
  accompanyingMessage?: string | null
  scheduleTurn?: CaptureExplorerHandoffInput['scheduleTurn']
}): Promise<string | undefined> {
  const message = args.accompanyingMessage?.trim()
  if (!message) return undefined

  const handoff = await handoffCaptureToExplorer({
    supabase: args.supabase,
    userId: args.userId,
    content: message,
    ideaId: args.ideaId,
    persistDecision: 'reply_only',
    scheduleTurn: args.scheduleTurn ?? 'waitUntil',
  })
  if (!handoff.ok) {
    console.error('[explorer-handoff] accompanying message failed:', handoff.error)
    return undefined
  }
  return handoff.sessionId
}

export type { CreateExplorationSessionResult }
