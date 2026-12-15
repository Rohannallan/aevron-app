import type { Metadata } from 'next'
import { absoluteUrl } from '@/lib/seo/site-url'

const title = 'Dashboard — Aevron App'
const description =
  'Your Aevron workspace. Capture ideas, review thoughts to keep or kill, and inspect the corpus map.'

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: absoluteUrl('/dashboard') },
  openGraph: {
    title,
    description,
    url: absoluteUrl('/dashboard'),
    siteName: 'Aevron',
    type: 'website',
  },
  robots: { index: true, follow: true },
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return children
}
