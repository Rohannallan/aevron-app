import type { SupabaseClient } from '@supabase/supabase-js'
import { getAnthropic } from '@/lib/anthropic/client'
import {
  buildCognitiveMapInjection,
  buildLanguageInjection,
  buildThoughtEvolutionInjection,
  fetchThinkerContext,
} from '@/lib/agents/cognitive-map-context'
import { isThreadsResearchModelEnabled } from '@/lib/threads/research-flags'
import { truncateAtBoundary } from '@/lib/threads/truncate'
import type { CaptureNovelty } from '@/lib/threads/types'

export type { CaptureNovelty }

const MODEL = 'claude-sonnet-4-6'
const MAX_MEMBERS_IN_PROMPT = 14
/** Cap for per-capture judgment strings (reasoning + resolved_tension). */
const JUDGMENT_FIELD_MAX = 280

/** Cognitive calibration for within-thread state — same stack as output agents. */
export const THREAD_SYNTHESIS_COGNITIVE_INSTRUCTIONS = `Write live_question, open_tensions, and resolved_fronts in this thinker's voice and grain — match thinking_style and reasoning_direction. Prefer tensions that sit on active_frontier; do not invent fronts that land only in dead_zones. If an open tension collides with a core_resistance, name that collision explicitly. Linguistic calibration applies to phrasing: vocabulary_signature and prose_habits should be audible in the live_question without becoming pastiche.`

/** Per-capture judgment for the triggering idea only (Phase 9). */
export type CaptureJudgment = {
  /** Exact prior open_tensions item this capture closed, if any. */
  resolved_tension: string | null
  novelty: CaptureNovelty
  reasoning: string
}

export type ThreadSynthesisResult = {
  resolved_fronts: string[]
  open_tensions: string[]
  live_question: string
  /** Judgment about the triggering capture only — not the whole window. */
  capture_judgment: CaptureJudgment | null
}

export type RunThreadSynthesisArgs = {
  supabase: SupabaseClient
  userId: string
  threadId: string
  /** Idea that triggered this run (confirmed capture). */
  triggerIdeaId?: string | null
}

function normalizeList(value: unknown, max = 8): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => truncateAtBoundary(v, 280))
    .slice(0, max)
}

/**
 * Match model output to a tracked prior open_tension only.
 * Never keep free-text that wasn't already on the thread — resolved_tension
 * must name which tracked item closed, not invent a second justification.
 */
function matchPriorOpenTension(
  candidate: string,
  priorOpen: string[]
): string | null {
  if (!candidate.trim() || priorOpen.length === 0) return null
  const trimmed = candidate.trim()
  const exact = priorOpen.find((t) => t === trimmed)
  if (exact) return exact

  const lower = trimmed.toLowerCase()
  const fuzzy = priorOpen.find(
    (t) =>
      t.toLowerCase() === lower ||
      t.toLowerCase().includes(lower) ||
      lower.includes(t.toLowerCase().slice(0, 80))
  )
  return fuzzy ?? null
}

function parseCaptureJudgment(
  value: unknown,
  priorOpen: string[]
): CaptureJudgment | null {
  if (!value || typeof value !== 'object') return null
  const j = value as Record<string, unknown>
  const noveltyRaw = typeof j.novelty === 'string' ? j.novelty.trim() : ''
  if (
    noveltyRaw !== 'novel' &&
    noveltyRaw !== 'reinforcing' &&
    noveltyRaw !== 'redundant'
  ) {
    return null
  }
  if (typeof j.reasoning !== 'string' || !j.reasoning.trim()) return null
  const reasoning = truncateAtBoundary(j.reasoning, JUDGMENT_FIELD_MAX)
  if (!reasoning) return null

  let resolved_tension: string | null = null
  if (typeof j.resolved_tension === 'string' && j.resolved_tension.trim()) {
    const matched = matchPriorOpenTension(j.resolved_tension, priorOpen)
    // Persist the tracked prior text (not a truncated/rewritten model phrase).
    resolved_tension = matched
  }

  return {
    resolved_tension,
    novelty: noveltyRaw,
    reasoning,
  }
}

