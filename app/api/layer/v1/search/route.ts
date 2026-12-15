import { respondWithLayer } from '@/lib/layer/http'
import { readLayer } from '@/lib/layer/read'
import { LayerInputError } from '@/lib/layer/types'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get('q') ?? ''
  return respondWithLayer(request, (supabase, userId) => {
    if (query.trim().length === 0) throw new LayerInputError('A search query is required')
    return readLayer(supabase, userId, { kind: 'search', query })
  })
}
