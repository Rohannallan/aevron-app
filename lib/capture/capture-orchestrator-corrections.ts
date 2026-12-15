/**
 * Capture-flow learning loop — correction events.
 *
 * Offline curation → approved few-shots in the capture-flow orchestrator prompt.
 * Never auto-write into production prompts without review.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { createServiceClient } from '@/lib/supabase/service'

export const CAPTURE_ORCHESTRATOR_CORRECTION_EVENT_TYPES = [
  'silent_to_explorer',
  'silent_to_develop',
  'explorer_abandoned',
  'explorer_stale_downgrade',
  'check_in_choice',
] as const

export type CaptureOrchestratorCorrectionEventType =
  (typeof CAPTURE_ORCHESTRATOR_CORRECTION_EVENT_TYPES)[number]

export type CaptureOrchestratorCorrectionEvent = {
  user_id: string
  idea_id: string
  capture_text: string
  model_state: string | null
  effective_state: string | null
  confidence: number | null
  event_type: CaptureOrchestratorCorrectionEventType
}

/**
 * Persist a correction event. Never throws into the caller path.
 */
export async function emitCaptureOrchestratorCorrection(
  event: CaptureOrchestratorCorrectionEvent,
  supabase?: SupabaseClient
): Promise<void> {
  try {
    const client = supabase ?? createServiceClient()
    const { error } = await client.from('capture_orchestrator_corrections').insert({
      user_id: event.user_id,
      idea_id: event.idea_id || null,
      capture_text: event.capture_text.slice(0, 8000),
      model_state: event.model_state,
      effective_state: event.effective_state,
      confidence: event.confidence,
      event_type: event.event_type,
    })
    if (error) {
      console.warn('[capture-orchestrator-corrections] insert failed:', error.message)
      return
    }
    console.log(
      `[capture-orchestrator-corrections] ${event.event_type} idea=${event.idea_id}`
    )
  } catch (err) {
    console.warn('[capture-orchestrator-corrections] emit failed:', err)
  }
}

/**
 * Curated few-shots for prompt assembly (v1: empty until offline curation fills).
 * Cap at 8–12 when wiring into CLASSIFIER_SYSTEM.
 */
export function loadCaptureOrchestratorFewShots(): Array<{
  text: string
  expected: string
  why: string
}> {
  return []
}
