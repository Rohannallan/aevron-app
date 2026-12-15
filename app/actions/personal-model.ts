'use server'

import { revalidatePath } from 'next/cache'
import { invalidateUserCaches } from '@/lib/data/invalidate-user-cache'
import {
  PERSONAL_MODEL_DELETE_CONFIRMATION,
  parsePersonalModelScopes,
  type PersonalModelScope,
  type PersonalModelSummary,
} from '@/lib/privacy/personal-model'
import { deletePersonalModelData, describePersonalModel } from '@/lib/privacy/personal-model-store'
import { createClient } from '@/lib/supabase/server'

async function requireUser() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  return { supabase, user }
}

function refreshAfterDelete(userId: string) {
  invalidateUserCaches(userId)
  revalidatePath('/settings')
  revalidatePath('/dashboard')
  revalidatePath('/graph')
  revalidatePath('/synthesis')
  revalidatePath('/exploration')
  revalidatePath('/threads')
}

export async function describePersonalModelAction(): Promise<
  { ok: true; summary: PersonalModelSummary } | { ok: false; error: string }
> {
  const { supabase, user } = await requireUser()
  if (!user) return { ok: false, error: 'Not authenticated' }
  const result = await describePersonalModel(supabase, user.id)
  if (!result.ok) return result
  return { ok: true, summary: result.data }
}

export async function deletePersonalModelAction(
  scopesInput: PersonalModelScope[],
  confirmation: string
): Promise<{ ok: true; scopes: PersonalModelScope[] } | { ok: false; error: string }> {
  if (confirmation !== PERSONAL_MODEL_DELETE_CONFIRMATION) {
    return { ok: false, error: 'Type DELETE to confirm.' }
  }
  const scopes = parsePersonalModelScopes(scopesInput)
  if (!scopes) return { ok: false, error: 'Choose what to delete.' }

  const { supabase, user } = await requireUser()
  if (!user) return { ok: false, error: 'Not authenticated' }

  const result = await deletePersonalModelData(supabase, user.id, scopes)
  if (!result.ok) return result
  refreshAfterDelete(user.id)
  return { ok: true, scopes: result.data.scopes }
}
