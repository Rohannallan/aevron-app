'use server'

import { createClient } from '@/lib/supabase/server'
import {
  LAYER_ACTIVE_TOKEN_CAP,
  generateLayerToken,
  hashLayerToken,
  normalizeLayerLabel,
} from '@/lib/layer/token'

export type LayerTokenSummary = {
  id: string
  label: string
  created_at: string
  last_used_at: string | null
  revoked_at: string | null
}

async function requireUser() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return { supabase, user }
}

export async function listLayerTokensAction(): Promise<
  { ok: true; tokens: LayerTokenSummary[] } | { ok: false; error: string }
> {
  const { supabase, user } = await requireUser()
  if (!user) return { ok: false, error: 'Not authenticated' }
  const { data, error } = await supabase
    .from('layer_tokens')
    .select('id, label, created_at, last_used_at, revoked_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false })
  if (error) return { ok: false, error: 'Could not load access tokens.' }
  return { ok: true, tokens: (data ?? []) as LayerTokenSummary[] }
}

export async function createLayerTokenAction(
  label: string
): Promise<{ ok: true; token: string; id: string; label: string } | { ok: false; error: string }> {
  const { supabase, user } = await requireUser()
  if (!user) return { ok: false, error: 'Not authenticated' }

  const { count, error: countError } = await supabase
    .from('layer_tokens')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', user.id)
    .is('revoked_at', null)
  if (countError) return { ok: false, error: 'Could not create a token.' }
  if ((count ?? 0) >= LAYER_ACTIVE_TOKEN_CAP) {
    return { ok: false, error: `You can keep ${LAYER_ACTIVE_TOKEN_CAP} live tokens. Revoke one first.` }
  }

  const token = generateLayerToken()
  const name = normalizeLayerLabel(label)
  const { data, error } = await supabase
    .from('layer_tokens')
    .insert({ user_id: user.id, token_hash: hashLayerToken(token), label: name })
    .select('id, label')
    .single()
  if (error || !data) return { ok: false, error: 'Could not create a token.' }
  return { ok: true, token, id: data.id as string, label: data.label as string }
}

export async function revokeLayerTokenAction(
  id: string
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { supabase, user } = await requireUser()
  if (!user) return { ok: false, error: 'Not authenticated' }
  if (typeof id !== 'string' || id.trim().length === 0) {
    return { ok: false, error: 'Missing token.' }
  }
  const { data, error } = await supabase
    .from('layer_tokens')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', user.id)
    .is('revoked_at', null)
    .select('id')
  if (error) return { ok: false, error: 'Could not revoke the token.' }
  if (!data || data.length === 0) return { ok: false, error: 'That token is already revoked.' }
  return { ok: true }
}
