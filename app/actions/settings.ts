'use server'

import { createClient } from '@/lib/supabase/server'
import { normalizeDisplayName, DISPLAY_NAME_COOKIE } from '@/lib/user/display-name'
import { normalizePreferredLanguage } from '@/lib/language/reply-language'
import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { invalidateUserAppCache, invalidateUserCaches } from '@/lib/data/invalidate-user-cache'

export async function saveExpressionSamples(_: unknown, formData: FormData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const samples = (formData.get('expression_samples') as string)?.trim() ?? ''
  const sampleList = samples ? [samples] : []

  const { error } = await supabase
    .from('user_profiles')
    .upsert(
      {
        user_id: user.id,
        expression_samples: sampleList,
        fingerprint_status: sampleList.length > 0 ? 'processing' : 'none',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    )

  if (error) return { error: error.message }

  if (sampleList.length > 0) {
    void supabase.functions.invoke('analyze-expression-style', {
      body: { user_id: user.id, expression_samples: sampleList },
    })
  }

  revalidatePath('/settings')
  invalidateUserAppCache(user.id)
  return { success: true }
}

export async function saveAllSettings(_: unknown, formData: FormData) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const parseArray = (raw: string | null): string[] | null => {
    if (!raw) return null
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : null
    } catch {
      return raw.trim() ? [raw] : null
    }
  }

  const personaRaw = formData.get('persona') as string | null
  const outputTypeRaw = formData.get('output_type') as string | null
  const thinkingPhaseRaw = formData.get('thinking_phase') as string | null
  const depthRaw = formData.get('depth_preference') as string | null
  const evidenceRaw = formData.get('evidence_preference') as string | null
  const primaryDomain = (formData.get('primary_domain') as string)?.trim() || null
  const founderStage = (formData.get('founder_stage') as string) || null
  const founderGoal = (formData.get('founder_primary_goal') as string) || null
  const founderConstraint = (formData.get('founder_constraint') as string) || null
  const displayNameRaw = formData.get('display_name') as string | null
  const preferredLanguage = normalizePreferredLanguage(formData.get('preferred_language'))

  const displayName = normalizeDisplayName(displayNameRaw ?? '')
  if (!displayName) {
    return { error: 'Enter a name we can use — 2 to 40 letters.' }
  }

  const { error: profileError } = await supabase
    .from('user_profiles')
    .upsert(
      {
        user_id: user.id,
        display_name: displayName,
        persona: parseArray(personaRaw),
        output_type: parseArray(outputTypeRaw),
        thinking_phase: parseArray(thinkingPhaseRaw),
        depth_preference: parseArray(depthRaw),
        evidence_preference: parseArray(evidenceRaw),
        primary_domain: primaryDomain,
        founder_stage: founderStage,
        founder_primary_goal: founderGoal,
        founder_constraint: founderConstraint,
        preferred_language: preferredLanguage,
      },
      { onConflict: 'user_id' }
    )

  if (profileError) return { error: profileError.message }

  const cookieStore = await cookies()
  cookieStore.set(DISPLAY_NAME_COOKIE, displayName, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  })

  revalidatePath('/settings')
  revalidatePath('/login')
  invalidateUserCaches(user.id)
  return { success: true, displayName }
}

export async function resetWalkthroughs() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }

  const { error } = await supabase
    .from('user_profiles')
    .update({
      has_seen_dashboard_walkthrough: false,
      has_seen_graph_walkthrough: false,
      has_seen_synthesis_walkthrough: false,
      has_seen_exploration_walkthrough: false,
    })
    .eq('user_id', user.id)

  if (error) return { error: error.message }

  revalidatePath('/', 'layout')
  revalidatePath('/dashboard')
  revalidatePath('/graph')
  revalidatePath('/synthesis')
  revalidatePath('/exploration')
  revalidatePath('/settings')
  invalidateUserCaches(user.id)
  return { success: true }
}
