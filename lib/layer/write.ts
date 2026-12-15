import type { SupabaseClient } from '@supabase/supabase-js'
import { mintFormIdea, resolveCaptureEntityMentions } from '@/lib/capture/mint-form-idea'
import { resolveGateForRouteIntent } from '@/lib/capture/resolve-confirm-gate'
import { LayerInputError } from '@/lib/layer/types'

/** A note from a host, not a document upload. */
export const LAYER_CAPTURE_MAX = 20_000

export type LayerSavedCapture = {
  id: string
  text: string
}

/**
 * File a capture for this account and start the same pipeline as the capture bar.
 * Connections are made afterwards by Aevron. The thinker model is not overwritten.
 */
export async function saveLayerCapture(
  supabase: SupabaseClient,
  userId: string,
  raw: string
): Promise<LayerSavedCapture> {
  const text = raw.trim()
  if (!text) throw new LayerInputError('Write something first.')
  if (text.length > LAYER_CAPTURE_MAX) {
    throw new LayerInputError(`A capture can be at most ${LAYER_CAPTURE_MAX} characters.`)
  }

  const resolved = await resolveCaptureEntityMentions(supabase, userId, text, [])
  if ('error' in resolved) throw new LayerInputError(resolved.error)

  const gate = await resolveGateForRouteIntent({
    text: resolved.rawContent,
    routeIntent: 'capture',
  })

  const minted = await mintFormIdea({
    supabase,
    userId,
    rawContent: resolved.rawContent,
    entityMentions: resolved.entityMentions,
    source: 'capture',
    schedulePipeline: 'after',
    outputAgentGate: gate,
  })
  if (!minted.ok) throw new LayerInputError(minted.error)
  return { id: minted.ideaId, text: minted.rawContent }
}
