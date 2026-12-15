import { createClient } from '@/lib/supabase/server'
import { NextRequest, NextResponse } from 'next/server'
import { searchExplorationSessions } from '@/lib/exploration/universal-context/session-search'

export async function GET(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const q = req.nextUrl.searchParams.get('q')?.trim()
  if (!q || q.length < 2) return NextResponse.json({ results: [] })

  const results = await searchExplorationSessions(supabase, user.id, q, 5)

  return NextResponse.json({
    results: results.map((row) => ({
      id: row.session_id,
      entry_angle: row.entry_angle,
      session_summary: row.session_summary,
      turn_count: row.turn_count,
      started_at: row.started_at,
      status: row.status,
    })),
  })
}
