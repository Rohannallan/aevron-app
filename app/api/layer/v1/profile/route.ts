import { respondWithLayer } from '@/lib/layer/http'
import { readLayer } from '@/lib/layer/read'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET(request: Request) {
  return respondWithLayer(request, (supabase, userId) =>
    readLayer(supabase, userId, { kind: 'profile' })
  )
}
