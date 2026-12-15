/** Canonical app origin (app.aevron.co) for product routes and cross-subdomain links. */
export function appUrl(path = ''): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL ?? 'https://app.aevron.co'
  const base = raw.replace(/\/$/, '')
  if (!path) return base
  if (path.startsWith('http://') || path.startsWith('https://')) return path
  return `${base}${path.startsWith('/') ? path : `/${path}`}`
}
