import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import {
  isUsableDisplayName,
  PROFILE_SETUP_STEP_COOKIE,
  resolvePostAuthRedirect,
  resolveSafeNextRedirect,
} from '@/lib/user/display-name'
import { supabaseCookieOptions } from '@/lib/supabase/cookie-options'
import { appUrl } from '@/lib/seo/app-url'
import {
  isAppHost,
  isAppPath,
  isMarketingHost,
  shouldEnforceHostSplit,
} from '@/lib/seo/hosts'

export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookieOptions: supabaseCookieOptions(),
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { pathname } = request.nextUrl
  const isApiRoute = pathname.startsWith('/api/')
  const host = request.headers.get('host') ?? ''
  const splitHosts = shouldEnforceHostSplit(host)
  const onMarketing = splitHosts && isMarketingHost(host)
  const onApp = splitHosts && isAppHost(host)
  const origin = onMarketing || onApp ? appUrl() : request.nextUrl.origin

  const summaryMatch = pathname.match(/^\/exploration\/([^/]+)\/summary\/?$/)
  if (summaryMatch) {
    const sessionPath = `/exploration/${summaryMatch[1]}`
    if (!user) {
      const loginUrl = new URL('/login', origin)
      loginUrl.searchParams.set('next', sessionPath)
      return NextResponse.redirect(loginUrl)
    }
    return NextResponse.redirect(new URL(sessionPath, origin))
  }

  if (onMarketing && isAppPath(pathname)) {
    const target = new URL(`${pathname}${request.nextUrl.search}`, appUrl())
    return NextResponse.redirect(target)
  }

  if (onApp && pathname === '/') {
    if (user) {
      const stepCookie = request.cookies.get(PROFILE_SETUP_STEP_COOKIE)?.value ?? null
      const destination = await resolvePostAuthRedirect(supabase, user.id, {
        profileSetupStep: stepCookie,
      })
      return NextResponse.redirect(new URL(destination, appUrl()))
    }
    return NextResponse.redirect(new URL('/onboarding', appUrl()))
  }

  // Guest funnel first — bare /signup skips the demo thought experience.
  if (!user && (pathname === '/signup' || pathname.startsWith('/signup/'))) {
    const next = resolveSafeNextRedirect(request.nextUrl.searchParams.get('next'))
    if (!next) {
      return NextResponse.redirect(new URL('/onboarding', origin))
    }
  }

  // Legacy early-auth routes — send guests into the live guest Q flow.
  if (
    !user &&
    (pathname === '/onboarding/voice' ||
      pathname.startsWith('/onboarding/voice/') ||
      pathname === '/onboarding/identity' ||
      pathname.startsWith('/onboarding/identity/'))
  ) {
    return NextResponse.redirect(new URL('/onboarding/welcome', origin))
  }

  const isPublicOnboardingRoute =
    pathname === '/onboarding' ||
    pathname === '/onboarding/welcome' ||
    pathname.startsWith('/onboarding/welcome/') ||
    pathname === '/onboarding/q2' ||
    pathname.startsWith('/onboarding/q2/') ||
    pathname === '/onboarding/q3' ||
    pathname.startsWith('/onboarding/q3/') ||
    pathname === '/onboarding/insight' ||
    pathname.startsWith('/onboarding/insight/') ||
    pathname === '/onboarding/explore' ||
    pathname.startsWith('/onboarding/explore/') ||
    pathname === '/onboarding/explore-choice' ||
    pathname.startsWith('/onboarding/explore-choice/') ||
    pathname === '/onboarding/map' ||
    pathname.startsWith('/onboarding/map/')

  const isProtectedAppRoute =
    pathname.startsWith('/dashboard') ||
    pathname.startsWith('/graph') ||
    pathname.startsWith('/synthesis') ||
    pathname.startsWith('/archive') ||
    pathname.startsWith('/exploration') ||
    (pathname.startsWith('/onboarding') && !isPublicOnboardingRoute) ||
    pathname.startsWith('/settings') ||
    pathname.startsWith('/welcome')

  const isWelcomeNameRoute = pathname === '/welcome/name'
  const isPublicAuthRoute = pathname === '/login' || pathname === '/signup'
  const isPasswordRecoveryRoute =
    pathname === '/forgot-password' ||
    pathname === '/reset-password' ||
    pathname.startsWith('/auth/confirm')

  if (isProtectedAppRoute && !user) {
    if (pathname === '/onboarding/finish' || pathname.startsWith('/onboarding/finish/')) {
      const signupUrl = new URL('/signup', origin)
      signupUrl.searchParams.set('next', '/onboarding/finish')
      return NextResponse.redirect(signupUrl)
    }
    return NextResponse.redirect(new URL('/login', origin))
  }

  if (user) {
    const { data: profile } = await supabase
      .from('user_profiles')
      .select('display_name, onboarding_completed')
      .eq('user_id', user.id)
      .maybeSingle()

    const hasDisplayName = isUsableDisplayName(profile?.display_name)
    const stepCookie = request.cookies.get(PROFILE_SETUP_STEP_COOKIE)?.value ?? null
    const resumeDestination = () =>
      resolvePostAuthRedirect(supabase, user.id, { profileSetupStep: stepCookie })

    const isGuestThoughtFlow =
      pathname === '/onboarding/welcome' ||
      pathname.startsWith('/onboarding/welcome/') ||
      pathname === '/onboarding/q2' ||
      pathname.startsWith('/onboarding/q2/') ||
      pathname === '/onboarding/q3' ||
      pathname.startsWith('/onboarding/q3/') ||
      pathname === '/onboarding/insight' ||
      pathname.startsWith('/onboarding/insight/') ||
      pathname === '/onboarding/explore' ||
      pathname.startsWith('/onboarding/explore/') ||
      pathname === '/onboarding/explore-choice' ||
      pathname.startsWith('/onboarding/explore-choice/') ||
      pathname === '/onboarding/map' ||
      pathname.startsWith('/onboarding/map/') ||
      pathname === '/onboarding/voice' ||
      pathname.startsWith('/onboarding/voice/') ||
      pathname === '/onboarding/identity' ||
      pathname.startsWith('/onboarding/identity/') ||
      pathname === '/onboarding'

    const isFinishRoute =
      pathname === '/onboarding/finish' || pathname.startsWith('/onboarding/finish/')

    // Guest thoughts stashed at signup must be captured before dashboard.
    // Skip the extra DB round-trip once onboarding is done — pending rows are cleared by then.
    let hasPendingThoughts = false
    if (
      profile?.onboarding_completed !== true &&
      !isFinishRoute &&
      !isPasswordRecoveryRoute
    ) {
      const pendingRes = await supabase
        .from('pending_onboarding_thoughts')
        .select('thoughts')
        .eq('user_id', user.id)
        .maybeSingle()
      if (!pendingRes.error && Array.isArray(pendingRes.data?.thoughts)) {
        hasPendingThoughts = pendingRes.data.thoughts.some(
          (t: unknown) => typeof t === 'string' && t.trim().length > 0
        )
      }
    }
    if (!isApiRoute && hasPendingThoughts) {
      return NextResponse.redirect(new URL('/onboarding/finish', origin))
    }

    // Signed-in users never re-enter the guest Q-flow or auth screens.
    // /welcome/name stays reachable when they have not set a name (optional).
    if (isPublicAuthRoute || isGuestThoughtFlow || (isWelcomeNameRoute && hasDisplayName)) {
      const pendingNext = resolveSafeNextRedirect(request.nextUrl.searchParams.get('next'))
      const destination =
        pendingNext === '/onboarding/finish'
          ? pendingNext
          : await resumeDestination()
      return NextResponse.redirect(new URL(destination, origin))
    }
  }

  return supabaseResponse
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
}
