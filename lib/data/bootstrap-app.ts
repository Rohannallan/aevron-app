import type { SupabaseClient } from '@supabase/supabase-js'
import { bootstrapArchivePageData, type ArchiveDormantIdeaRow } from '@/lib/data/bootstrap-archive-page'
import {
  bootstrapDashboardCore,
  type BootstrapDashboardCoreResult,
  type DashboardActiveIdeaRow,
  type DashboardDevelopmentRow,
  type DashboardEdgeRow,
  type DashboardTrashedIdeaRow,
} from '@/lib/data/bootstrap-dashboard-core'
import {
  bootstrapSettingsPageData,
  type SettingsPageFormData,
} from '@/lib/data/bootstrap-settings-page'
import {
  bootstrapSynthesisPageData,
  type SynthesisPageIdeaRow,
  type SynthesisPageRow,
} from '@/lib/data/bootstrap-synthesis-page'

export type AppBootstrapResult = BootstrapDashboardCoreResult & {
  syntheses: SynthesisPageRow[]
  synthesisIdeas: SynthesisPageIdeaRow[]
  settingsForm: SettingsPageFormData
  dormantIdeas: ArchiveDormantIdeaRow[]
  unreadCount: number
  feedbackActive: boolean
}

export type {
  DashboardActiveIdeaRow,
  DashboardTrashedIdeaRow,
  DashboardEdgeRow,
  DashboardDevelopmentRow,
  SynthesisPageRow,
  SynthesisPageIdeaRow,
  SettingsPageFormData,
  ArchiveDormantIdeaRow,
}

/** One parallel fetch for all authenticated app data (ideas, graph, synthesis, settings, archive). */
export async function bootstrapApp(
  supabase: SupabaseClient,
  userId: string
): Promise<AppBootstrapResult> {
  const emptySettings = {
    form: {
      displayName: '',
      writingSamples: '',
      persona: [] as string[],
      primaryDomain: null as string | null,
      outputType: [] as string[],
      thinkingPhase: [] as string[],
      depthPreference: [] as string[],
      evidencePreference: [] as string[],
      preferredLanguage: 'en' as const,
    },
  }

  const [coreResult, synthesisResult, settingsResult, archiveResult, unreadRes, profileRes] =
    await Promise.all([
      bootstrapDashboardCore(supabase, userId),
      bootstrapSynthesisPageData(supabase, userId).catch(err => {
        console.error('[bootstrapApp] synthesis:', err)
        return { syntheses: [], ideas: [] }
      }),
      bootstrapSettingsPageData(supabase, userId).catch(err => {
        console.error('[bootstrapApp] settings:', err)
        return emptySettings
      }),
      bootstrapArchivePageData(supabase, userId).catch(err => {
        console.error('[bootstrapApp] archive:', err)
        return { dormantIdeas: [] }
      }),
      supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('is_read', false),
      supabase.from('user_profiles').select('feedback_active').eq('user_id', userId).maybeSingle(),
    ])

  const core = coreResult
  const synthesis = synthesisResult
  const settings = settingsResult
  const archive = archiveResult

  return {
    ...core,
    syntheses: synthesis.syntheses,
    synthesisIdeas: synthesis.ideas,
    settingsForm: settings.form,
    dormantIdeas: archive.dormantIdeas,
    unreadCount: unreadRes.count ?? 0,
    feedbackActive: profileRes.data?.feedback_active ?? true,
  }
}
