import type { SupabaseClient } from '@supabase/supabase-js'
import {
  buildThreadActivityBrief,
  formatThreadActivityBriefInjection,
} from '@/lib/threads/activity-brief'
import { resolveThreadDirectionForIdea } from '@/lib/threads/direction'
import {
  formatThreadResearchInjection,
  loadThreadResearchSummary,
} from '@/lib/threads/research-injection'
import { isThreadsResearchModelEnabled } from '@/lib/threads/research-flags'
import type { ThreadCapturePacket, ThreadActivityBrief } from '@/lib/threads/types'
import { snapshotWorldClock, type WorldClock } from '@/lib/world-clock'

export const THREAD_CONNECTOR_INSTRUCTIONS = `THREAD CONTINUITY RULES:
When two ideas share the same thread_id, treat them as sequential states of one arc unless they make directly opposing claims that cannot both be true at the same time.
Ask "what moved between prior position and this one?" and "what remains unresolved given open tensions or subproblems?" — not "do these conflict?" by default.
thread_direction forward_move means refinement or next step in the arc — do NOT set contradiction=true for sequential improvement alone.
thread_direction consolidation means the capture is tightening an existing position (low centroid drift vs this thread's baseline) — still not a contradiction unless claims are mutually exclusive at the same time.
thread_direction pivot means a sharp direction change inside the same thread (high centroid drift vs baseline). Re-check for real mutual exclusion — a pivot can introduce claims that contradict earlier positions in the arc. Do NOT apply the forward_move blanket non-contradiction default.
If ideas are on different threads (or one is unthreaded), normal contradiction rules apply.
Use the activity brief: prefer active/hottest arcs as context; do not treat quiet/archived arcs as the thinker's frontier.`

export const THREAD_AGENT_INSTRUCTIONS = `THREAD CONTINUITY:
When a capture packet or activity brief is present, interpret the thinker's work inside those arcs.
Develop along the working question (or live question) and open subproblems / tensions when relevant. Do not restart an active arc from scratch.
Exploration projects are separate from capture threads — do not conflate them, except when this turn's instructions explicitly require setting state_delta.thread_proposal for silence synthesis (never write a capture-thread proposal sentence in the visible reply).`

type MembershipJoin = {
  thread_id: string
  position: number
  threads: {
    id: string
    title: string
    open_tensions: string[] | null
    live_question: string | null
    working_question?: string | null
    status: string
  } | null
}

function unwrapThread(
  join: MembershipJoin['threads']
): NonNullable<MembershipJoin['threads']> | null {
  if (!join) return null
  if (Array.isArray(join)) return (join[0] as MembershipJoin['threads']) ?? null
  return join
}

/** Load capture packet for an idea if it has thread membership. */
export async function loadThreadCapturePacket(
  supabase: SupabaseClient,
  userId: string,
  ideaId: string,
  captureText: string
): Promise<ThreadCapturePacket | null> {
  try {
    const { data, error } = await supabase
      .from('thread_memberships')
      .select(
        'thread_id, position, threads ( id, title, open_tensions, live_question, working_question, status )'
      )
      .eq('idea_id', ideaId)
      .eq('user_id', userId)
      .maybeSingle()

    if (error || !data) return null
    const row = data as unknown as MembershipJoin
    const thread = unwrapThread(row.threads)
    if (!thread || thread.status === 'archived') return null

    // Direction was classified + persisted at confirm time (Phase 8).
    // Packet load reads that value — does not recompute Decision C.
    const direction = await resolveThreadDirectionForIdea(
      supabase,
      row.thread_id,
      ideaId
    )

    const packet: ThreadCapturePacket = {
      capture_text: captureText,
      thread_id: row.thread_id,
      thread_position: row.position,
      thread_title: thread.title,
      prior_open_tensions: thread.open_tensions ?? [],
      thread_direction: direction.direction,
      live_question: thread.live_question,
    }

    if (isThreadsResearchModelEnabled()) {
      const summary = await loadThreadResearchSummary(
        supabase,
        userId,
        row.thread_id
      )
      packet.working_question =
        summary.working_question ?? thread.working_question ?? null
      packet.open_subproblems = summary.open_subproblems
      packet.working_conjectures_summary = summary.working_conjectures_summary
      packet.pending_entailed_c_count = summary.pending_entailed_c_count
      packet.prior_open_tensions = []
    }

    return packet
  } catch (err) {
    console.error('[threads/agent-context] load packet failed:', err)
    return null
  }
}

