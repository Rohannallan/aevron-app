import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { loadThreadArcEdges } from '@/lib/threads/edges'
import { loadThreadCrossLinks } from '@/lib/threads/cross-links'
import {
  acceptForkProposal,
  dismissForkProposal,
  getPendingForkProposal,
  splitThreadAtPosition,
} from '@/lib/threads/fork'
import {
  addIdeasToThread,
  moveIdeaToThread,
  removeIdeaFromThread,
} from '@/lib/threads/manage'
import {
  addThreadActionItem,
  declareThread,
  listThreadActionItems,
  markThreadArchived,
  markThreadDelivered,
  setThreadActionItemDone,
  setThreadPriority,
  setThreadTargetDate,
} from '@/lib/threads/pm'
import { computeThreadRisk } from '@/lib/threads/risk'
import { loadDevelopmentsForThreadIdeas } from '@/lib/threads/developments'
import { loadWorldClockForUser } from '@/lib/world-clock'
import { setWorkingQuestionUserEdit } from '@/lib/threads/working-question-db'
import { loadThreadInquiryState } from '@/lib/threads/entailed-c-load'
import {
  applyEntailedClaimVerdict,
  pinThreadConjecture,
  unpinThreadConjecture,
} from '@/lib/threads/entailed-c-verdict'
import { closeThreadSubproblem } from '@/lib/threads/subproblems'
import { clipPassageOnThread, setMembershipEvidence, setMembershipStance } from '@/lib/threads/source-loop'
import { isThreadsResearchModelEnabled } from '@/lib/threads/research-flags'
import type { ThreadPriority } from '@/lib/threads/types'

