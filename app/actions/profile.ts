'use server'

import { createClient } from '@/lib/supabase/server'
import {
  DISPLAY_NAME_COOKIE,
  isProfileSetupStep,
  NAME_PROMPT_DISMISSED_COOKIE,
  normalizeDisplayName,
  PROFILE_SETUP_STEP_COOKIE,
  resolveLoginRedirect,
  resolveSafeNextRedirect,
  type ProfileSetupStep,
} from '@/lib/user/display-name'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { invalidateUserCaches, invalidateUserShellCache } from '@/lib/data/invalidate-user-cache'
import { deletePersonalModelData } from '@/lib/privacy/personal-model-store'

type ProfileData = {
  persona?: string[] | string | null
  primary_domain?: string | null
  output_type?: string[] | string | null
  thinking_phase?: string[] | string | null
  depth_preference?: string[] | string | null
  evidence_preference?: string[] | string | null
  founder_stage?: string | null
  founder_primary_goal?: string | null
  founder_constraint?: string | null
  research_depth?: string | null
  evidence_type?: string | null
  piece_length?: string | null
  audience?: string | null
  expression_samples?: string[]
  onboarding_completed?: boolean
}

function toArrayOrNull(val: string[] | string | null | undefined): string[] | null {
  if (val == null) return null
  if (Array.isArray(val)) return val.length > 0 ? val : null
  return val.trim() ? [val] : null
}

function omitUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v !== undefined)
  ) as Partial<T>
}

async function writeProfileSetupStepCookie(step: ProfileSetupStep | null) {
  const cookieStore = await cookies()
  if (!step) {
    cookieStore.delete(PROFILE_SETUP_STEP_COOKIE)
    return
  }
  cookieStore.set(PROFILE_SETUP_STEP_COOKIE, step, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  })
}

/** Persist furthest thinking-profile step for login/resume. */
export async function setProfileSetupStep(
  step: ProfileSetupStep
): Promise<{ error?: string }> {
  if (!isProfileSetupStep(step)) return { error: 'Invalid step' }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  await writeProfileSetupStepCookie(step)

  const { error } = await supabase.from('user_profiles').upsert(
    {
      user_id: user.id,
      profile_setup_step: step,
    },
    { onConflict: 'user_id' }
  )

  // Cookie resume still works if the column isn't migrated yet.
  if (error && !/profile_setup_step/i.test(error.message)) {
    return { error: error.message }
  }
  return {}
}

export async function createUserProfile(data: ProfileData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const hasWritingSamples = (data.expression_samples?.length ?? 0) > 0

  const { data: profile, error } = await supabase
    .from('user_profiles')
    .insert({
      user_id: user.id,
      persona: toArrayOrNull(data.persona),
      primary_domain: data.primary_domain ?? null,
      output_type: toArrayOrNull(data.output_type),
      thinking_phase: toArrayOrNull(data.thinking_phase),
      depth_preference: toArrayOrNull(data.depth_preference),
      evidence_preference: toArrayOrNull(data.evidence_preference),
      founder_stage: data.founder_stage ?? null,
      founder_primary_goal: data.founder_primary_goal ?? null,
      founder_constraint: data.founder_constraint ?? null,
      research_depth: data.research_depth ?? null,
      evidence_type: data.evidence_type ?? null,
      piece_length: data.piece_length ?? null,
      audience: data.audience ?? null,
      onboarding_completed: data.onboarding_completed ?? false,
      has_seen_onboarding: false,
      fingerprint_status: hasWritingSamples ? 'processing' : 'none',
    })
    .select()
    .single()

  if (error) return { error: error.message }
  return { data: profile }
}

/** Sets both onboarding flags so dashboard guidance does not reappear after completion/skip. */
export async function finalizeUserOnboardingProfile(): Promise<{ error?: string }> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const { error } = await supabase
    .from('user_profiles')
    .upsert(
      {
        user_id: user.id,
        onboarding_completed: true,
        has_seen_onboarding: true,
        profile_setup_step: 'complete',
      },
      { onConflict: 'user_id' }
    )

  await writeProfileSetupStepCookie(null)

  if (error && !/profile_setup_step/i.test(error.message)) {
    return { error: error.message }
  }

  // Retry without step column if migration not applied yet.
  if (error && /profile_setup_step/i.test(error.message)) {
    const { error: fallbackError } = await supabase.from('user_profiles').upsert(
      {
        user_id: user.id,
        onboarding_completed: true,
        has_seen_onboarding: true,
      },
      { onConflict: 'user_id' }
    )
    if (fallbackError) return { error: fallbackError.message }
  }

  return {}
}

async function persistDisplayName(
  userId: string,
  rawInput: string
): Promise<{ displayName: string } | { error: string }> {
  const displayName = normalizeDisplayName(rawInput)
  if (!displayName) {
    return { error: 'Enter a name we can use — 2 to 40 letters.' }
  }

  const supabase = await createClient()
  const { error } = await supabase.from('user_profiles').upsert(
    {
      user_id: userId,
      display_name: displayName,
    },
    { onConflict: 'user_id' }
  )

  if (error) return { error: error.message }

  const cookieStore = await cookies()
  cookieStore.set(DISPLAY_NAME_COOKIE, displayName, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  })

  return { displayName }
}

