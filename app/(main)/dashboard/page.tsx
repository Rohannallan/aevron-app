import { redirect } from 'next/navigation'
import { cookies } from 'next/headers'
import { getUser } from '@/lib/auth/get-user'
import { getUserShell } from '@/lib/data/cached-user-shell'
import {
  isNamePromptDismissedCookie,
  isUsableDisplayName,
  NAME_PROMPT_DISMISSED_COOKIE,
  shouldShowDisplayNameChip,
} from '@/lib/user/display-name'
import TrackVisit from './_components/TrackVisit'
import DashboardClient from './_components/DashboardClient'
import DashboardEntryClient from './_components/DashboardEntryClient'

type DashboardPageProps = {
  searchParams?: Promise<{
    view_introduction?: string | string[]
    view_walkthrough?: string | string[]
  }>
}

export default async function DashboardPage({ searchParams }: DashboardPageProps) {
  const user = await getUser()
  if (!user) redirect('/login')

  const shell = await getUserShell(user.id)
  const flags = shell.walkthroughFlags

  const sp = searchParams ? await searchParams : {}
  const introParam = sp.view_introduction
  const viewIntroductionReplay =
    introParam === '1' ||
    introParam === 'true' ||
    (Array.isArray(introParam) && introParam.some(v => v === '1' || v === 'true'))

  const onboardingCompleted = flags?.onboardingCompleted === true

  const cookieStore = await cookies()
  const showNameChip = shouldShowDisplayNameChip({
    hasUsableDisplayName: isUsableDisplayName(shell.displayName),
    promptDismissed: isNamePromptDismissedCookie(
      cookieStore.get(NAME_PROMPT_DISMISSED_COOKIE)?.value
    ),
    viewIntroductionReplay,
  })

  return (
    <div
      style={{
        width: '100%',
        minHeight: '100vh',
        background: '#0d0d14',
      }}
    >
      <DashboardEntryClient
        profileRowId={flags?.profileRowId ?? null}
        hasSeenOnboarding={flags?.hasSeenOnboarding === true}
        onboardingCompleted={onboardingCompleted}
        viewIntroductionReplay={viewIntroductionReplay}
      >
        <TrackVisit />
        <DashboardClient
          userId={user.id}
          displayName={shell.displayName || null}
          showNameChip={showNameChip}
        />
      </DashboardEntryClient>

      <style>{`
        * { box-sizing: border-box; }
        .hide-scrollbar::-webkit-scrollbar { display: none; }
      `}</style>
    </div>
  )
}
