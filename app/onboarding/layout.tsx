import OnboardingSignInLink from '@/app/components/onboarding/OnboardingSignInLink'
import { getUser } from '@/lib/auth/get-user'

// finish/page calls captureIdea — Server Actions inherit this segment config.
export const maxDuration = 300

export default async function OnboardingLayout({
  children,
}: {
  children: React.ReactNode
}) {
  // Guest funnel only — hide once the user has created a session
  // (name entry, finish, profile setup, etc.).
  const user = await getUser()

  return (
    <>
      {!user ? <OnboardingSignInLink /> : null}
      {children}
    </>
  )
}
