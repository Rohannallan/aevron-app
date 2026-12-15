import { respondWithLayer } from '@/lib/layer/http'
import { readLayer } from '@/lib/layer/read'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params
  return respondWithLayer(request, (supabase, userId) =>
    readLayer(supabase, userId, { kind: 'neighborhood', captureId: id, includeEndpoints: false })
  )
}
