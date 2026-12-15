import { resolveLayerActor } from '@/lib/layer/auth'
import { LayerInputError, LayerNotFoundError, type LayerRead } from '@/lib/layer/types'
import type { SupabaseClient } from '@supabase/supabase-js'

export async function respondWithLayer(
  request: Request,
  load: (supabase: SupabaseClient, userId: string) => Promise<LayerRead>
): Promise<Response> {
  const actor = await resolveLayerActor(request)
  if (!actor.ok) {
    return Response.json({ error: actor.error }, { status: actor.status })
  }
  try {
    const body = await load(actor.supabase, actor.userId)
    return Response.json(body)
  } catch (error) {
    if (error instanceof LayerInputError) {
      return Response.json({ error: error.message }, { status: 400 })
    }
    if (error instanceof LayerNotFoundError) {
      return Response.json({ error: error.message }, { status: 404 })
    }
    console.error('[layer]', error)
    return Response.json({ error: 'Could not read Aevron.' }, { status: 500 })
  }
}
