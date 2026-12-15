/** Canonical marketing origin for metadata, sitemap, and robots. */
export function siteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://aevron.co'

  return raw.replace(/\/$/, '')
}

export function absoluteUrl(path: string): string {
  const base = siteUrl()
  if (path.startsWith('http://') || path.startsWith('https://')) return path
  return `${base}${path.startsWith('/') ? path : `/${path}`}`
}
