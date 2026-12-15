import { type EmailOtpType } from '@supabase/supabase-js'
import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { appUrl } from '@/lib/seo/app-url'
import {
  resolveSafeEmailConfirmRedirect,
  signupConfirmDestination,
} from '@/lib/user/display-name'

/**
 * Exchanges recovery/signup email tokens for a session.
 * Signup confirm keeps the session and continues into finish (thoughts → dashboard).
 * Recovery keeps the session and goes to /reset-password.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl
  const code = searchParams.get('code')
  const token_hash = searchParams.get('token_hash')
  const type = searchParams.get('type') as EmailOtpType | null
  const rawNext = searchParams.get('next')
  const safeNext = resolveSafeEmailConfirmRedirect(rawNext)
  const isRecovery = type === 'recovery' || type === 'email_change'

  const supabase = await createClient()

  async function finishSuccess() {
    if (isRecovery) {
      const destination = safeNext ?? '/reset-password'
      return NextResponse.redirect(new URL(destination, appUrl()))
    }

    const destination = signupConfirmDestination(safeNext)
    return NextResponse.redirect(new URL(destination, appUrl()))
  }

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      return finishSuccess()
    }
    console.error('[auth/confirm] exchangeCodeForSession failed:', error.message)
  }

  if (token_hash && type) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash })
    if (!error) {
      return finishSuccess()
    }
    console.error('[auth/confirm] verifyOtp failed:', error.message)
  }

  const errorUrl = new URL('/login', appUrl())
  errorUrl.searchParams.set('error', 'link_expired')
  errorUrl.searchParams.set(
    'message',
    'That confirmation link expired or already was used. Sign in to continue — your thoughts are saved.'
  )
  errorUrl.searchParams.set('next', '/onboarding/finish')
  return NextResponse.redirect(errorUrl)
}
