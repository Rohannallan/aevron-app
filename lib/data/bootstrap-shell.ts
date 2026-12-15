import type { SupabaseClient } from '@supabase/supabase-js'
import {
  bootstrapDashboardCore,
  type BootstrapDashboardCoreResult,
} from '@/lib/data/bootstrap-dashboard-core'
import type { AppBootstrapResult } from '@/lib/data/bootstrap-app'
import type { SettingsPageFormData } from '@/lib/data/bootstrap-settings-page'

export type AppShellBootstrapResult = BootstrapDashboardCoreResult & {
  unreadCount: number
  feedbackActive: boolean
}

const emptySettingsForm: SettingsPageFormData = {
  displayName: '',
  writingSamples: '',
  persona: [],
  primaryDomain: null,
  outputType: [],
  thinkingPhase: [],
  depthPreference: [],
  evidencePreference: [],
  preferredLanguage: 'en',
}

/** Layout-critical bootstrap: dashboard core + chrome metadata only. */
export async function bootstrapShell(
  supabase: SupabaseClient,
  userId: string
): Promise<AppShellBootstrapResult> {
  const [core, unreadRes, profileRes] = await Promise.all([
    bootstrapDashboardCore(supabase, userId, { includeProgressions: false }),
    supabase
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('is_read', false),
    supabase.from('user_profiles').select('feedback_active').eq('user_id', userId).maybeSingle(),
  ])

  return {
    ...core,
    unreadCount: unreadRes.count ?? 0,
    feedbackActive: profileRes.data?.feedback_active ?? true,
  }
}

/** Merge shell into a full AppBootstrapResult shape for hydrator compatibility. */
export function shellToAppBootstrap(shell: AppShellBootstrapResult): AppBootstrapResult {
  return {
    ...shell,
    syntheses: [],
    synthesisIdeas: [],
    settingsForm: emptySettingsForm,
    dormantIdeas: [],
  }
}
