import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'

/**
 * Constant-time secret comparison. The length check is plain JS
 * (timingSafeEqual throws on mismatched lengths); only the byte
 * comparison needs to be constant-time.
 */
export function secretsMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a)
  const bufB = Buffer.from(b)
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

/** Trimmed non-empty `CRON_SECRET`, or `null` if unset/blank. */
export function getCronSecret(): string | null {
  const raw = process.env.CRON_SECRET
  if (typeof raw !== 'string') return null
  const t = raw.trim()
  return t.length > 0 ? t : null
}

/**
 * Validates `x-cron-secret` for `/api/agents/*` cron routes.
 * Fails closed if CRON_SECRET is missing or empty — otherwise an empty header
 * would match an empty env value and bypass auth.
 */
export function authorizeCronRequest(request: Request): NextResponse | null {
  const secret = getCronSecret()
  if (!secret) {
    console.error('[cron-auth] CRON_SECRET must be set to a non-empty value')
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const given = request.headers.get('x-cron-secret')?.trim() ?? ''
  if (!secretsMatch(given, secret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  return null
}
