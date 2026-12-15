import type { Metadata } from 'next'
import { absoluteUrl } from '@/lib/seo/site-url'

const title = 'Create account — Aevron App'
const description =
  'Get started with Aevron. Capture thoughts, inspect the corpus map, and keep or kill what follows.'

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: absoluteUrl('/signup') },
  openGraph: {
    title,
    description,
    url: absoluteUrl('/signup'),
    siteName: 'Aevron',
    type: 'website',
  },
  robots: { index: true, follow: true },
}

export default function SignupLayout({ children }: { children: React.ReactNode }) {
  return children
}
