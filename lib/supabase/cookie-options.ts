import type { CookieOptionsWithName } from '@supabase/ssr'

/**
 * Parent-domain scope so auth cookies are readable across aevron.co hosts
 * (aevron.co, www.aevron.co, app.aevron.co). Omit domain on localhost.
 */
export function supabaseCookieOptions(): CookieOptionsWithName {
  const configured = process.env.SUPABASE_COOKIE_DOMAIN?.trim()
  const domain =
    configured ||
    (process.env.NODE_ENV === 'production' ? '.aevron.co' : undefined)

  return {
    path: '/',
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    ...(domain ? { domain } : {}),
  }
}