function parseSynthesisJson(
  raw: string,
  priorOpen: string[] = []
): ThreadSynthesisResult | null {
  const clean = raw.replace(/```json\n?|\n?```/g, '').trim()
  let parsed: unknown
  try {
    parsed = JSON.parse(clean)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null
  const o = parsed as Record<string, unknown>
  const live =
    typeof o.live_question === 'string'
      ? truncateAtBoundary(o.live_question, 500)
      : ''
  if (!live) return null
  return {
    resolved_fronts: normalizeList(o.resolved_fronts, 10),
    open_tensions: normalizeList(o.open_tensions, 8),
    live_question: live,
    capture_judgment: parseCaptureJudgment(o.capture_judgment, priorOpen),
  }
}

function sharpenIfUnchanged(
  next: ThreadSynthesisResult,
  previousQuestion: string | null,
  latestCapture: string
): ThreadSynthesisResult {
  if (!previousQuestion) return next
  const a = previousQuestion.trim().toLowerCase()
  const b = next.live_question.trim().toLowerCase()
  if (a !== b) return next
  const snippet = latestCapture.replace(/\s+/g, ' ').trim().slice(0, 120)
  return {
    ...next,
    live_question: snippet
      ? `Given the latest move (“${snippet}${latestCapture.length > 120 ? '…' : ''}”), what concrete decision or unresolved fork should the next capture address?`
      : `What concrete next decision does this arc now force, beyond: ${previousQuestion}`,
  }
}

/**
 * Within-thread state synthesis — NOT the graph Synthesiser.
 * Uses thinker-model + linguistic extractor context like Connector / output agents.
 * Non-throwing: returns null on failure so callers can fire-and-forget safely.
 */
export async function runThreadSynthesis(
  args: RunThreadSynthesisArgs
): Promise<ThreadSynthesisResult | null> {
  if (isThreadsResearchModelEnabled()) return null

  const { supabase, userId, threadId, triggerIdeaId } = args

  try {
    const { data: thread, error: threadErr } = await supabase
      .from('threads')
      .select(
        'id, title, open_tensions, resolved_fronts, live_question, capture_count, status'
      )
      .eq('id', threadId)
      .eq('user_id', userId)
      .maybeSingle()

    if (threadErr || !thread || thread.status === 'archived') {
      if (threadErr) console.error('[thread-synthesis] load thread:', threadErr.message)
      return null
    }

    const { data: members, error: memErr } = await supabase
      .from('thread_memberships')
      .select('idea_id, position')
      .eq('thread_id', threadId)
      .order('position', { ascending: true })

    if (memErr || !members?.length) {
      if (memErr) console.error('[thread-synthesis] memberships:', memErr.message)
      return null
    }

    const ideaIds = members.map((m) => m.idea_id as string)
    const { data: ideas } = await supabase
      .from('ideas')
      .select('id, raw_content')
      .in('id', ideaIds)

    const contentById = new Map(
      (ideas ?? []).map((i) => [i.id as string, (i.raw_content as string) ?? ''])
    )

    const ordered = members.map((m) => ({
      position: m.position as number,
      idea_id: m.idea_id as string,
      content: contentById.get(m.idea_id as string) ?? '',
    }))

    const window = ordered.slice(-MAX_MEMBERS_IN_PROMPT)
    const latest = ordered[ordered.length - 1]
    const priorQuestion = (thread.live_question as string | null) ?? null
    const priorOpen = (thread.open_tensions as string[] | null) ?? []
    const priorResolved = (thread.resolved_fronts as string[] | null) ?? []

    const thinkerCtx = await fetchThinkerContext(supabase, userId).catch(() => null)
    const cognitiveMap = thinkerCtx?.cognitiveMap ?? null
    const linguisticProfile = thinkerCtx?.linguisticProfile ?? null
    const thoughtEvolution = thinkerCtx?.thoughtEvolution ?? null
    const preferredLanguage = thinkerCtx?.preferredLanguage
    const threadContinuityInjection = thinkerCtx?.threadContinuityInjection ?? null
    const worldClockInjection = thinkerCtx?.worldClockInjection ?? null

    const cognitiveInjection = [
      cognitiveMap ? buildCognitiveMapInjection(cognitiveMap) : null,
      threadContinuityInjection,
    ]
      .filter(Boolean)
      .join('\n\n')

    const languageInjection = buildLanguageInjection(
      linguisticProfile,
      'agent_calibrated',
      preferredLanguage
    )
    const thoughtEvolutionInjection = buildThoughtEvolutionInjection(
      thoughtEvolution,
      'agent'
    )

    const memberBlock = window
      .map(
        (m) =>
          `[pos ${m.position}] ${m.content.slice(0, 400)}${m.content.length > 400 ? '…' : ''}`
      )
      .join('\n\n')

    const system = `${worldClockInjection ? `${worldClockInjection}\n\n` : ''}You maintain THREAD STATE for one capture arc in Aevron — not a summary, not a cross-graph thesis.

Your job after each confirmed capture: update three aggregate fields, PLUS a judgment about the single triggering (latest) capture only.

1. resolved_fronts — tensions or questions earlier in the arc that later captures answered or closed. Short phrases. Drop items that are no longer relevant.
2. open_tensions — what remains unresolved AND specifically why (named friction, not a topic label). Example: "athlete communication vs drill load unresolved because no decision on session structure sequencing has been confirmed."
3. live_question — the single most specific thing this thread is pointing toward NOW. A concrete decision or tension the next capture should address. NOT a broad theme.
4. capture_judgment — about the TRIGGERING capture only (not the whole window):
   - resolved_tension: if this capture closed a specific item from Previous open_tensions, copy that item's text VERBATIM into resolved_tension; otherwise null. Do not invent a new phrase here — resolved_tension is an attribution pointer to a tracked tension, not free-text justification (novelty reasoning belongs only in reasoning).
   - novelty: one of "novel" | "reinforcing" | "redundant"
       - "novel" = added something the arc did not already contain
       - "reinforcing" = independent additional support for something already established (real value, lower novelty — NOT the same as redundant)
       - "redundant" = restates existing content without adding anything
   - reasoning: one short sentence explaining the novelty (and resolution, if any) judgment
     Keep reasoning to a complete sentence — do not trail off mid-clause.

CRITICAL: live_question MUST change / sharpen when a new capture is added. If the previous live_question is still listed below, you must NOT repeat it verbatim — refine it in light of the latest capture.
If resolved_tension is non-null, that item MUST NOT remain in open_tensions (move/reflect it into resolved_fronts as appropriate).

${THREAD_SYNTHESIS_COGNITIVE_INSTRUCTIONS}

${cognitiveInjection ? `\n${cognitiveInjection}` : ''}
${languageInjection ? `\n${languageInjection}` : ''}
${thoughtEvolutionInjection ? `\n${thoughtEvolutionInjection}` : ''}

Output ONLY raw JSON:
{
  "resolved_fronts": ["..."],
  "open_tensions": ["..."],
  "live_question": "...",
  "capture_judgment": {
    "resolved_tension": null,
    "novelty": "novel",
    "reasoning": "..."
  }
}`

    const trigger =
      triggerIdeaId != null
        ? ordered.find((m) => m.idea_id === triggerIdeaId) ?? latest
        : latest

    const userMsg = [
      `Thread title: ${thread.title}`,
      `Capture count: ${thread.capture_count}`,
      priorQuestion ? `Previous live_question: ${priorQuestion}` : 'Previous live_question: (none)',
      priorOpen.length
        ? `Previous open_tensions:\n${priorOpen.map((t) => `- ${t}`).join('\n')}`
        : 'Previous open_tensions: (none)',
      priorResolved.length
        ? `Previous resolved_fronts:\n${priorResolved.map((t) => `- ${t}`).join('\n')}`
        : 'Previous resolved_fronts: (none)',
      `\nOrdered captures (recent window):\n${memberBlock}`,
      trigger
        ? `\nTRIGGERING capture (position ${trigger.position}, idea_id ${trigger.idea_id}) — capture_judgment MUST describe this capture only:\n${trigger.content.slice(0, 600)}${trigger.content.length > 600 ? '…' : ''}`
        : '',
      latest && (!trigger || latest.idea_id !== trigger.idea_id)
        ? `\nLatest capture (position ${latest.position}) is also present — synthesis aggregate fields must still reflect what moved.`
        : latest
          ? `\nLatest capture (position ${latest.position}) is the trigger — synthesis must reflect what moved.`
          : '',
    ]
      .filter(Boolean)
      .join('\n')

    const msg = await getAnthropic().messages.create({
      model: MODEL,
      max_tokens: 1100,
      system,
      messages: [{ role: 'user', content: userMsg }],
    })

    const text = msg.content.find((b) => b.type === 'text')?.text ?? ''
    let result = parseSynthesisJson(text, priorOpen)
    if (!result) {
      console.error('[thread-synthesis] parse failed:', text.slice(0, 400))
      return null
    }

    result = sharpenIfUnchanged(result, priorQuestion, trigger?.content ?? latest?.content ?? '')

    // If the model named a resolved tension but left it in open_tensions, drop it.
    if (result.capture_judgment?.resolved_tension) {
      const closed = result.capture_judgment.resolved_tension
      result = {
        ...result,
        open_tensions: result.open_tensions.filter((t) => t !== closed),
      }
    }

    await supabase
      .from('thread_syntheses')
      .update({ is_latest: false })
      .eq('thread_id', threadId)
      .eq('user_id', userId)
      .eq('is_latest', true)

    const { error: insertErr } = await supabase.from('thread_syntheses').insert({
      thread_id: threadId,
      user_id: userId,
      resolved_fronts: result.resolved_fronts,
      open_tensions: result.open_tensions,
      live_question: result.live_question,
      trigger_idea_id: triggerIdeaId ?? trigger?.idea_id ?? latest?.idea_id ?? null,
      capture_count: (thread.capture_count as number) ?? ordered.length,
      is_latest: true,
      model: MODEL,
    })

    if (insertErr) {
      console.error('[thread-synthesis] insert history failed:', insertErr.message)
    }

    const now = new Date().toISOString()
    const { error: updateErr } = await supabase
      .from('threads')
      .update({
        resolved_fronts: result.resolved_fronts,
        open_tensions: result.open_tensions,
        live_question: result.live_question,
        synthesis_updated_at: now,
        last_activity_at: now,
        status: 'active',
      })
      .eq('id', threadId)
      .eq('user_id', userId)

    if (updateErr) {
      console.error('[thread-synthesis] thread update failed:', updateErr.message)
      return null
    }

    const judgmentIdeaId =
      triggerIdeaId ?? trigger?.idea_id ?? latest?.idea_id ?? null
    if (judgmentIdeaId && result.capture_judgment) {
      const { error: memJudgmentErr } = await supabase
        .from('thread_memberships')
        .update({
          resolved_tension: result.capture_judgment.resolved_tension,
          novelty: result.capture_judgment.novelty,
          judgment_reasoning: result.capture_judgment.reasoning,
        })
        .eq('thread_id', threadId)
        .eq('user_id', userId)
        .eq('idea_id', judgmentIdeaId)

      if (memJudgmentErr) {
        console.error(
          '[thread-synthesis] membership judgment update failed:',
          memJudgmentErr.message
        )
      }
    }

    console.log(
      '[thread-synthesis] thread=%s q=%s open=%d resolved=%d novelty=%s',
      threadId,
      result.live_question.slice(0, 60),
      result.open_tensions.length,
      result.resolved_fronts.length,
      result.capture_judgment?.novelty ?? 'null'
    )

    return result
  } catch (err) {
    console.error('[thread-synthesis] failed:', err)
    return null
  }
}

/** Fire-and-forget; never throws to caller. */
export function scheduleThreadSynthesis(args: RunThreadSynthesisArgs): void {
  void runThreadSynthesis(args).catch((err) => {
    console.error('[thread-synthesis] schedule error:', err)
  })
}

/** Resolve thread_id for an idea and schedule synthesis if membership exists. */
export async function scheduleThreadSynthesisForIdea(
  supabase: SupabaseClient,
  userId: string,
  ideaId: string
): Promise<void> {
  try {
    const { data } = await supabase
      .from('thread_memberships')
      .select('thread_id')
      .eq('idea_id', ideaId)
      .eq('user_id', userId)
      .maybeSingle()

    if (!data?.thread_id) return
    scheduleThreadSynthesis({
      supabase,
      userId,
      threadId: data.thread_id as string,
      triggerIdeaId: ideaId,
    })
  } catch (err) {
    console.error('[thread-synthesis] scheduleForIdea failed:', err)
  }
}
