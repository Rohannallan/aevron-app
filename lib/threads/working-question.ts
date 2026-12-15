import { truncateAtBoundary } from '@/lib/threads/truncate'

const QUESTION_START =
  /^(how|why|what|whether|is|are|can|should|could|would|do|does|did|will|when|where|who|which)\b/i

const LITERATURE_HINT =
  /\b(doi:|https?:\/\/|et al\.|arxiv|pubmed|nejm|jama|lancet|sec filing|mckinsey|gartner|forrester|bcg|bain|10\.\d{4,}\/)/i

export type WorkingQuestionCandidate = {
  ideaId: string
  content: string
  position: number
}

/**
 * Pick the best default working question from ordered captures.
 * Prefer explicit questions; else earliest capture text.
 */
export function pickWorkingQuestionFromCaptures(
  ordered: WorkingQuestionCandidate[]
): { text: string; sourceIdeaId: string } | null {
  if (!ordered.length) return null

  const withText = ordered
    .map((row) => ({
      ...row,
      trimmed: row.content.replace(/\s+/g, ' ').trim(),
    }))
    .filter((row) => row.trimmed.length > 0)

  if (!withText.length) return null

  const questionLike = withText.filter(
    (row) => row.trimmed.endsWith('?') || QUESTION_START.test(row.trimmed)
  )

  const pick = questionLike[0] ?? withText[0]!
  const text = truncateAtBoundary(pick.trimmed, 500)
  if (!text) return null
  return { text, sourceIdeaId: pick.ideaId }
}

/** Normalize user edit before persist. */
export function normalizeWorkingQuestionInput(text: string): string | null {
  const trimmed = text.replace(/\s+/g, ' ').trim()
  if (!trimmed) return null
  return truncateAtBoundary(trimmed, 500)
}

export function isLiteratureCaptureHint(text: string): boolean {
  const t = text.trim()
  if (!t) return false
  if (LITERATURE_HINT.test(t)) return true
  if (/^\[[\d,\s]+\]/.test(t)) return true
  return false
}
