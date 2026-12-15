'use server'

import { createClient } from '@/lib/supabase/server'
import {
  PROFILE_SETUP_STEP_COOKIE,
  resolveLoginRedirect,
  resolveSafeNextRedirect,
} from '@/lib/user/display-name'
import { stashPendingOnboardingThoughts } from '@/app/actions/pending-onboarding'
import { appUrl } from '@/lib/seo/app-url'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'

export async function login(_: unknown, formData: FormData) {
  const supabase = await createClient()

  const email = formData.get('email') as string

  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password: formData.get('password') as string,
  })

  if (error) return { error: error.message }
  if (!data.user) return { error: 'Sign in failed. Try again.' }

  const cookieStore = await cookies()
  const stepCookie = cookieStore.get(PROFILE_SETUP_STEP_COOKIE)?.value ?? null

  // Resume name (if missing) or finish (if thoughts pending) or dashboard.
  const destination = await resolveLoginRedirect(
    supabase,
    data.user.id,
    formData.get('next') as string | null,
    { profileSetupStep: stepCookie }
  )
  redirect(destination)
}

export async function signup(_: unknown, formData: FormData) {
  const supabase = await createClient()
  const next = resolveSafeNextRedirect(formData.get('next') as string | null)
  // Confirm link verifies email and keeps the session (see /auth/confirm).
  const postConfirmNext = next ?? '/onboarding/finish'
  const emailRedirectTo = appUrl(
    `/auth/confirm?next=${encodeURIComponent(postConfirmNext)}`
  )

  const { data, error } = await supabase.auth.signUp({
    email: formData.get('email') as string,
    password: formData.get('password') as string,
    options: {
      emailRedirectTo,
    },
  })

  if (error) {
    if (
      error.code === 'user_already_exists' ||
      error.message.toLowerCase().includes('already registered')
    ) {
      return { error: 'An account with this email already exists. Please log in instead.' }
    }
    return { error: error.message }
  }

  // When email confirmation is enabled, Supabase returns success with an empty
  // identities array instead of an error for duplicate emails.
  if (data.user && (data.user.identities?.length ?? 0) === 0) {
    return { error: 'An account with this email already exists. Please log in instead.' }
  }

  let stashFailed = false
  if (data.user) {
    const stashResult = await stashPendingOnboardingThoughts(
      data.user.id,
      formData.get('guest_thoughts')
    )
    if (stashResult.error) {
      console.error('[signup] stash pending thoughts:', stashResult.error)
      stashFailed = true
    }
  }

  if (data.session && data.user) {
    const cookieStore = await cookies()
    const stepCookie = cookieStore.get(PROFILE_SETUP_STEP_COOKIE)?.value ?? null
    const destination = await resolveLoginRedirect(
      supabase,
      data.user.id,
      next,
      { profileSetupStep: stepCookie }
    )
    redirect(destination)
  }

  const params = new URLSearchParams({
    message: stashFailed
      ? 'Check your email to confirm. We could not save your thoughts on the server — after you confirm, finish on this same device so they are not lost.'
      : 'Check your email to confirm your account. The confirmation link opens Aevron with your thoughts saved — you do not need to sign in again.',
  })
  if (next) params.set('next', next)
  redirect(`/login?${params.toString()}`)
}

/** Clears the Supabase session cookie. Client navigates after this resolves. */
export async function signOutSession() {
  const supabase = await createClient()
  await supabase.auth.signOut()
}

/** @deprecated Prefer SignOutButton + signOutSession so client stores reset before navigation. */
export async function logout() {
  await signOutSession()
  redirect('/login')
}
