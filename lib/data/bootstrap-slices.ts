import type { SupabaseClient } from '@supabase/supabase-js'
import { bootstrapArchivePageData } from '@/lib/data/bootstrap-archive-page'
import { bootstrapSettingsPageData } from '@/lib/data/bootstrap-settings-page'
import { bootstrapSynthesisPageData } from '@/lib/data/bootstrap-synthesis-page'

export type AppStoreSlice = 'synthesis' | 'settings' | 'archive'

export type SliceBootstrapResult = {
  synthesis?: {
    syntheses: Awaited<ReturnType<typeof bootstrapSynthesisPageData>>['syntheses']
    synthesisIdeas: Awaited<ReturnType<typeof bootstrapSynthesisPageData>>['ideas']
  }
  settings?: {
    settingsForm: Awaited<ReturnType<typeof bootstrapSettingsPageData>>['form']
  }
  archive?: {
    dormantIdeas: Awaited<ReturnType<typeof bootstrapArchivePageData>>['dormantIdeas']
  }
}

export async function bootstrapSlice(
  supabase: SupabaseClient,
  userId: string,
  slice: AppStoreSlice
): Promise<SliceBootstrapResult> {
  switch (slice) {
    case 'synthesis': {
      const data = await bootstrapSynthesisPageData(supabase, userId)
      return { synthesis: { syntheses: data.syntheses, synthesisIdeas: data.ideas } }
    }
    case 'settings': {
      const data = await bootstrapSettingsPageData(supabase, userId)
      return { settings: { settingsForm: data.form } }
    }
    case 'archive': {
      const data = await bootstrapArchivePageData(supabase, userId)
      return { archive: { dormantIdeas: data.dormantIdeas } }
    }
    default: {
      const _exhaustive: never = slice
      return _exhaustive
    }
  }
}
