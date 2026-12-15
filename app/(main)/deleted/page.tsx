import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import DeletedPageClient from './_components/DeletedPageClient'

export default async function DeletedPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const [{ data: trashedIdeas }, { data: deletedSessions }] = await Promise.all([
    supabase
      .from('ideas')
      .select('id, raw_content, deletion_scheduled_at')
      .eq('user_id', user.id)
      .not('deletion_scheduled_at', 'is', null)
      .order('deletion_scheduled_at', { ascending: true }),
    supabase
      .from('exploration_sessions')
      .select('id, entry_angle, last_message_preview, turn_count, deleted_at')
      .eq('user_id', user.id)
      .not('deleted_at', 'is', null)
      .order('deleted_at', { ascending: false }),
  ])

  return (
    <DeletedPageClient
      ideas={trashedIdeas ?? []}
      sessions={(deletedSessions ?? []).map((row) => ({
        id: row.id as string,
        entry_angle: row.entry_angle as string,
        last_message_preview: (row.last_message_preview as string | null) ?? null,
        turn_count: (row.turn_count as number) ?? 0,
        deleted_at: row.deleted_at as string,
      }))}
    />
  )
}
