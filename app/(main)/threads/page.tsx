import { connection } from 'next/server'
import { redirect } from 'next/navigation'
import { getUser } from '@/lib/auth/get-user'
import { createClient } from '@/lib/supabase/server'
import { computeThreadRiskBatch } from '@/lib/threads/risk'
import { isThreadsResearchModelEnabled } from '@/lib/threads/research-flags'
import { loadThreadResearchListCounts } from '@/lib/threads/research-injection'
import { loadWorldClockForUser } from '@/lib/world-clock'
import ThreadsHomeClient, {
  type ThreadListItem,
  type TimelineItem,
} from './_components/ThreadsHomeClient'

export default async function ThreadsPage({
  searchParams,
}: {
  searchParams: Promise<{ thread?: string | string[]; also?: string | string[]; idea?: string | string[] }>
}) {
  await connection()
  const user = await getUser()
  if (!user) redirect('/login')

  const sp = await searchParams
  const initialDeepId =
    typeof sp.thread === 'string' && sp.thread.length > 0 ? sp.thread : null
  const initialFocusIdeaId =
    typeof sp.idea === 'string' && sp.idea.length > 0 ? sp.idea : null
  const initialAlsoId =
    typeof sp.also === 'string' && sp.also.length > 0 && sp.also !== initialDeepId
      ? sp.also
      : null

  const supabase = await createClient()
  const { data: threads, error } = await supabase
    .from('threads')
    .select(
      'id, title, live_question, working_question, working_question_source_idea_id, working_question_edited_at, open_tensions, resolved_fronts, capture_count, status, priority, target_date, declared, declared_at, last_activity_at, synthesis_updated_at'
    )
    .eq('user_id', user.id)
    .neq('status', 'archived')
    .neq('status', 'delivered')
    .order('last_activity_at', { ascending: false })
    .limit(50)

  if (error) {
    console.error('[threads/page]', error.message)
  }

  const threadRows = threads ?? []
  const threadIds = threadRows.map((t) => t.id as string)

  const researchEnabled = isThreadsResearchModelEnabled()

  const [
    { data: recentIdeas },
    { data: memberships },
    { data: allMemberships },
    riskById,
    researchCountsById,
  ] = await Promise.all([
    supabase
      .from('ideas')
      .select('id, raw_content, created_at, is_parent, is_child, parent_idea_id')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase.from('thread_memberships').select('idea_id').eq('user_id', user.id),
    threadIds.length
      ? supabase
          .from('thread_memberships')
          .select('thread_id, idea_id, position, confirmed_at, novelty, capture_role, literature_source, evidence_status, evidence_reason, question_stance, quote, source_idea_id')
          .eq('user_id', user.id)
          .in('thread_id', threadIds)
          .order('position', { ascending: true })
      : Promise.resolve({
          data: [] as Array<{
            thread_id: string
            idea_id: string
            position: number
            confirmed_at: string
            novelty: string | null
            capture_role: string | null
            literature_source: string | null
            evidence_status: string | null
            evidence_reason: string | null
            question_stance: string | null
            quote: string | null
            source_idea_id: string | null
          }>,
        }),
    loadWorldClockForUser(supabase, user.id).then((clock) =>
      computeThreadRiskBatch(supabase, threadIds, clock)
    ),
    researchEnabled && threadIds.length
      ? loadThreadResearchListCounts(supabase, user.id, threadIds)
      : Promise.resolve(new Map()),
  ])

  const timelineIdeaIds = [
    ...new Set((allMemberships ?? []).map((m) => m.idea_id as string)),
  ]
  let contentById = new Map<string, string>()
  if (timelineIdeaIds.length) {
    const { data: ideaRows } = await supabase
      .from('ideas')
      .select('id, raw_content')
      .in('id', timelineIdeaIds)
    contentById = new Map(
      (ideaRows ?? []).map((i) => [
        i.id as string,
        (i.raw_content as string) ?? '',
      ])
    )
  }

  const timelinesByThread = new Map<string, TimelineItem[]>()
  for (const m of allMemberships ?? []) {
    const tid = m.thread_id as string
    const list = timelinesByThread.get(tid) ?? []
    list.push({
      idea_id: m.idea_id as string,
      position: m.position as number,
      confirmed_at: m.confirmed_at as string,
      content: contentById.get(m.idea_id as string) ?? '',
      novelty:
        m.novelty === 'novel' ||
        m.novelty === 'reinforcing' ||
        m.novelty === 'redundant'
          ? m.novelty
          : null,
      capture_role:
        m.capture_role === 'support' ||
        m.capture_role === 'test' ||
        m.capture_role === 'literature' ||
        m.capture_role === 'fragment' ||
        m.capture_role === 'restates'
          ? m.capture_role
          : null,
      literature_source: (m.literature_source as string | null) ?? null,
      evidence_status:
        m.evidence_status === 'candidate' || m.evidence_status === 'out' || m.evidence_status === 'in'
          ? m.evidence_status
          : 'in',
      evidence_reason: (m.evidence_reason as string | null) ?? null,
      question_stance:
        m.question_stance === 'supports' ||
        m.question_stance === 'tests' ||
        m.question_stance === 'contradicts' ||
        m.question_stance === 'mentions'
          ? m.question_stance
          : null,
      quote: (m.quote as string | null) ?? null,
      source_idea_id: (m.source_idea_id as string | null) ?? null,
    })
    timelinesByThread.set(tid, list)
  }

  const threadedIds = new Set(
    (memberships ?? []).map((m) => m.idea_id as string)
  )
  const availableIdeas = (recentIdeas ?? [])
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
    const counts = researchCountsById.get(t.id as string)
    return {
      id: t.id as string,
      title: t.title as string,
      live_question: (t.live_question as string | null) ?? null,
      working_question: (t.working_question as string | null) ?? null,
      working_question_source_idea_id:
        (t.working_question_source_idea_id as string | null) ?? null,
      working_question_edited_at:
        (t.working_question_edited_at as string | null) ?? null,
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
      ...(researchEnabled && counts
        ? {
            pending_entailed_c_count: counts.pending_entailed_c_count,
            open_subproblems_count: counts.open_subproblems_count,
            working_conjectures_count: counts.working_conjectures_count,
          }
        : {}),
    }
  })

  const initialTimelines: Record<string, TimelineItem[]> = {}
  for (const t of threadItems) {
    initialTimelines[t.id] = timelinesByThread.get(t.id) ?? []
  }

  return (
    <ThreadsHomeClient
      threads={threadItems}
      initialTimelines={initialTimelines}
      availableIdeas={availableIdeas}
      initialDeepId={initialDeepId}
      initialFocusIdeaId={initialFocusIdeaId}
      initialAlsoId={initialAlsoId}
      researchModelEnabled={researchEnabled}
      loadError={
        error
          ? 'Could not load threads yet. Apply migrations if this is a fresh env.'
          : null
      }
    />
  )
}
