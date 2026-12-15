import type { SupabaseClient } from '@supabase/supabase-js'
import {
  THREAD_ACTIVITY_BRIEF_ACTIVE_LIMIT,
  THREAD_ACTIVITY_BRIEF_QUIET_LIMIT,
  THREAD_ACTIVITY_WINDOW_MS,
} from '@/lib/threads/constants'
import { loadThreadCrossLinks } from '@/lib/threads/cross-links'
import { loadLatestStoredThreadDirections } from '@/lib/threads/direction'
import {
  formatThreadResearchInjection,
  loadThreadResearchSummaries,
} from '@/lib/threads/research-injection'
import { isThreadsResearchModelEnabled } from '@/lib/threads/research-flags'
import type {
  ThreadActivityBrief,
  ThreadActivityEntry,
  ThreadActivityLinkedThread,
  ThreadDirection,
  ThreadPriority,
  ThreadStatus,
} from '@/lib/threads/types'
import {
  calendarDaysUntil,
  formatTargetDateForPrompt,
  snapshotWorldClock,
  type WorldClock,
} from '@/lib/world-clock'

type ThreadRow = {
  id: string
  title: string
  live_question: string | null
  working_question?: string | null
  open_tensions: string[] | null
  capture_count: number
  status: ThreadStatus
  priority: string | null
  target_date: string | null
  declared: boolean | null
  last_activity_at: string
  synthesis_updated_at: string | null
}

/**
 * Max contribution of the volume term in activity_score (0.25 * min(1, n/20)).
 * Priority / urgency boosts reuse this magnitude — no new free-floating constants.
 */
const RANK_BOOST_SCALE = 0.25
const TRIGGER_EXCERPT_MAX = 120

