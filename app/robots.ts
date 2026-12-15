import type { MetadataRoute } from 'next'
import { absoluteUrl } from '@/lib/seo/site-url'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/login', '/signup', '/dashboard'],
      disallow: [
        '/api/',
        '/settings',
        '/graph',
        '/synthesis',
        '/archive',
        '/deleted',
        '/exploration',
        '/onboarding',
        '/welcome',
        '/reset-password',
        '/forgot-password',
      ],
    },
    sitemap: absoluteUrl('/sitemap.xml'),
    host: absoluteUrl('/'),
  }
}
