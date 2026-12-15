import { resolveLayerActor } from '@/lib/layer/auth'
import { saveLayerCapture } from '@/lib/layer/write'
import { LayerInputError } from '@/lib/layer/types'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function POST(request: Request) {
  const actor = await resolveLayerActor(request)
  if (!actor.ok) {
    return Response.json({ error: actor.error }, { status: actor.status })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return Response.json({ error: 'Write something first.' }, { status: 400 })
  }
  const text =
    body && typeof body === 'object' && typeof (body as { text?: unknown }).text === 'string'
      ? (body as { text: string }).text
      : ''

  try {
    const saved = await saveLayerCapture(actor.supabase, actor.userId, text)
    return Response.json(saved, { status: 201 })
  } catch (error) {
    if (error instanceof LayerInputError) {
      return Response.json({ error: error.message }, { status: 400 })
    }
    console.error('[layer] save failed', error)
    return Response.json({ error: 'Could not save the capture.' }, { status: 500 })
  }
}
