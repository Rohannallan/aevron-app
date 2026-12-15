import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createManualThread } from '@/lib/threads/create'
import { isThreadsResearchModelEnabled } from '@/lib/threads/research-flags'

/** Active inquiries for the import / Explorer picker. */
export async function GET() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  if (!isThreadsResearchModelEnabled()) {
    return NextResponse.json({ enabled: false, threads: [] })
  }

  const { data, error } = await supabase
    .from('threads')
    .select('id, title, working_question')
    .eq('user_id', user.id)
    .eq('status', 'active')
    .order('last_activity_at', { ascending: false })
    .limit(40)

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })

  return NextResponse.json({
    enabled: true,
    threads: (data ?? []).map((row) => ({
      id: row.id as string,
      title: (row.title as string) ?? 'Untitled inquiry',
      working_question: (row.working_question as string | null) ?? null,
    })),
  })
}

/** Create a continuity thread manually; optionally attach existing thoughts. */
export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let body: { title?: unknown; ideaIds?: unknown }
  try {
    body = (await request.json()) as { title?: unknown; ideaIds?: unknown }
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const title = typeof body.title === 'string' ? body.title : ''
  const ideaIds = Array.isArray(body.ideaIds)
    ? body.ideaIds.filter((id): id is string => typeof id === 'string')
    : []

  const result = await createManualThread({
    supabase,
    userId: user.id,
    title,
    ideaIds,
  })

  if (!result.ok || !result.threadId) {
    return NextResponse.json(
      { error: result.error ?? 'Create failed' },
      { status: 400 }
    )
  }

  const { data: thread } = await supabase
    .from('threads')
    .select(
      'id, title, live_question, open_tensions, resolved_fronts, capture_count, status, priority, target_date, declared, declared_at, last_activity_at, synthesis_updated_at'
    )
    .eq('id', result.threadId)
    .eq('user_id', user.id)
    .maybeSingle()

  return NextResponse.json({
    thread: thread
      ? {
          ...thread,
          priority: thread.priority ?? 'normal',
          target_date: thread.target_date ?? null,
          declared: thread.declared === true,
          declared_at: thread.declared_at ?? null,
          at_risk: false,
          risk_tension_age_days: null,
          risk_pivot_ratio: null,
        }
      : null,
    attached: result.attached,
    skipped: result.skipped,
  })
}
