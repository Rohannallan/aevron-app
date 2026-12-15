/** Hosts that serve the marketing site (homepage, etc.). */
const MARKETING_HOSTS = new Set(['aevron.co', 'www.aevron.co'])

/** Host that serves the authenticated product. */
const APP_HOSTS = new Set(['app.aevron.co'])

/** Browser paths owned by the app — not served on marketing hosts in production. */
export const APP_PATH_PREFIXES = [
  '/dashboard',
  '/graph',
  '/synthesis',
  '/archive',
  '/exploration',
  '/onboarding',
  '/settings',
  '/welcome',
  '/login',
  '/signup',
  '/forgot-password',
  '/reset-password',
  '/auth',
  '/ideas',
  '/deleted',
  '/layer',
] as const

export function normalizeHost(host: string): string {
  return host.replace(/:\d+$/, '').toLowerCase()
}

export function isMarketingHost(host: string): boolean {
  return MARKETING_HOSTS.has(normalizeHost(host))
}

export function isAppHost(host: string): boolean {
  return APP_HOSTS.has(normalizeHost(host))
}

/** Only split traffic when the request is on the real aevron.co zone. */
export function shouldEnforceHostSplit(host: string): boolean {
  const h = normalizeHost(host)
  return h === 'aevron.co' || h.endsWith('.aevron.co')
}

export function isAppPath(pathname: string): boolean {
  if (pathname.startsWith('/api/')) return false
  return APP_PATH_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  )
}
