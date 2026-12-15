import type { SupabaseClient } from '@supabase/supabase-js'
import { rejectClaimLanguage } from '@/lib/claims/language'
import { truncateAtBoundary } from '@/lib/threads/truncate'
import type { CaptureRole } from '@/lib/threads/types'

export const MAX_OPEN_SUBPROBLEMS = 3
export const SUBPROBLEM_MAX_CHARS = 120
const SUBPROBLEM_MAX_WORDS = 18

const GAP_PATTERNS = [
  /\b(still unclear|unclear whether|open question|need to (figure|decide|know)|don't know|not sure whether)\b/i,
]

function tokenSet(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 3)
  )
}

function overlapRatio(a: string, b: string): number {
  const sa = tokenSet(a)
  const sb = tokenSet(b)
  if (sa.size < 2 || sb.size < 2) return 0
  let hit = 0
  for (const t of sa) {
    if (sb.has(t)) hit++
  }
  return hit / Math.min(sa.size, sb.size)
}

export function normalizeSubproblemKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function passesSubproblemLanguage(text: string): boolean {
  return rejectClaimLanguage(text, '', '', [], SUBPROBLEM_MAX_WORDS).ok
}

/**
 * Heuristic subproblem text from a capture — no LLM.
 * Returns null when nothing worth tracking or glib filter rejects.
 */
export function proposeSubproblemText(args: {
  captureText: string
  captureRole: CaptureRole | null
}): string | null {
  const text = args.captureText.replace(/\s+/g, ' ').trim()
  if (!text || args.captureRole === 'restates' || args.captureRole === 'literature') {
    return null
  }

  let candidate: string | null = null
  if (text.endsWith('?')) {
    candidate = text
  } else if (GAP_PATTERNS.some((re) => re.test(text))) {
    candidate = text
  } else if (args.captureRole === 'fragment' && text.length >= 24) {
    candidate = `What follows from: ${truncateAtBoundary(text, 80)}`
  }

  if (!candidate) return null

  const trimmed = truncateAtBoundary(candidate, SUBPROBLEM_MAX_CHARS)
  if (!trimmed || !passesSubproblemLanguage(trimmed)) return null
  return trimmed
}

async function loadOpenSubproblemKeys(
  supabase: SupabaseClient,
  threadId: string,
  userId: string
): Promise<Set<string>> {
  const { data } = await supabase
    .from('thread_subproblems')
    .select('text')
    .eq('thread_id', threadId)
    .eq('user_id', userId)
    .is('closed_at', null)

  const keys = new Set<string>()
  for (const row of data ?? []) {
    const text = (row.text as string | undefined)?.trim()
    if (text) keys.add(normalizeSubproblemKey(text))
  }
  return keys
}

async function countOpenSubproblems(
  supabase: SupabaseClient,
  threadId: string,
  userId: string
): Promise<number> {
  const { count } = await supabase
    .from('thread_subproblems')
    .select('id', { count: 'exact', head: true })
    .eq('thread_id', threadId)
    .eq('user_id', userId)
    .is('closed_at', null)
  return count ?? 0
}

export async function closeThreadSubproblem(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  subproblemId: string
  closedByCaptureId?: string | null
}): Promise<{ ok: boolean; error?: string }> {
  const { supabase, userId, threadId, subproblemId, closedByCaptureId } = args
  const now = new Date().toISOString()

  const { data: row, error } = await supabase
    .from('thread_subproblems')
    .select('id, text, closed_at')
    .eq('id', subproblemId)
    .eq('thread_id', threadId)
    .eq('user_id', userId)
    .maybeSingle()

  if (error || !row) return { ok: false, error: 'Subproblem not found' }
  if (row.closed_at) return { ok: true }

  const { error: updateErr } = await supabase
    .from('thread_subproblems')
    .update({
      closed_at: now,
      closed_by_capture_id: closedByCaptureId ?? null,
    })
    .eq('id', subproblemId)
    .eq('user_id', userId)

  if (updateErr) return { ok: false, error: updateErr.message }

  const { error: closedErr } = await supabase.from('thread_closed_items').insert({
    thread_id: threadId,
    user_id: userId,
    text: row.text as string,
    closed_by_capture_id: closedByCaptureId ?? null,
  })

  if (closedErr) {
    console.error('[thread-subproblems] closed_items insert failed:', closedErr.message)
  }

  return { ok: true }
}

async function autoCloseSubproblemsForTestCapture(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  triggerIdeaId: string
  captureText: string
}): Promise<void> {
  const { supabase, userId, threadId, triggerIdeaId, captureText } = args

  const { data: openRows } = await supabase
    .from('thread_subproblems')
    .select('id, text, capture_ids')
    .eq('thread_id', threadId)
    .eq('user_id', userId)
    .is('closed_at', null)

  for (const row of openRows ?? []) {
    const text = (row.text as string) ?? ''
    const captureIds = (row.capture_ids as string[]) ?? []
    const referenced =
      captureIds.includes(triggerIdeaId) || overlapRatio(captureText, text) >= 0.35
    if (!referenced) continue
    await closeThreadSubproblem({
      supabase,
      userId,
      threadId,
      subproblemId: row.id as string,
      closedByCaptureId: triggerIdeaId,
    })
  }
}

export async function runThreadSubproblems(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  triggerIdeaId?: string | null
  captureText?: string | null
}): Promise<void> {
  const { supabase, userId, threadId, triggerIdeaId } = args
  if (!triggerIdeaId) return

  let captureText = args.captureText?.trim() ?? ''
  if (!captureText) {
    const { data: idea } = await supabase
      .from('ideas')
      .select('raw_content')
      .eq('id', triggerIdeaId)
      .maybeSingle()
    captureText = ((idea?.raw_content as string | null) ?? '').trim()
  }
  if (!captureText) return

  const { data: membership } = await supabase
    .from('thread_memberships')
    .select('capture_role')
    .eq('thread_id', threadId)
    .eq('user_id', userId)
    .eq('idea_id', triggerIdeaId)
    .maybeSingle()

  const captureRole =
    membership?.capture_role === 'support' ||
    membership?.capture_role === 'test' ||
    membership?.capture_role === 'literature' ||
    membership?.capture_role === 'fragment' ||
    membership?.capture_role === 'restates'
      ? membership.capture_role
      : null

  if (captureRole === 'test') {
    await autoCloseSubproblemsForTestCapture({
      supabase,
      userId,
      threadId,
      triggerIdeaId,
      captureText,
    })
  }

  const proposed = proposeSubproblemText({
    captureText,
    captureRole,
  })
  if (!proposed) return

  const openCount = await countOpenSubproblems(supabase, threadId, userId)
  if (openCount >= MAX_OPEN_SUBPROBLEMS) return

  const existingKeys = await loadOpenSubproblemKeys(supabase, threadId, userId)
  if (existingKeys.has(normalizeSubproblemKey(proposed))) return

  const { error } = await supabase.from('thread_subproblems').insert({
    thread_id: threadId,
    user_id: userId,
    text: proposed,
    capture_ids: [triggerIdeaId],
  })

  if (error) {
    console.error('[thread-subproblems] insert failed:', error.message)
    return
  }

  console.log('[thread-subproblems] opened', { threadId, triggerIdeaId })
}