function truncateTriggerExcerpt(text: string, max = TRIGGER_EXCERPT_MAX): string {
  const trimmed = text.trim().replace(/\s+/g, ' ')
  if (!trimmed) return ''
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max - 1)}…`
}

function formatStoredDirection(direction: ThreadDirection): string {
  return direction === 'forward_move' ? 'forward-move' : direction
}

function formatLinkedBriefClause(links: ThreadActivityLinkedThread[] | undefined): string {
  if (!links?.length) return ''
  const parts = links.map((link) =>
    link.trigger_excerpt
      ? `${link.title} (triggered by: "${link.trigger_excerpt}")`
      : link.title
  )
  return ` linked: ${parts.join('; ')}`
}

function activityScore(row: ThreadRow, nowMs: number): number {
  const last = new Date(row.last_activity_at).getTime()
  const synth = row.synthesis_updated_at
    ? new Date(row.synthesis_updated_at).getTime()
    : 0
  const latest = Math.max(last, synth)
  const ageMs = Math.max(0, nowMs - latest)
  const recency = Math.exp(-ageMs / THREAD_ACTIVITY_WINDOW_MS)
  const volume = Math.min(1, (row.capture_count ?? 0) / 20)
  return 0.75 * recency + 0.25 * volume
}

function priorityBoost(priority: ThreadPriority): number {
  return priority === 'high' ? RANK_BOOST_SCALE : 0
}

/**
 * Urgency over the same 14d horizon as THREAD_ACTIVITY_WINDOW_MS.
 * Calendar days in the thinker's timezone. Overdue → full boost;
 * within window → linear ramp; else 0.
 */
function urgencyBoost(targetDate: string | null, clock: WorldClock): number {
  if (!targetDate) return 0
  const daysUntil = calendarDaysUntil(targetDate, clock.localDate)
  if (daysUntil == null) return 0
  const windowDays = THREAD_ACTIVITY_WINDOW_MS / (24 * 60 * 60 * 1000)
  if (daysUntil < 0) return RANK_BOOST_SCALE
  if (daysUntil >= windowDays) return 0
  return RANK_BOOST_SCALE * (1 - daysUntil / windowDays)
}

function parsePriority(raw: string | null | undefined): ThreadPriority {
  if (raw === 'high' || raw === 'low' || raw === 'normal') return raw
  return 'normal'
}

function elevatedReason(
  pBoost: number,
  uBoost: number
): ThreadActivityEntry['elevated_reason'] | undefined {
  if (pBoost > 0 && uBoost > 0) return 'priority_urgency'
  if (pBoost > 0) return 'priority'
  if (uBoost > 0) return 'urgency'
  return undefined
}

async function loadOpenActionItemsByThread(
  supabase: SupabaseClient,
  userId: string,
  threadIds: string[]
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>()
  if (threadIds.length === 0) return out
  const { data, error } = await supabase
    .from('thread_action_items')
    .select('thread_id, content')
    .eq('user_id', userId)
    .eq('is_done', false)
    .in('thread_id', threadIds)
    .order('created_at', { ascending: true })
  if (error) {
    console.error('[threads/activity-brief] action items load failed:', error.message)
    return out
  }
  for (const row of data ?? []) {
    const tid = row.thread_id as string
    const content = ((row.content as string) ?? '').trim()
    if (!content) continue
    const list = out.get(tid) ?? []
    list.push(content)
    out.set(tid, list)
  }
  return out
}

/**
 * Build V1 thread activity brief for agents + Explorer.
 * On failure returns empty brief (agents continue without continuity).
 */
export async function buildThreadActivityBrief(
  supabase: SupabaseClient,
  userId: string,
  clock: WorldClock = snapshotWorldClock()
): Promise<ThreadActivityBrief> {
  const empty: ThreadActivityBrief = {
    active: [],
    quiet: [],
    archived_count: 0,
    hottest_thread_id: null,
  }

  try {
    const { data, error } = await supabase
      .from('threads')
      .select(
        'id, title, live_question, working_question, open_tensions, capture_count, status, priority, target_date, declared, last_activity_at, synthesis_updated_at'
      )
      .eq('user_id', userId)
      .order('last_activity_at', { ascending: false })
      .limit(50)

    if (error) {
      console.error('[threads/activity-brief]', error.message)
      return empty
    }

    const rows = (data ?? []) as ThreadRow[]
    let archived_count = 0
    const active: ThreadActivityEntry[] = []
    const quiet: ThreadActivityEntry[] = []

    for (const row of rows) {
      // Terminal states: delivered = intended completion; archived = abandoned/
      // superseded. Neither belongs in active nor quiet (stalled-attention) lists.
      // Silence synthesis only reads brief.active — excluding here also blocks
      // silence nudges on delivered threads.
      if (row.status === 'archived' || row.status === 'delivered') {
        archived_count += 1
        continue
      }

      const priority = parsePriority(row.priority)
      const target_date = row.target_date ?? null
      const declared = row.declared === true
      const activity_score = activityScore(row, clock.nowMs)
      const pBoost = priorityBoost(priority)
      const uBoost = urgencyBoost(target_date, clock)
      const rank_score = activity_score + pBoost + uBoost
      const last = new Date(row.last_activity_at).getTime()
      const inWindow = clock.nowMs - last <= THREAD_ACTIVITY_WINDOW_MS
      const elev = elevatedReason(pBoost, uBoost)
      // Quiet-but-high / quiet-but-urgent still surface in active (design Stage 2/5).
      const elevated = !inWindow && elev != null

      if (elevated) {
        console.log(
          `[threads/activity-brief] elevated thread=${row.id} reason=${elev}` +
            ` activity_score=${activity_score.toFixed(3)} rank_score=${rank_score.toFixed(3)}` +
            ` priority=${priority} target_date=${target_date ?? 'null'}`
        )
      }

      const entry: ThreadActivityEntry = {
        thread_id: row.id,
        title: row.title,
        live_question: row.live_question,
        working_question: row.working_question ?? null,
        open_tensions: (row.open_tensions ?? []).slice(0, 3),
        capture_count: row.capture_count,
        last_activity_at: row.last_activity_at,
        activity_score,
        rank_score,
        priority,
        target_date,
        declared,
        elevated_reason: elevated ? elev : undefined,
        status: inWindow || elevated ? 'active' : 'quiet',
      }

      if (entry.status === 'active') {
        active.push(entry)
      } else {
        quiet.push(entry)
      }
    }

    active.sort((a, b) => b.rank_score - a.rank_score)
    quiet.sort((a, b) => b.rank_score - a.rank_score)

    const activeTrim = active.slice(0, THREAD_ACTIVITY_BRIEF_ACTIVE_LIMIT)
    const quietTrim = quiet.slice(0, THREAD_ACTIVITY_BRIEF_QUIET_LIMIT)
    const hottest = activeTrim[0]?.thread_id ?? null

    if (isThreadsResearchModelEnabled()) {
      const researchIds = [...activeTrim, ...quietTrim].map((t) => t.thread_id)
      const researchByThread = await loadThreadResearchSummaries(
        supabase,
        userId,
        researchIds
      )
      for (const entry of [...activeTrim, ...quietTrim]) {
        const summary = researchByThread.get(entry.thread_id)
        if (!summary) continue
        entry.working_question =
          summary.working_question ?? entry.working_question ?? null
        entry.working_conjectures_summary = summary.working_conjectures_summary
        entry.open_subproblems = summary.open_subproblems
        entry.pending_entailed_c_count = summary.pending_entailed_c_count
      }
    }

    const declaredIds = [...activeTrim, ...quietTrim]
      .filter((t) => t.declared)
      .map((t) => t.thread_id)
    const actionItemsByThread = await loadOpenActionItemsByThread(
      supabase,
      userId,
      declaredIds
    )
    for (const entry of [...activeTrim, ...quietTrim]) {
      const items = actionItemsByThread.get(entry.thread_id)
      if (items?.length) entry.open_action_items = items
    }

    // Cross-links only among threads that made the active list (skip quiet/archived).
    const activeIds = new Set(activeTrim.map((t) => t.thread_id))
    const directions = await loadLatestStoredThreadDirections(
      supabase,
      activeTrim.map((t) => t.thread_id)
    )
    for (const entry of activeTrim) {
      const direction = directions.get(entry.thread_id)
      if (direction) entry.recent_direction = direction
    }

    const linksByThread = await Promise.all(
      activeTrim.map(async (entry) => {
        const links = await loadThreadCrossLinks(
          supabase,
          entry.thread_id,
          userId
        )
        const scoped = links.filter((l) => activeIds.has(l.otherThreadId))
        return { entry, scoped }
      })
    )
    const triggerIds = [
      ...new Set(
        linksByThread.flatMap(({ scoped }) => scoped.map((l) => l.triggerIdeaId))
      ),
    ]
    const triggerExcerptById = new Map<string, string>()
    if (triggerIds.length > 0) {
      const { data: triggerRows, error: triggerErr } = await supabase
        .from('ideas')
        .select('id, raw_content')
        .eq('user_id', userId)
        .in('id', triggerIds)
      if (triggerErr) {
        console.error(
          '[threads/activity-brief] trigger ideas load failed:',
          triggerErr.message
        )
      } else {
        for (const row of triggerRows ?? []) {
          const excerpt = truncateTriggerExcerpt((row.raw_content as string) ?? '')
          if (excerpt) triggerExcerptById.set(row.id as string, excerpt)
        }
      }
    }

    for (const { entry, scoped } of linksByThread) {
      const seen = new Set<string>()
      const linked: ThreadActivityLinkedThread[] = []
      for (const link of scoped) {
        if (seen.has(link.otherThreadId)) continue
        seen.add(link.otherThreadId)
        linked.push({
          title: link.otherThreadTitle,
          trigger_excerpt: triggerExcerptById.get(link.triggerIdeaId) ?? null,
        })
      }
      if (linked.length) {
        entry.linked_threads = linked
        entry.linked_thread_titles = linked.map((l) => l.title)
      }
    }

    return {
      active: activeTrim,
      quiet: quietTrim,
      archived_count,
      hottest_thread_id: hottest,
    }
  } catch (err) {
    console.error('[threads/activity-brief]', err)
    return empty
  }
}

/** Prompt block for agents / Explorer. Empty string if nothing to say. */
export function formatThreadActivityBriefInjection(
  brief: ThreadActivityBrief,
  clock: WorldClock = snapshotWorldClock()
): string {
  if (!brief.active.length && !brief.quiet.length) return ''

  const lines: string[] = [
    'THREAD CONTINUITY (capture arcs — not exploration projects):',
  ]

  if (brief.hottest_thread_id) {
    const hot = brief.active.find((t) => t.thread_id === brief.hottest_thread_id)
    if (hot) {
      const anchor =
        (isThreadsResearchModelEnabled()
          ? hot.working_question?.trim()
          : hot.live_question?.trim()) || hot.live_question?.trim()
      lines.push(
        `Hottest arc: "${hot.title}"` +
          (anchor
            ? isThreadsResearchModelEnabled()
              ? ` — working question: ${anchor}`
              : ` — live question: ${anchor}`
            : '') +
          (hot.priority === 'high' ? ' [priority=high]' : '') +
          (hot.target_date
            ? ` [${formatTargetDateForPrompt(hot.target_date, clock)}]`
            : '')
      )
    }
  }

  if (brief.active.length) {
    lines.push('Active threads:')
    for (const t of brief.active) {
      const researchBlock = isThreadsResearchModelEnabled()
        ? formatThreadResearchInjection({
            title: t.title,
            working_question: t.working_question ?? null,
            working_conjectures: t.working_conjectures_summary ?? [],
            open_subproblems: t.open_subproblems ?? [],
            pending_entailed_c_count: t.pending_entailed_c_count ?? 0,
          })
        : null
      const tensions =
        !isThreadsResearchModelEnabled() && t.open_tensions.length > 0
          ? ` open: ${t.open_tensions.join('; ')}`
          : ''
      const linked = formatLinkedBriefClause(
        t.linked_threads ??
          t.linked_thread_titles?.map((title) => ({
            title,
            trigger_excerpt: null,
          }))
      )
      const direction = t.recent_direction
        ? ` direction: ${formatStoredDirection(t.recent_direction)}`
        : ''
      const meta = [
        t.priority !== 'normal' ? `priority=${t.priority}` : null,
        formatTargetDateForPrompt(t.target_date, clock),
        t.elevated_reason ? `elevated=${t.elevated_reason}` : null,
      ]
        .filter(Boolean)
        .join(', ')
      lines.push(
        `- ${t.title} (n=${t.capture_count}, score=${t.activity_score.toFixed(2)}, rank=${t.rank_score.toFixed(2)}` +
          (meta ? `, ${meta}` : '') +
          `)` +
          direction +
          (!isThreadsResearchModelEnabled() && t.live_question
            ? ` Q: ${t.live_question}`
            : '') +
          tensions +
          linked
      )
      if (researchBlock) {
        lines.push(researchBlock)
      }
    }
  }

  if (brief.quiet.length) {
    lines.push('Quiet threads (available, do not treat as frontier):')
    for (const t of brief.quiet) {
      const meta = [
        t.priority !== 'normal' ? `priority=${t.priority}` : null,
        formatTargetDateForPrompt(t.target_date, clock),
      ]
        .filter(Boolean)
        .join(', ')
      lines.push(
        `- ${t.title} (n=${t.capture_count}, rank=${t.rank_score.toFixed(2)}` +
          (meta ? `, ${meta}` : '') +
          `)`
      )
    }
  }

  const stated: string[] = []
  for (const t of [...brief.active, ...brief.quiet]) {
    if (!t.open_action_items?.length) continue
    for (const item of t.open_action_items) {
      stated.push(`- [${t.title}] ${item}`)
    }
  }
  if (stated.length) {
    lines.push('STATED ACTION ITEMS (read-only — thinker-authored intent):')
    lines.push(...stated)
    lines.push(
      'Do not re-derive or re-suggest next steps already listed above. Do not invent new action items in the visible reply.'
    )
  }

  if (brief.archived_count > 0) {
    lines.push(`Archived threads: ${brief.archived_count} (omit from push).`)
  }

  lines.push(
    'Prefer interpreting new material inside active arcs. Sequential moves in-thread are not contradictions.'
  )

  return lines.join('\n')
}

/** Compact per-turn deadline overlay for Explorer's dynamic system layer. */
export function formatDeadlineStatusInjection(
  brief: ThreadActivityBrief | null | undefined,
  clock: WorldClock
): string {
  if (!brief) return ''
  const rows: string[] = []
  for (const t of [...brief.active, ...brief.quiet]) {
    const line = formatTargetDateForPrompt(t.target_date, clock)
    if (!line) continue
    rows.push(`- "${t.title}" ${line}`)
  }
  if (rows.length === 0) return ''
  return `DEADLINE STATUS (resolved against WORLD CLOCK):\n${rows.join('\n')}`
}
