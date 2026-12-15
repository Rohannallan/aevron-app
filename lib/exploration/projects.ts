import type { SessionState } from '@/app/agents/explorer-types'

export type ExplorationProjectStatus = 'active' | 'dormant' | 'resolved'

export type ExplorationProject = {
  id: string
  user_id: string
  title: string
  thesis: string | null
  summary: string | null
  open_questions: string[]
  status: ExplorationProjectStatus
  last_activity_at: string
  created_at: string
  updated_at: string
}

export type ExplorationProjectCard = ExplorationProject & {
  sessionCount: number
  activeSessionId: string | null
}

export const PROJECT_DORMANT_MS = 14 * 24 * 60 * 60 * 1000

function truncate(text: string, max: number): string {
  const trimmed = text.trim().replace(/\s+/g, ' ')
  if (trimmed.length <= max) return trimmed
  const slice = trimmed.slice(0, max)
  const lastSpace = slice.lastIndexOf(' ')
  const base = lastSpace > max * 0.55 ? slice.slice(0, lastSpace) : slice
  return `${base}…`
}

export function normalizeProjectText(text: string): string {
  return text.trim().toLowerCase().replace(/[^\w\s]/g, ' ').replace(/\s+/g, ' ')
}

export function tokenSet(text: string): Set<string> {
  const normalized = normalizeProjectText(text)
  const tokens = normalized.split(' ').filter((t) => t.length > 2)
  return new Set(tokens)
}

/** Jaccard similarity on word tokens — fast project matching. */
export function projectTextSimilarity(a: string, b: string): number {
  const setA = tokenSet(a)
  const setB = tokenSet(b)
  if (!setA.size || !setB.size) return 0

  let intersection = 0
  for (const token of setA) {
    if (setB.has(token)) intersection++
  }
  const union = setA.size + setB.size - intersection
  return union > 0 ? intersection / union : 0
}

export function deriveProjectTitle(entryAngle: string, sessionThesis?: string | null): string {
  const thesis = sessionThesis?.trim()
  if (thesis) return truncate(thesis, 120)
  return truncate(entryAngle, 120)
}

/**
 * User-facing copy must never say "the thinker" — that is internal agent vocabulary.
 * Prefer the person's display name; fall back to second-person "You" / "your".
 */
export function humanizeThinkerReference(
  text: string,
  displayName?: string | null
): string {
  const trimmed = text.trim()
  if (!trimmed) return trimmed

  const name = displayName?.trim()
  const hasName = Boolean(name && name.length > 1 && name.toLowerCase() !== 'there')
  const subject = hasName ? name! : 'You'
  const possessive = hasName ? `${name}'s` : 'your'

  return trimmed
    .replace(/\b[Tt]he thinker'?s\b/g, possessive)
    .replace(/\b[Tt]he thinker\b/g, subject)
}

export function deriveOpenQuestionsFromState(state: SessionState | null): string[] {
  if (!state) return []

  const questions = new Set<string>()

  const lastQ = state.last_explorer_question?.trim()
  if (lastQ && (state.explorer_question_ignored_count ?? 0) < 2) {
    questions.add(lastQ)
  }

  for (const thread of state.abandoned_threads ?? []) {
    if (!thread.inline_used && thread.topic?.trim()) {
      questions.add(thread.topic.trim())
    }
  }

  for (const contradiction of state.contradictions_flagged ?? []) {
    const trimmed = contradiction.trim()
    if (trimmed) questions.add(trimmed)
  }

  return [...questions].slice(0, 8)
}

export function deriveProjectStatus(
  lastActivityAt: string,
  openQuestions: string[],
  hasActiveSession: boolean,
  nowMs: number = Date.now()
): ExplorationProjectStatus {
  if (hasActiveSession) return 'active'
  if (!openQuestions.length) return 'resolved'

  const idleMs = nowMs - new Date(lastActivityAt).getTime()
  return idleMs >= PROJECT_DORMANT_MS ? 'dormant' : 'active'
}

export function serializeProjectBrief(project: ExplorationProject): string {
  const lines = [
    'PROJECT CONTEXT (ongoing work thread — use silently; do not recap unless directly relevant)',
    `Project: ${project.title}`,
  ]

  if (project.thesis?.trim()) {
    lines.push(`Thesis: ${truncate(project.thesis, 400)}`)
  }

  if (project.summary?.trim()) {
    lines.push(`Where it stands: ${truncate(project.summary, 600)}`)
  }

  if (project.open_questions.length > 0) {
    lines.push('Open questions:')
    for (const q of project.open_questions.slice(0, 6)) {
      lines.push(`- ${truncate(q, 200)}`)
    }
  }

  lines.push(
    'Treat this as background continuity across sessions. Weave it in naturally — never open with a project briefing.'
  )

  return lines.join('\n')
}
