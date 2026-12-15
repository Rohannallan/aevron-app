import { getAnthropic } from '@/lib/anthropic/client'

const CHUNK_MAX_WORDS = 1500
const CHUNK_MAX_COUNT = 5

export function splitIntoChunks(text: string): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length <= CHUNK_MAX_WORDS) return [text]

  const boundaries = [
    /\n#{1,6}\s+/,
    /\n[A-Z][A-Z\s]{4,}\n/,
    /\n---+\n/,
    /\n\*\*\*+\n/,
    /\n\n/,
  ]

  let segments: string[] = [text]
  for (const boundary of boundaries) {
    segments = segments.flatMap((s) => s.split(boundary).filter(Boolean))
  }

  const chunks: string[] = []
  let current = ''
  let currentWords = 0

  for (const segment of segments) {
    const segWords = segment.trim().split(/\s+/).filter(Boolean).length
    if (currentWords + segWords > CHUNK_MAX_WORDS && current) {
      chunks.push(current.trim())
      current = segment
      currentWords = segWords
      if (chunks.length >= CHUNK_MAX_COUNT) break
    } else {
      current += (current ? '\n\n' : '') + segment
      currentWords += segWords
    }
  }
  if (current && chunks.length < CHUNK_MAX_COUNT) {
    chunks.push(current.trim())
  }

  return chunks.slice(0, CHUNK_MAX_COUNT)
}

export async function extractIdeasFromChunk(
  chunk: string,
  instruction?: string,
  cognitiveContext?: string
): Promise<string[]> {
  const anthropic = getAnthropic()

  const system = [
    'You extract atomic ideas, claims, and arguments from text.',
    "Return a JSON array of strings. Each string is one distinct idea in the thinker's own words.",
    'Minimum 30 characters per idea. Maximum 10 ideas per chunk.',
    'Return ONLY the JSON array. No preamble, no markdown fences.',
    cognitiveContext ? `\nThinker context (use to prioritise what matters):\n${cognitiveContext}` : '',
  ]
    .filter(Boolean)
    .join('\n')

  const user = [instruction ? `Focus on: ${instruction}\n\n` : '', `Text:\n"${chunk}"`].join('')

  const response = await anthropic.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 1000,
    system,
    messages: [{ role: 'user', content: user }],
  })

  const text = response.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')

  try {
    const clean = text.replace(/```json|```/g, '').trim()
    const parsed = JSON.parse(clean)
    if (Array.isArray(parsed)) {
      return parsed.filter((s) => typeof s === 'string' && s.length >= 30)
    }
    return []
  } catch {
    return []
  }
}

export const CHUNKING_THRESHOLD_WORDS = 1500
export const CHUNKING_MAX_WORDS = CHUNK_MAX_WORDS * CHUNK_MAX_COUNT
