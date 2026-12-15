'use client'

import { type ReactNode } from 'react'
import OnboardingOverlay from './OnboardingOverlay'
import ProfileSetupPopup from './ProfileSetupPopup'
import { shouldShowDashboardIntroOverlay } from '@/lib/user/display-name'

type Props = {
  profileRowId: string | null
  hasSeenOnboarding: boolean
  onboardingCompleted: boolean
  viewIntroductionReplay: boolean
  children: ReactNode
}

/**
 * Dashboard shell. Incomplete profile is a skippable popup — never a redirect
 * and never the intro overlay (that overlay used to send people to /onboarding/output).
 */
export default function DashboardEntryClient({
  profileRowId,
  onboardingCompleted,
  viewIntroductionReplay,
  children,
}: Props) {
  const showIntro = shouldShowDashboardIntroOverlay({
    hasProfileRow: Boolean(profileRowId),
    viewIntroductionReplay,
  })

  return (
    <>
      {showIntro && profileRowId ? (
        <OnboardingOverlay
          profileRowId={profileRowId}
          onboardingCompleted={onboardingCompleted}
          isReplay={viewIntroductionReplay}
          defaultOpen
        />
      ) : null}
      {!onboardingCompleted && !viewIntroductionReplay ? <ProfileSetupPopup /> : null}
      {children}
    </>
  )
}