/** Latest completed thread state — never blocks on in-flight synthesis. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ threadId: string }> }
) {
  const { threadId } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data: thread, error } = await supabase
    .from('threads')
    .select(
      'id, title, live_question, working_question, working_question_source_idea_id, working_question_edited_at, pinned_conjecture_id, open_tensions, resolved_fronts, capture_count, status, priority, target_date, declared, declared_at, completion_note, last_activity_at, synthesis_updated_at'
    )
    .eq('id', threadId)
    .eq('user_id', user.id)
    .maybeSingle()

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  if (!thread) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const { data: memberships } = await supabase
    .from('thread_memberships')
    .select('idea_id, position, confirmed_at, novelty, capture_role, literature_source, evidence_status, evidence_reason, question_stance, quote, source_idea_id')
    .eq('thread_id', threadId)
    .order('position', { ascending: true })

  const ideaIds = (memberships ?? []).map((m) => m.idea_id as string)
  let ideasById = new Map<string, string>()
  if (ideaIds.length) {
    const { data: ideas } = await supabase
      .from('ideas')
      .select('id, raw_content')
      .in('id', ideaIds)
    ideasById = new Map(
      (ideas ?? []).map((i) => [i.id as string, (i.raw_content as string) ?? ''])
    )
  }

  const [edges, crossLinks, forkProposal, risk, actionItemsResult, developmentsByIdea, inquiryState] =
    await Promise.all([
      loadThreadArcEdges(supabase, ideaIds, ideasById),
      loadThreadCrossLinks(supabase, threadId, user.id),
      getPendingForkProposal(supabase, user.id, threadId),
      loadWorldClockForUser(supabase, user.id).then((clock) =>
        computeThreadRisk(supabase, threadId, clock)
      ),
      listThreadActionItems({ supabase, userId: user.id, threadId }),
      loadDevelopmentsForThreadIdeas(supabase, ideaIds),
      isThreadsResearchModelEnabled()
        ? loadThreadInquiryState({
            supabase,
            userId: user.id,
            threadId,
          })
        : Promise.resolve(null),
    ])

  const timeline = (memberships ?? []).map((m) => ({
    idea_id: m.idea_id as string,
    position: m.position as number,
    confirmed_at: m.confirmed_at as string,
    content: ideasById.get(m.idea_id as string) ?? '',
    developments: developmentsByIdea.get(m.idea_id as string) ?? [],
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
  }))

  return NextResponse.json({
    thread,
    timeline,
    edges,
    crossLinks,
    forkProposal,
    risk,
    actionItems: actionItemsResult.ok ? (actionItemsResult.data ?? []) : [],
    // Always last completed — in-flight synthesis updates threads when done
    state: {
      live_question: thread.live_question,
      open_tensions: thread.open_tensions ?? [],
      resolved_fronts: thread.resolved_fronts ?? [],
      synthesis_updated_at: thread.synthesis_updated_at,
      ...(isThreadsResearchModelEnabled()
        ? {
            working_question: thread.working_question ?? null,
            working_question_source_idea_id:
              thread.working_question_source_idea_id ?? null,
            working_question_edited_at:
              thread.working_question_edited_at ?? null,
            pinned_conjecture_id: thread.pinned_conjecture_id ?? null,
            pending_entailed_claims:
              inquiryState?.pending_entailed_claims ?? [],
            working_conjectures: inquiryState?.working_conjectures ?? [],
            subproblems: inquiryState?.subproblems ?? [],
            closed_items: inquiryState?.closed_items ?? [],
          }
        : {}),
    },
  })
}

type PatchBody = {
  action?: string
  ideaId?: string
  ideaIds?: string[]
  toThreadId?: string
  title?: string
  proposalId?: string
  priority?: string
  targetDate?: string | null
  content?: string
  actionItemId?: string
  isDone?: boolean
  completionNote?: string
  splitPosition?: number
  workingQuestion?: string
  entailedClaimId?: string
  verdict?: string
  conjectureId?: string
  subproblemId?: string
  quote?: string
  stance?: string
  evidenceStatus?: string
  evidenceReason?: string
}

/** Mutate thread memberships / PM fields: add / remove / move; rename; declare; priority; delivery; action items. */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ threadId: string }> }
) {
  const { threadId } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let body: PatchBody
  try {
    body = (await request.json()) as PatchBody
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const action = body.action

  if (action === 'add') {
    const ideaIds = Array.isArray(body.ideaIds)
      ? body.ideaIds.filter((id): id is string => typeof id === 'string')
      : []
    if (!ideaIds.length) {
      return NextResponse.json({ error: 'ideaIds required' }, { status: 400 })
    }
    const result = await addIdeasToThread({
      supabase,
      userId: user.id,
      threadId,
      ideaIds,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'remove') {
    if (typeof body.ideaId !== 'string') {
      return NextResponse.json({ error: 'ideaId required' }, { status: 400 })
    }
    const result = await removeIdeaFromThread({
      supabase,
      userId: user.id,
      threadId,
      ideaId: body.ideaId,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'move') {
    if (typeof body.ideaId !== 'string' || typeof body.toThreadId !== 'string') {
      return NextResponse.json(
        { error: 'ideaId and toThreadId required' },
        { status: 400 }
      )
    }
    const result = await moveIdeaToThread({
      supabase,
      userId: user.id,
      fromThreadId: threadId,
      toThreadId: body.toThreadId,
      ideaId: body.ideaId,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'rename') {
    const title =
      typeof body.title === 'string' ? body.title.trim().slice(0, 200) : ''
    if (!title) {
      return NextResponse.json({ error: 'title required' }, { status: 400 })
    }
    const { error } = await supabase
      .from('threads')
      .update({ title })
      .eq('id', threadId)
      .eq('user_id', user.id)
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 })
    }
    return NextResponse.json({ ok: true, title })
  }

  if (action === 'split') {
    if (typeof body.splitPosition !== 'number') {
      return NextResponse.json(
        { error: 'splitPosition required' },
        { status: 400 }
      )
    }
    const result = await splitThreadAtPosition({
      supabase,
      userId: user.id,
      threadId,
      splitPosition: body.splitPosition,
      newTitle: typeof body.title === 'string' ? body.title : undefined,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'fork_accept') {
    const result = await acceptForkProposal({
      supabase,
      userId: user.id,
      threadId,
      proposalId:
        typeof body.proposalId === 'string' ? body.proposalId : undefined,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'fork_dismiss') {
    const result = await dismissForkProposal({
      supabase,
      userId: user.id,
      threadId,
      proposalId:
        typeof body.proposalId === 'string' ? body.proposalId : undefined,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'set_working_question') {
    if (typeof body.workingQuestion !== 'string') {
      return NextResponse.json({ error: 'workingQuestion required' }, { status: 400 })
    }
    const result = await setWorkingQuestionUserEdit({
      supabase,
      userId: user.id,
      threadId,
      text: body.workingQuestion,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'entailed_claim_verdict') {
    if (typeof body.entailedClaimId !== 'string') {
      return NextResponse.json({ error: 'entailedClaimId required' }, { status: 400 })
    }
    if (body.verdict !== 'keep' && body.verdict !== 'kill') {
      return NextResponse.json({ error: 'verdict must be keep or kill' }, { status: 400 })
    }
    const result = await applyEntailedClaimVerdict({
      supabase,
      userId: user.id,
      threadId,
      entailedClaimId: body.entailedClaimId,
      verdict: body.verdict,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'pin_conjecture') {
    if (typeof body.conjectureId !== 'string') {
      return NextResponse.json({ error: 'conjectureId required' }, { status: 400 })
    }
    const result = await pinThreadConjecture({
      supabase,
      userId: user.id,
      threadId,
      conjectureId: body.conjectureId,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'unpin_conjecture') {
    const result = await unpinThreadConjecture({
      supabase,
      userId: user.id,
      threadId,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'close_subproblem') {
    if (typeof body.subproblemId !== 'string') {
      return NextResponse.json({ error: 'subproblemId required' }, { status: 400 })
    }
    const result = await closeThreadSubproblem({
      supabase,
      userId: user.id,
      threadId,
      subproblemId: body.subproblemId,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'declare') {
    const result = await declareThread({
      supabase,
      userId: user.id,
      threadId,
      targetDate:
        body.targetDate === null
          ? null
          : typeof body.targetDate === 'string'
            ? body.targetDate
            : undefined,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'set_priority') {
    const priority = body.priority as ThreadPriority
    const result = await setThreadPriority({
      supabase,
      userId: user.id,
      threadId,
      priority,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'set_target_date') {
    const targetDate =
      body.targetDate === null
        ? null
        : typeof body.targetDate === 'string'
          ? body.targetDate
          : undefined
    if (targetDate === undefined) {
      return NextResponse.json(
        { error: 'targetDate required (YYYY-MM-DD or null)' },
        { status: 400 }
      )
    }
    const result = await setThreadTargetDate({
      supabase,
      userId: user.id,
      threadId,
      targetDate,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'mark_delivered') {
    const result = await markThreadDelivered({
      supabase,
      userId: user.id,
      threadId,
      completionNote:
        typeof body.completionNote === 'string' ? body.completionNote : '',
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'mark_archived') {
    const result = await markThreadArchived({
      supabase,
      userId: user.id,
      threadId,
      completionNote:
        typeof body.completionNote === 'string' ? body.completionNote : '',
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'action_item_add') {
    if (typeof body.content !== 'string') {
      return NextResponse.json({ error: 'content required' }, { status: 400 })
    }
    const result = await addThreadActionItem({
      supabase,
      userId: user.id,
      threadId,
      content: body.content,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'action_item_toggle') {
    if (typeof body.actionItemId !== 'string' || typeof body.isDone !== 'boolean') {
      return NextResponse.json(
        { error: 'actionItemId and isDone required' },
        { status: 400 }
      )
    }
    const result = await setThreadActionItemDone({
      supabase,
      userId: user.id,
      threadId,
      actionItemId: body.actionItemId,
      isDone: body.isDone,
    })
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 })
    }
    return NextResponse.json(result)
  }

  if (action === 'clip_passage') {
    if (typeof body.ideaId !== 'string' || typeof body.quote !== 'string' || typeof body.stance !== 'string') {
      return NextResponse.json({ error: 'ideaId, quote, and stance required' }, { status: 400 })
    }
    const result = await clipPassageOnThread({
      supabase,
      userId: user.id,
      threadId,
      sourceIdeaId: body.ideaId,
      quote: body.quote,
      stance: body.stance as 'supports' | 'tests' | 'contradicts' | 'mentions',
    })
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 })
    return NextResponse.json(result)
  }

  if (action === 'set_evidence_status') {
    if (typeof body.ideaId !== 'string' || (body.evidenceStatus !== 'candidate' && body.evidenceStatus !== 'in' && body.evidenceStatus !== 'out')) {
      return NextResponse.json({ error: 'ideaId and evidenceStatus required' }, { status: 400 })
    }
    const result = await setMembershipEvidence({
      supabase,
      userId: user.id,
      threadId,
      ideaId: body.ideaId,
      status: body.evidenceStatus,
      reason: body.evidenceReason,
    })
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 })
    return NextResponse.json(result)
  }

  if (action === 'set_question_stance') {
    if (typeof body.ideaId !== 'string' || typeof body.stance !== 'string') {
      return NextResponse.json({ error: 'ideaId and stance required' }, { status: 400 })
    }
    const result = await setMembershipStance({
      supabase,
      userId: user.id,
      threadId,
      ideaId: body.ideaId,
      stance: body.stance as 'supports' | 'tests' | 'contradicts' | 'mentions',
    })
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 })
    return NextResponse.json(result)
  }

  return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
}