export async function saveDisplayName(_: unknown, formData: FormData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const result = await persistDisplayName(user.id, formData.get('display_name') as string)
  if ('error' in result) return { error: result.error }

  invalidateUserShellCache(user.id)

  const next = resolveSafeNextRedirect(formData.get('next') as string | null)
  const cookieStore = await cookies()
  const stepCookie = cookieStore.get(PROFILE_SETUP_STEP_COOKIE)?.value ?? null
  const destination = await resolveLoginRedirect(supabase, user.id, next, {
    profileSetupStep: stepCookie,
  })
  redirect(destination)
}

/** Skip the optional name screen — do not write a display_name.
 * Dashboard may still show a dismissible name chip.
 * Do not derive a name from the email local-part. */
export async function skipDisplayName(_: unknown, formData: FormData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const { error } = await supabase.from('user_profiles').upsert(
    { user_id: user.id },
    { onConflict: 'user_id' }
  )
  if (error) return { error: error.message }

  invalidateUserShellCache(user.id)

  const next = resolveSafeNextRedirect(formData.get('next') as string | null)
  const cookieStore = await cookies()
  const stepCookie = cookieStore.get(PROFILE_SETUP_STEP_COOKIE)?.value ?? null
  const destination = await resolveLoginRedirect(supabase, user.id, next, {
    profileSetupStep: stepCookie,
  })
  redirect(destination)
}

/** Save a name from the dashboard chip. Stays on the dashboard — no redirect. */
export async function saveDisplayNameFromChip(
  formData: FormData
): Promise<{ displayName: string } | { error: string }> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const result = await persistDisplayName(user.id, formData.get('display_name') as string)
  if ('error' in result) return { error: result.error }

  invalidateUserShellCache(user.id)

  const cookieStore = await cookies()
  cookieStore.delete(NAME_PROMPT_DISMISSED_COOKIE)
  return { displayName: result.displayName }
}

/** Hide the dashboard name chip without inventing a name. */
export async function dismissDisplayNameChip(): Promise<{ error?: string }> {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const cookieStore = await cookies()
  cookieStore.set(NAME_PROMPT_DISMISSED_COOKIE, '1', {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  })
  return {}
}

export async function updateUserPreferences(data: ProfileData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  // Only write fields that were explicitly provided so empty complete/skip
  // paths cannot null out prefs already saved earlier in setup.
  const patch = omitUndefined({
    user_id: user.id,
    persona: data.persona !== undefined ? toArrayOrNull(data.persona) : undefined,
    primary_domain: data.primary_domain !== undefined ? data.primary_domain : undefined,
    output_type: data.output_type !== undefined ? toArrayOrNull(data.output_type) : undefined,
    thinking_phase:
      data.thinking_phase !== undefined ? toArrayOrNull(data.thinking_phase) : undefined,
    depth_preference:
      data.depth_preference !== undefined ? toArrayOrNull(data.depth_preference) : undefined,
    evidence_preference:
      data.evidence_preference !== undefined
        ? toArrayOrNull(data.evidence_preference)
        : undefined,
    founder_stage: data.founder_stage !== undefined ? data.founder_stage : undefined,
    founder_primary_goal:
      data.founder_primary_goal !== undefined ? data.founder_primary_goal : undefined,
    founder_constraint:
      data.founder_constraint !== undefined ? data.founder_constraint : undefined,
    research_depth: data.research_depth !== undefined ? data.research_depth : undefined,
    evidence_type: data.evidence_type !== undefined ? data.evidence_type : undefined,
    piece_length: data.piece_length !== undefined ? data.piece_length : undefined,
    audience: data.audience !== undefined ? data.audience : undefined,
    ...(data.onboarding_completed !== undefined
      ? {
          onboarding_completed: data.onboarding_completed,
          has_seen_onboarding: true,
        }
      : {}),
  })

  const { data: profile, error } = await supabase
    .from('user_profiles')
    .upsert(patch, { onConflict: 'user_id' })
    .select()
    .single()

  if (error) return { error: error.message }
  return { data: profile }
}

export async function submitExpressionSamples(texts: string[]) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const { data: current } = await supabase
    .from('user_profiles')
    .select('expression_samples')
    .eq('user_id', user.id)
    .single()

  const existingSamples: string[] = Array.isArray(current?.expression_samples)
    ? (current.expression_samples as string[])
    : []
  const existingSet = new Set(existingSamples.map((s: string) => s.trim()))
  const newUnique = texts.filter((t) => !existingSet.has(t.trim()))
  if (newUnique.length === 0) return { success: true }

  const fullSamples = [...existingSamples, ...newUnique]

  const { error } = await supabase
    .from('user_profiles')
    .update({ expression_samples: fullSamples, fingerprint_status: 'processing' })
    .eq('user_id', user.id)

  if (error) return { error: error.message }

  // Fire and forget — do not await
  void supabase.functions.invoke('analyze-expression-style', {
    body: { user_id: user.id, expression_samples: fullSamples },
  })

  return { success: true }
}

export async function clearExpressionSamples() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const result = await deletePersonalModelData(supabase, user.id, ['linguistic'])
  if (!result.ok) return { error: result.error }
  invalidateUserCaches(user.id)
  revalidatePath('/settings')
  revalidatePath('/dashboard')
  revalidatePath('/exploration')
  return { success: true }
}

export async function getUserProfile() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const { data } = await supabase
    .from('user_profiles')
    .select('*')
    .eq('user_id', user.id)
    .maybeSingle()

  return data
}
