import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'
import type { PendingExtractionReview } from '@/lib/exploration/extraction-review'

export async function GET() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ sessions: [] as PendingExtractionReview[] })

  const { data, error } = await supabase
    .from('exploration_sessions')
    .select('id, idea_id, entry_angle, ended_at, status, extraction_output')
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .is('extraction_reviewed_at', null)
    .in('status', ['ending', 'completed'])
    .order('ended_at', { ascending: false })
    .limit(20)

  if (error) {
    console.error('[api/exploration/reviews/pending] failed:', error)
    return NextResponse.json({ sessions: [] as PendingExtractionReview[] })
  }

  const sessions: PendingExtractionReview[] = (data ?? []).map((row) => ({
    id: row.id as string,
    idea_id: (row.idea_id as string | null) ?? null,
    entry_angle: (row.entry_angle as string) ?? '',
    ended_at: (row.ended_at as string | null) ?? null,
    status: row.status as 'ending' | 'completed',
    ready: row.status === 'completed' && row.extraction_output != null,
  }))

  return NextResponse.json({ sessions })
}
