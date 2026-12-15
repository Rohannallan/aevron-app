import { redirect } from 'next/navigation'
import { connection } from 'next/server'
import { getUser } from '@/lib/auth/get-user'
import { createClient } from '@/lib/supabase/server'
import { THREAD_LIST_SELECT } from '@/lib/threads/list'
import { computeThreadRiskBatch } from '@/lib/threads/risk'
import { isThreadsResearchModelEnabled } from '@/lib/threads/research-flags'
import type { ThreadListItem } from '@/lib/threads/types'
import { loadWorldClockForUser } from '@/lib/world-clock'
import ThreadsManageClient from '../_components/ThreadsManageClient'
import type { AvailableIdea } from '../_components/thread-home-shared'

const MANAGE_THREAD_LIMIT = 200
const MANAGE_IDEA_LIMIT = 200

export default async function ThreadsManagePage() {
  await connection()
  const user = await getUser()
  if (!user) redirect('/login')

  const supabase = await createClient()
  const { data: threads, error } = await supabase
    .from('threads')
    .select(THREAD_LIST_SELECT)
    .eq('user_id', user.id)
    .order('last_activity_at', { ascending: false })
    .limit(MANAGE_THREAD_LIMIT)

  if (error) {
    console.error('[threads/manage]', error.message)
  }

  const threadRows = threads ?? []
  const threadIds = threadRows.map((t) => t.id as string)
  const researchEnabled = isThreadsResearchModelEnabled()

  const [{ data: recentIdeas }, { data: memberships }, riskById] = await Promise.all([
    supabase
      .from('ideas')
      .select('id, raw_content, created_at, is_parent, is_child, parent_idea_id')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(MANAGE_IDEA_LIMIT),
    supabase.from('thread_memberships').select('idea_id').eq('user_id', user.id),
    loadWorldClockForUser(supabase, user.id).then((clock) =>
      computeThreadRiskBatch(supabase, threadIds, clock)
    ),
  ])

  const threadedIds = new Set(
    (memberships ?? []).map((m) => m.idea_id as string)
  )
  const availableIdeas: AvailableIdea[] = (recentIdeas ?? [])
    .filter((idea) => !threadedIds.has(idea.id as string))
    .map((idea) => ({
      id: idea.id as string,
      raw_content: (idea.raw_content as string) ?? '',
      created_at: idea.created_at as string,
      is_parent: idea.is_parent === true,
      is_child: idea.is_child === true,
      parent_idea_id: (idea.parent_idea_id as string | null) ?? null,
    }))

  const threadItems: ThreadListItem[] = threadRows.map((t) => {
    const risk = riskById.get(t.id as string)
    return {
      id: t.id as string,
      title: t.title as string,
      live_question: (t.live_question as string | null) ?? null,
      working_question: (t.working_question as string | null) ?? null,
      open_tensions: (t.open_tensions as string[] | null) ?? [],
      resolved_fronts: (t.resolved_fronts as string[] | null) ?? [],
      capture_count: (t.capture_count as number) ?? 0,
      status: t.status as string,
      priority: (t.priority as string) ?? 'normal',
      target_date: (t.target_date as string | null) ?? null,
      declared: t.declared === true,
      declared_at: (t.declared_at as string | null) ?? null,
      last_activity_at: t.last_activity_at as string,
      synthesis_updated_at: (t.synthesis_updated_at as string | null) ?? null,
      at_risk: risk?.atRisk === true,
      risk_tension_age_days: risk?.tensionAgeDays ?? null,
      risk_pivot_ratio: risk?.pivotToResolutionRatio ?? null,
      days_until_target: risk?.daysUntilTarget ?? null,
    }
  })

  return (
    <ThreadsManageClient
      threads={threadItems}
      availableIdeas={availableIdeas}
      researchModelEnabled={researchEnabled}
      loadError={
        error
          ? 'Could not load threads yet. Apply migrations if this is a fresh env.'
          : null
      }
    />
  )
}
