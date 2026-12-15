import type { SupabaseClient } from '@supabase/supabase-js'
import { mintFormIdea } from '@/lib/capture/mint-form-idea'
import { handoffCaptureToExplorer } from '@/lib/capture/explorer-handoff'
import {
  classifyCaptureContent,
  type CaptureDecision,
  type IdeaPersistDecision,
  type SessionPersistDecision,
} from '@/lib/capture/persist-decision'
import type { CaptureSemanticState } from '@/lib/capture/capture-semantic-classifier'
import type { ResolvedEntityMention } from '@/lib/entities/types'

export type UnifiedCaptureInput = {
  supabase: SupabaseClient
  userId: string
  rawContent: string
  isMarkedAsProject?: boolean
  projectName?: string | null
  entityMentions?: ResolvedEntityMention[]
  /** Defaults to `after` (server-action). Tests/scripts can await the pipeline. */
  schedulePipeline?: 'after' | 'waitUntil' | 'await' | 'none'
  /** Defaults: caller-owned (CaptureBar POSTs /messages after classify). */
  scheduleTurn?: 'after' | 'waitUntil' | 'await' | 'none'
  /** Test-only checkpoint-2 wait override. Production never sets this. */
  tier1WaitMs?: number
}

export type UnifiedCaptureResult =
  | {
      ok: true
      skipped: true
      semanticState: 'skip'
      ideaId?: undefined
      sessionId?: undefined
    }
  | {
      ok: true
      skipped?: false
      semanticState: CaptureSemanticState
      persistDecision: IdeaPersistDecision
      mint: boolean
      reply: boolean
      ideaId?: string
      sessionId?: string
      confidence?: number
      lowConfidence?: boolean
    }
  | { ok: false; error: string }

export async function decideUnifiedCapture(rawContent: string): Promise<CaptureDecision> {
  return classifyCaptureContent(rawContent)
}

function sessionPersistForDecision(
  persistDecision: IdeaPersistDecision
): SessionPersistDecision {
  return persistDecision === 'strengthen_only' ? 'strengthen_only' : 'reply_only'
}

function gateForSemanticState(state: CaptureSemanticState): 'EXPLORER' | 'AUTO_OUTPUT' | 'SILENT' {
  return state
}

/**
 * Unified capture entry: classify, mint (Tier 1), then route by semantic gate.
 */
export async function runUnifiedCapture(
  input: UnifiedCaptureInput
): Promise<UnifiedCaptureResult> {
  const trimmed = input.rawContent.trim()
  if (!trimmed) return { ok: false, error: 'Capture something first.' }

  const decision = await classifyCaptureContent(trimmed)

  if (decision.persistDecision === 'skip' || !decision.semanticState) {
    return { ok: true, skipped: true, semanticState: 'skip' }
  }

  const semanticState = decision.semanticState

  const minted = await mintFormIdea({
    supabase: input.supabase,
    userId: input.userId,
    rawContent: trimmed,
    isMarkedAsProject: input.isMarkedAsProject,
    projectName: input.projectName,
    entityMentions: input.entityMentions,
    schedulePipeline: input.schedulePipeline ?? 'after',
    outputAgentGate: gateForSemanticState(semanticState),
  })
  if (!minted.ok) return { ok: false, error: minted.error }

  const ideaId = minted.ideaId
  let sessionId: string | undefined

  if (semanticState === 'EXPLORER') {
    const handoff = await handoffCaptureToExplorer({
      supabase: input.supabase,
      userId: input.userId,
      content: trimmed,
      ideaId,
      persistDecision: sessionPersistForDecision(decision.persistDecision as IdeaPersistDecision),
      scheduleTurn: input.scheduleTurn ?? 'none',
      tier1WaitMs: input.tier1WaitMs,
    })
    if (!handoff.ok) return { ok: false, error: handoff.error }
    sessionId = handoff.sessionId
  }

  return {
    ok: true,
    semanticState,
    persistDecision: decision.persistDecision as IdeaPersistDecision,
    mint: true,
    reply: semanticState === 'EXPLORER',
    ideaId,
    sessionId,
    confidence: decision.confidence,
    lowConfidence: decision.lowConfidence,
  }
}
