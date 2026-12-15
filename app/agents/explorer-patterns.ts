import type { PatternNote, SessionState } from '@/app/agents/explorer-types'
import type { ElevationLevel } from '@/app/agents/explorer-turn-types'

const STOP_WORDS = new Set([
  'because',
  'however',
  'therefore',
  'although',
  'another',
  'through',
  'between',
  'against',
  'without',
  'something',
  'everything',
  'nothing',
  'someone',
  'everyone',
  'anyone',
])

function extractKeyPhrases(message: string): string[] {
  const phrases: string[] = []
  const sentences = message
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter(Boolean)

  for (const sentence of sentences) {
    const titlePhraseMatches = sentence.matchAll(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})\b/g)
    for (const match of titlePhraseMatches) {
      phrases.push(match[1].toLowerCase())
    }

    const wordMatches = sentence.matchAll(/\b[a-zA-Z]{7,}\b/g)
    for (const match of wordMatches) {
      const word = match[0].toLowerCase()
      if (!STOP_WORDS.has(word)) {
        phrases.push(word)
      }
    }
  }

  return [...new Set(phrases)].slice(0, 10)
}

export function updateTopicFrequency(
  message: string,
  state: SessionState
): Record<string, number> {
  const updated = { ...state.topics_circled }
  for (const phrase of extractKeyPhrases(message)) {
    updated[phrase] = (updated[phrase] ?? 0) + 1
  }
  return updated
}

export async function detectPatterns(
  message: string,
  state: SessionState
): Promise<{ patternNotes: PatternNote[]; updatedTopics: Record<string, number> }> {
  const updatedTopics = updateTopicFrequency(message, state)
  // Vocabulary frequency is telemetry, not evidence that an issue is unresolved.
  // Contradiction candidates now use the turn's state delta and argument ledger.
  // Do not run detached user-scoped state writes alongside turn persistence.
  return { patternNotes: [], updatedTopics }
}

export function serializePatternNotes(
  notes: PatternNote[],
  elevation: ElevationLevel = 'full'
): string {
  if (notes.length === 0) return ''
  if (elevation === 'none') return ''

  const lines = [
    'UNVALIDATED PATTERN CANDIDATES — check premises, shared scope, current relevance, and prior resolutions. Repeated vocabulary alone is not an unresolved issue.',
  ]
  for (const note of notes) {
    lines.push(`- ${note.content}`)
  }

  return lines.join('\n')
}
