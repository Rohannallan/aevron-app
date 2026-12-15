import type { SupabaseClient } from '@supabase/supabase-js'

export const DISPLAY_NAME_COOKIE = 'aevron_display_name'

/** Normalize and validate a user-provided display name. Returns null if invalid. */
export function normalizeDisplayName(input: string | null | undefined): string | null {
  const trimmed = input?.trim()
  if (!trimmed || trimmed.length < 2 || trimmed.length > 40) return null
  if (!/^[\p{L}\p{M}' -]+$/u.test(trimmed)) return null
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1)
}

/** Format a stored name for use in copy. Falls back to "there" when missing. */
export function formatDisplayName(raw: string | null | undefined): string {
  const normalized = raw?.trim()
  if (!normalized || normalized.length <= 1) return 'there'
  return normalized.charAt(0).toUpperCase() + normalized.slice(1)
}

export function isUsableDisplayName(name: string | null | undefined): boolean {
  return formatDisplayName(name) !== 'there'
}

/** Set when the dashboard name chip is dismissed without saving a name. */
export const NAME_PROMPT_DISMISSED_COOKIE = 'aevron_name_prompt_dismissed'

export function isNamePromptDismissedCookie(value: string | null | undefined): boolean {
  return value === '1'
}

/** Whether the dashboard should offer a dismissible name chip. Never uses email. */
export function shouldShowDisplayNameChip(input: {
  hasUsableDisplayName: boolean
  promptDismissed: boolean
  viewIntroductionReplay: boolean
}): boolean {
  if (input.viewIntroductionReplay) return false
  if (input.hasUsableDisplayName) return false
  if (input.promptDismissed) return false
  return true
}

export async function fetchDisplayName(
  supabase: SupabaseClient,
  userId: string
): Promise<string> {
  const { data } = await supabase
    .from('user_profiles')
    .select('display_name')
    .eq('user_id', userId)
    .maybeSingle()

  return formatDisplayName(data?.display_name)
}

/** Signed-in thinking-profile setup (not the guest welcome Q-flow). */
export const PROFILE_SETUP_PATH = '/onboarding/output'

export const PROFILE_SETUP_STEP_COOKIE = 'aevron_profile_setup_step'

export type ProfileSetupStep = 'output' | 'preferences' | 'import' | 'complete'

const PROFILE_SETUP_STEPS: ProfileSetupStep[] = [
  'output',
  'preferences',
  'import',
  'complete',
]

export function isProfileSetupStep(value: string | null | undefined): value is ProfileSetupStep {
  return PROFILE_SETUP_STEPS.includes(value as ProfileSetupStep)
}

/** Map furthest profile step to a resume route. */
export function pathForProfileSetupStep(step: string | null | undefined): string {
  switch (step) {
    case 'preferences':
      return '/onboarding/preferences'
    case 'import':
      return '/onboarding/import'
    case 'complete':
      return '/onboarding/complete'
    default:
      return PROFILE_SETUP_PATH
  }
}

const ALLOWED_POST_AUTH_REDIRECTS = new Set(['/onboarding/finish'])

/** Paths allowed after email confirmation / recovery links. */
const ALLOWED_EMAIL_CONFIRM_REDIRECTS = new Set([
  '/onboarding/finish',
  '/welcome/name',
  '/reset-password',
  '/dashboard',
])

/** Allowlisted post-auth `next` destinations only. */
export function resolveSafeNextRedirect(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return null
  if (!ALLOWED_POST_AUTH_REDIRECTS.has(next)) return null
  return next
}

/** Allowlisted redirects for `/auth/confirm` email links (signup + recovery). */
export function resolveSafeEmailConfirmRedirect(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//')) return null
  if (!ALLOWED_EMAIL_CONFIRM_REDIRECTS.has(next)) return null
  return next
}

/**
 * Pure resume destination after auth (no DB).
 * Name and profile setup are optional — never route locks.
 */
export function postAuthDestination(_hasDisplayName?: boolean): '/dashboard' {
  void _hasDisplayName
  return '/dashboard'
}

/**
 * Pure login destination given resume + whether guest thoughts still need capturing.
 * Missing display name does not intercept — finish still wins when thoughts are pending.
 */
export function loginDestination(args: {
  resume: string
  mustFinish: boolean
}): string {
  if (args.mustFinish) return '/onboarding/finish'
  return args.resume === '/welcome/name' ? '/dashboard' : args.resume
}

/**
 * Signup confirm-link destination once a session exists.
 * Recovery is handled separately and must keep `/reset-password`.
 * Name collection is optional and is never the confirm landing.
 */
export function signupConfirmDestination(safeNext: string | null): string {
  if (safeNext === '/dashboard') return '/dashboard'
  if (
    safeNext === '/onboarding/finish' ||
    safeNext == null ||
    safeNext === '/reset-password' ||
    safeNext === '/welcome/name'
  ) {
    return '/onboarding/finish'
  }
  return safeNext
}

/** Overlay on first dashboard visit — replay only. Incomplete profile is a popup, not a wall. */
export function shouldShowDashboardIntroOverlay(args: {
  hasProfileRow: boolean
  viewIntroductionReplay: boolean
}): boolean {
  return args.hasProfileRow && args.viewIntroductionReplay
}

/**
 * Resume destination for an existing account.
 * Never returns guest welcome/Q routes — those are pre-auth only.
 * Display name is optional; everyone with a session resumes at `/dashboard`
 * unless login redirect sends them to finish first.
 */
export async function resolvePostAuthRedirect(
  supabase: SupabaseClient,
  userId: string,
  options?: { profileSetupStep?: string | null }
): Promise<string> {
  void supabase
  void userId
  void options
  return postAuthDestination()
}

/**
 * Where to send the user after login.
 * Pending stashed thoughts or next=/onboarding/finish force finish before dashboard.
 * Missing display name is not a gate.
 */
export async function resolveLoginRedirect(
  supabase: SupabaseClient,
  userId: string,
  next?: string | null,
  options?: { profileSetupStep?: string | null }
): Promise<string> {
  const safeNext = resolveSafeNextRedirect(next)
  const resume = await resolvePostAuthRedirect(supabase, userId, options)

  let hasPendingThoughts = false
  const pendingRes = await supabase
    .from('pending_onboarding_thoughts')
    .select('thoughts')
    .eq('user_id', userId)
    .maybeSingle()
  if (!pendingRes.error && Array.isArray(pendingRes.data?.thoughts)) {
    hasPendingThoughts = pendingRes.data.thoughts.some(
      (t: unknown) => typeof t === 'string' && t.trim().length > 0
    )
  }

  const mustFinish = safeNext === '/onboarding/finish' || hasPendingThoughts
  return loginDestination({ resume, mustFinish })
}