export function formatThreadCapturePacketInjection(
  packet: ThreadCapturePacket
): string {
  const research =
    isThreadsResearchModelEnabled() &&
    (packet.working_question != null ||
      (packet.open_subproblems?.length ?? 0) > 0 ||
      (packet.working_conjectures_summary?.length ?? 0) > 0)

  if (research) {
    return [
      'THREAD-CONTEXTUALIZED CAPTURE:',
      `thread_id: ${packet.thread_id}`,
      `thread_position: ${packet.thread_position}`,
      `thread_direction: ${packet.thread_direction}`,
      formatThreadResearchInjection({
        title: packet.thread_title,
        working_question: packet.working_question ?? null,
        working_conjectures: packet.working_conjectures_summary ?? [],
        open_subproblems: packet.open_subproblems ?? [],
        pending_entailed_c_count: packet.pending_entailed_c_count ?? 0,
      }),
      'Interpret this capture as evidence in the arc above — not an isolated node.',
    ].join('\n')
  }

  const tensions =
    packet.prior_open_tensions.length > 0
      ? packet.prior_open_tensions.map((t) => `- ${t}`).join('\n')
      : '- (none recorded yet)'

  return [
    'THREAD-CONTEXTUALIZED CAPTURE:',
    `thread_id: ${packet.thread_id}`,
    `thread_title: ${packet.thread_title}`,
    `thread_position: ${packet.thread_position}`,
    `thread_direction: ${packet.thread_direction}`,
    packet.live_question ? `live_question: ${packet.live_question}` : null,
    'prior_open_tensions:',
    tensions,
    'Interpret this capture as a move in the arc above — not an isolated node.',
  ]
    .filter(Boolean)
    .join('\n')
}

export async function loadThreadActivityInjection(
  supabase: SupabaseClient,
  userId: string,
  clock: WorldClock = snapshotWorldClock()
): Promise<{ brief: ThreadActivityBrief; injection: string }> {
  try {
    const brief = await buildThreadActivityBrief(supabase, userId, clock)
    return {
      brief,
      injection: formatThreadActivityBriefInjection(brief, clock),
    }
  } catch (err) {
    console.error('[threads/agent-context] activity brief failed:', err)
    return {
      brief: {
        active: [],
        quiet: [],
        archived_count: 0,
        hottest_thread_id: null,
      },
      injection: '',
    }
  }
}

/** Safe string for system prompts — empty if nothing to say. */
export async function fetchThreadContinuityInjection(
  supabase: SupabaseClient,
  userId: string,
  clock?: WorldClock
): Promise<string | null> {
  if (process.env.THREADS_CLASSIFY_ENABLED === 'false') return null
  const { injection } = await loadThreadActivityInjection(supabase, userId, clock)
  if (!injection) return null
  return `${injection}\n\n${THREAD_AGENT_INSTRUCTIONS}`
}

export function formatSharedThreadPairNote(
  packetA: ThreadCapturePacket | null,
  packetB: ThreadCapturePacket | null
): string | null {
  if (!packetA || !packetB) return null
  if (packetA.thread_id !== packetB.thread_id) {
    return `THREAD PAIR NOTE: Idea A is on "${packetA.thread_title}" (pos ${packetA.thread_position}); Idea B is on "${packetB.thread_title}" (pos ${packetB.thread_position}). Different arcs — normal cross-idea rules apply; consider cross-thread link only if insight warrants it.`
  }
  const earlier = Math.min(packetA.thread_position, packetB.thread_position)
  const later = Math.max(packetA.thread_position, packetB.thread_position)
  // Prefer the later capture's direction (the move that just landed).
  const laterPacket =
    packetA.thread_position >= packetB.thread_position ? packetA : packetB
  return `THREAD PAIR NOTE: Both ideas are on the same arc "${packetA.thread_title}" (positions ${earlier} → ${later}). thread_direction of the later capture: ${laterPacket.thread_direction}. Ask what moved between them. Sequential refinement (forward_move / consolidation) is not a contradiction; a pivot warrants re-checking mutual exclusion.`
}

/** Append continuity block to system segment list (no-op if null/empty). */
export function pushThreadContinuity(
  systemSegments: string[],
  injection: string | null | undefined,
  extraInstructions?: string
): void {
  if (!injection?.trim()) return
  systemSegments.push(injection)
  if (extraInstructions) systemSegments.push(extraInstructions)
}
