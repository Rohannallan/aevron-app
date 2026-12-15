import type { MetadataRoute } from 'next'
import { absoluteUrl } from '@/lib/seo/site-url'

/** Public URLs we want indexed as separate search results. */
export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date()

  return [
    {
      url: absoluteUrl('/'),
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 1,
    },
    {
      url: absoluteUrl('/login'),
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.9,
    },
    {
      url: absoluteUrl('/signup'),
      lastModified: now,
      changeFrequency: 'monthly',
      priority: 0.85,
    },
    {
      url: absoluteUrl('/dashboard'),
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.8,
    },
  ]
}
