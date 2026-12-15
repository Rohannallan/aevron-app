import { createHash, randomBytes } from 'node:crypto'

export const LAYER_TOKEN_PREFIX = 'aev_'
export const LAYER_ACTIVE_TOKEN_CAP = 8
export const LAYER_DEFAULT_LABEL = 'Access key'

export type LayerTokenRecord = {
  id: string
  user_id: string
  token_hash: string
  revoked_at: string | null
}

/** 32 random bytes, URL-safe. The prefix is how a bearer is recognized. */
export function generateLayerToken(): string {
  return `${LAYER_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`
}

export function isLayerTokenShape(token: string): boolean {
  return /^aev_[A-Za-z0-9_-]{43}$/.test(token)
}

export function hashLayerToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function normalizeLayerLabel(raw: unknown): string {
  const text = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : ''
  const label = text.slice(0, 80).trim()
  return label.length > 0 ? label : LAYER_DEFAULT_LABEL
}

/** Match the presented secret to one live row. A hash is not itself a secret. */
export function matchActiveLayerToken(
  rows: LayerTokenRecord[],
  token: string
): LayerTokenRecord | null {
  if (!isLayerTokenShape(token)) return null
  const hash = hashLayerToken(token)
  return rows.find((row) => row.revoked_at == null && row.token_hash === hash) ?? null
}
