'use server'

import { createClient } from '@/lib/supabase/server'
import { resolveCaptureEntityMentions } from '@/lib/capture/mint-form-idea'
import { runUnifiedCapture } from '@/lib/capture/unified-entry'
import type { CaptureSemanticState } from '@/lib/capture/capture-semantic-classifier'
import type { ResolvedEntityMention } from '@/lib/entities/types'

function parseEntityMentions(raw: unknown): ResolvedEntityMention[] {
  if (typeof raw !== 'string' || !raw.trim()) return []
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter(
        (m): m is ResolvedEntityMention =>
          !!m &&
          typeof m === 'object' &&
          typeof (m as ResolvedEntityMention).id === 'string' &&
          typeof (m as ResolvedEntityMention).name === 'string'
      )
      .map((m) => ({
        id: m.id,
        name: m.name,
        entity_type: m.entity_type,
      }))
  } catch {
    return []
  }
}

export type SubmitUnifiedCaptureResult =
  | {
      success: true
      skipped: true
    }
  | {
      success: true
      skipped?: false
      semanticState: CaptureSemanticState
      persistDecision: 'mint' | 'strengthen_only' | 'reply_only'
      mint: boolean
      reply: boolean
      ideaId?: string
      sessionId?: string
      lowConfidence?: boolean
    }
  | { error: string }

/** CaptureBar typed submit — semantic gate routing. Do not use from file/URL/import. */
export async function submitUnifiedCapture(input: {
  rawContent: string
  isMarkedAsProject?: boolean
  projectName?: string | null
  entityMentionsJson?: string | null
}): Promise<SubmitUnifiedCaptureResult> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Session expired, please refresh' }

  const rawFromForm = input.rawContent.trim()
  if (!rawFromForm) return { error: 'Capture something first.' }

  const resolved = await resolveCaptureEntityMentions(
    supabase,
    user.id,
    rawFromForm,
    parseEntityMentions(input.entityMentionsJson)
  )
  if ('error' in resolved) return { error: resolved.error }

  const result = await runUnifiedCapture({
    supabase,
    userId: user.id,
    rawContent: resolved.rawContent,
    isMarkedAsProject: input.isMarkedAsProject === true,
    projectName: input.projectName,
    entityMentions: resolved.entityMentions,
    scheduleTurn: 'none',
  })

  if (!result.ok) return { error: result.error }
  if (result.skipped) return { success: true, skipped: true }

  return {
    success: true,
    semanticState: result.semanticState,
    persistDecision: result.persistDecision,
    mint: result.mint,
    reply: result.reply,
    ideaId: result.ideaId,
    sessionId: result.sessionId,
    lowConfidence: result.lowConfidence,
  }
}
