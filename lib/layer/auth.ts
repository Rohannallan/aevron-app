import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { hashLayerToken, isLayerTokenShape } from '@/lib/layer/token'

export type LayerActor =
  | { ok: true; userId: string; supabase: SupabaseClient }
  | { ok: false; status: 401 | 500; error: string }

function presentedToken(request: Request): string | null | 'malformed' {
  const header = request.headers.get('authorization')
  if (header == null) return null
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header)
  if (!match) return 'malformed'
  return match[1]
}

/**
 * Bearer wins when the header is present, including when it is wrong.
 * A bad token does not fall through to the signed-in browser session.
 */
export async function resolveLayerActor(request: Request): Promise<LayerActor> {
  const presented = presentedToken(request)
  if (presented === 'malformed' || (presented != null && !isLayerTokenShape(presented))) {
    return { ok: false, status: 401, error: 'Unauthorized' }
  }
  if (presented != null) return resolveBearer(presented)

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, status: 401, error: 'Unauthorized' }
  return { ok: true, userId: user.id, supabase }
}

async function resolveBearer(token: string): Promise<LayerActor> {
  const service = createServiceClient()
  const hash = hashLayerToken(token)
  const { data, error } = await service
    .from('layer_tokens')
    .select('id, user_id')
    .eq('token_hash', hash)
    .is('revoked_at', null)
    .maybeSingle()
  if (error) {
    console.error('[layer] token lookup failed:', error.message)
    return { ok: false, status: 500, error: 'Could not check the token.' }
  }
  const userId = typeof data?.user_id === 'string' ? data.user_id : ''
  const tokenId = typeof data?.id === 'string' ? data.id : ''
  if (!userId || !tokenId) return { ok: false, status: 401, error: 'Unauthorized' }

  void service
    .from('layer_tokens')
    .update({ last_used_at: new Date().toISOString() })
    .eq('id', tokenId)
    .eq('user_id', userId)
    .then(({ error: touchError }) => {
      if (touchError) console.error('[layer] token touch failed:', touchError.message)
    })

  return { ok: true, userId, supabase: service }
}
