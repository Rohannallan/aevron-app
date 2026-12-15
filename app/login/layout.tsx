import type { Metadata } from 'next'
import JsonLd from '@/components/seo/JsonLd'
import { absoluteUrl, siteUrl } from '@/lib/seo/site-url'

const title = 'Sign in — Aevron App'
const description =
  'Open the Aevron app. Capture thoughts, inspect your corpus map, and keep or kill what follows.'

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: absoluteUrl('/login') },
  openGraph: {
    title,
    description,
    url: absoluteUrl('/login'),
    siteName: 'Aevron',
    type: 'website',
  },
  robots: { index: true, follow: true },
}

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  const origin = siteUrl()

  return (
    <>
      <JsonLd
        data={{
          '@context': 'https://schema.org',
          '@type': 'WebApplication',
          name: 'Aevron',
          applicationCategory: 'ProductivityApplication',
          operatingSystem: 'Web',
          url: absoluteUrl('/login'),
          description,
          offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
          publisher: {
            '@type': 'Organization',
            name: 'Aevron',
            url: origin,
          },
        }}
      />
      {children}
    </>
  )
}
