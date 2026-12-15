import type { Metadata } from 'next'
import { Inter, JetBrains_Mono, Fraunces } from 'next/font/google'
import { getUser } from '@/lib/auth/get-user'
import { createClient } from '@/lib/supabase/server'
import {
  DISPLAY_NAME_COOKIE,
  fetchDisplayName,
  isUsableDisplayName,
  resolvePostAuthRedirect,
} from '@/lib/user/display-name'
import { nameFromDisplayNameCookie } from '@/lib/utils/returning-user'
import { cookies } from 'next/headers'
import JsonLd from '@/components/seo/JsonLd'
import { absoluteUrl, siteUrl } from '@/lib/seo/site-url'
import { appUrl } from '@/lib/seo/app-url'
import HomePage from '@/components/home/HomePage'

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
})

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
})

const fraunces = Fraunces({
  subsets: ['latin'],
  style: ['normal'],
  variable: '--font-fraunces',
  display: 'swap',
})

export const metadata: Metadata = {
  title: { absolute: 'Aevron — Cognitive Infrastructure' },
  description:
    'When did you last finish a thought? Aevron keeps working on your ideas while you are away, and names what follows — keep it or kill it.',
  alternates: { canonical: absoluteUrl('/') },
  openGraph: {
    title: 'Aevron — Cognitive Infrastructure',
    description:
      'When did you last finish a thought? Aevron keeps working on your ideas while you are away, and names what follows — keep it or kill it.',
    url: absoluteUrl('/'),
    siteName: 'Aevron',
    type: 'website',
  },
  robots: { index: true, follow: true },
}

export default async function RootPage() {
  const user = await getUser()
  let appEntryHref = appUrl('/onboarding')
  let displayName: string | null = null

  const cookieStore = await cookies()
  const cookieName = nameFromDisplayNameCookie(
    cookieStore.get(DISPLAY_NAME_COOKIE)?.value ?? null
  )
  if (cookieName) displayName = cookieName

  if (user) {
    const supabase = await createClient()
    appEntryHref = appUrl(await resolvePostAuthRedirect(supabase, user.id))
    const profileName = await fetchDisplayName(supabase, user.id)
    if (isUsableDisplayName(profileName)) {
      displayName = profileName
    }
  }

  return (
    <div className={`${inter.variable} ${jetbrainsMono.variable} ${fraunces.variable}`}>
      <JsonLd
        data={[
          {
            '@context': 'https://schema.org',
            '@type': 'Organization',
            name: 'Aevron',
            url: siteUrl(),
            logo: absoluteUrl('/favicon.svg'),
            description:
              'Autonomous cognitive infrastructure that captures, develops, and compounds human thinking over time.',
          },
          {
            '@context': 'https://schema.org',
            '@type': 'WebSite',
            name: 'Aevron',
            url: siteUrl(),
            description:
              'When did you last finish a thought? Aevron keeps working on your ideas while you are away.',
            publisher: { '@type': 'Organization', name: 'Aevron' },
          },
        ]}
      />
      <HomePage
        appEntryHref={appEntryHref}
        signInHref={appUrl('/login')}
        hasSession={!!user}
        appRedirectHref={appEntryHref}
        displayName={displayName}
      />
    </div>
  )
}
