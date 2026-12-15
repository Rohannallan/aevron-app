import type { SupabaseClient } from '@supabase/supabase-js'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'

export type ArchiveDormantIdeaRow = {
  id: string
  raw_content: string
  themes: string[] | null
  status: string
  created_at: string
  updated_at: string
}

export type ArchivePageSnapshot = {
  dormantIdeas: ArchiveDormantIdeaRow[]
}

export async function bootstrapArchivePageData(
  supabase: SupabaseClient,
  userId: string
): Promise<ArchivePageSnapshot> {
  const { data, error } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('id, raw_content, themes, status, created_at, updated_at')
      .eq('user_id', userId)
      .eq('status', 'dormant')
  ).order('updated_at', { ascending: false })

  if (error) {
    console.error('[bootstrapArchivePageData]', error.message)
    return { dormantIdeas: [] }
  }

  return {
    dormantIdeas: (data ?? []) as ArchiveDormantIdeaRow[],
  }
}
