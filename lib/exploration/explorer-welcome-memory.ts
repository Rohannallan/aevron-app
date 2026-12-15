import type { SessionState } from '@/app/agents/explorer-types'
import type { ExtractionOutput } from '@/app/agents/explorer-types'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getAnthropic } from '@/lib/anthropic/client'
import { relativeTimePhrase } from '@/lib/exploration/memory-time'

const WELCOME_MODEL = 'claude-haiku-4-5-20251001'

export type WelcomeSessionSource = {
  id: string
  entry_angle: string
  entry_type: string
  started_at: string
  ended_at: string | null
  turn_count: number
  status?: string
  session_summary: string | null
  state: SessionState | null
  extraction_output: ExtractionOutput | null
}

export type WelcomeMessage = {
  role: string
  content: string
  turn_number: number
}

function capitalizeWhen(when: string): string {
  return when.charAt(0).toUpperCase() + when.slice(1)
}

function truncate(text: string, max: number): string {
  const trimmed = text.trim()
  if (trimmed.length <= max) return trimmed
  const slice = trimmed.slice(0, max)
  const lastSpace = slice.lastIndexOf(' ')
  const base = lastSpace > max * 0.6 ? slice.slice(0, lastSpace) : slice
  return `${base}…`
}

function buildTranscript(messages: WelcomeMessage[]): string {
  return messages
    .map((message) => {
      const label = message.role === 'user' ? 'Thinker' : 'AEVRON'
      return `Turn ${message.turn_number} [${label}]: ${message.content}`
    })
    .join('\n')
}

function formatSessionSummaryAsMemory(when: string, summary: string): string {
  const sentences = summary
    .trim()
    .split(/(?<=[.?!])\s+/)
    .filter(Boolean)
    .slice(0, 2)
  const body = sentences.join(' ')
  if (!body) return `${capitalizeWhen(when)}, you were still exploring that thread.`
  if (/^you\b/i.test(body)) {
    return `${capitalizeWhen(when)}, ${body.charAt(0).toLowerCase()}${body.slice(1)}`
  }
  return `${capitalizeWhen(when)}, ${body}`
}

function formatThesisAsMemory(when: string, thesis: string): string {
  const trimmed = thesis.trim()
  if (/^you\b/i.test(trimmed)) {
    return `${capitalizeWhen(when)}, ${trimmed.charAt(0).toLowerCase()}${trimmed.slice(1)}`
  }
  return `${capitalizeWhen(when)}, you landed on ${trimmed.endsWith('.') ? trimmed : `${trimmed}.`}`
}

function extractTopicLabel(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return ''
  const firstSentence = trimmed.split(/(?<=[.?!])\s+/)[0]?.trim() ?? trimmed
  const candidate = firstSentence.length <= 72 ? firstSentence : trimmed
  return candidate.replace(/\s+/g, ' ').trim()
}

function buildFromStateAndMessages(
  when: string,
  state: SessionState | null,
  messages: WelcomeMessage[]
): string | null {
  if (state?.contradictions_flagged?.length) {
    const tension = state.contradictions_flagged.at(-1)!.trim()
    return `${capitalizeWhen(when)}, a tension surfaced around ${tension}.`
  }

  if (state?.current_focus?.trim()) {
    return `${capitalizeWhen(when)}, your thinking was centered on ${state.current_focus.trim()}.`
  }

  if (state?.key_conclusions?.length) {
    const conclusion = state.key_conclusions.at(-1)!.trim()
    return `${capitalizeWhen(when)}, you moved toward ${conclusion}.`
  }

  const topTopics = Object.entries(state?.topics_circled ?? {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([topic]) => topic)

  if (topTopics.length >= 2) {
    return `${capitalizeWhen(when)}, you kept returning to ${topTopics[0]} and ${topTopics[1]}.`
  }
  if (topTopics.length === 1) {
    return `${capitalizeWhen(when)}, you kept returning to ${topTopics[0]}.`
  }

  const userMessages = messages
    .filter((message) => message.role === 'user')
    .map((message) => message.content.trim())
    .filter(Boolean)

  const lastUser = userMessages.at(-1)
  if (lastUser && lastUser.length > 12) {
    const topic = extractTopicLabel(lastUser)
    const verb = lastUser.endsWith('?') ? 'questioning' : 'exploring'
    return `${capitalizeWhen(when)}, you were ${verb} ${topic.endsWith('?') ? topic : `${topic}.`}`
  }

  return null
}

async function generateWelcomeMemoryLine(
  transcript: string,
  entryAngle: string,
  state: SessionState | null
): Promise<string | null> {
  try {
    const stateHints = [
      state?.current_focus ? `Current focus: ${state.current_focus}` : null,
      state?.key_conclusions?.length
        ? `Conclusions: ${state.key_conclusions.slice(-2).join('; ')}`
        : null,
      state?.contradictions_flagged?.length
        ? `Tensions: ${state.contradictions_flagged.slice(-2).join('; ')}`
        : null,
    ]
      .filter(Boolean)
      .join('\n')

    const response = await getAnthropic().messages.create({
      model: WELCOME_MODEL,
      max_tokens: 120,
      system:
        'You write one sentence for a personal thinking workspace home screen. Be specific to what was actually discussed. Second person. No greeting, no title, no quotes around the sentence.',
      messages: [
        {
          role: 'user',
          content: `Opening thought: "${entryAngle.slice(0, 280)}"
${stateHints ? `\nSession state:\n${stateHints}\n` : ''}
Transcript:
${transcript.slice(0, 4500)}

Write exactly one sentence (max 32 words) capturing what the thinker was working through and what still felt open. Start with "you" lowercase.`,
        },
      ],
    })

    const line = response.content.find((block) => block.type === 'text')?.text?.trim()
    if (!line) return null
    return line.replace(/^["']|["']$/g, '')
  } catch (error) {
    console.error('[explorer-welcome-memory] generate failed:', error)
    return null
  }
}

/**
 * Pick the session that best represents "where you left off".
 */
export function pickWelcomeSession(
  sessions: WelcomeSessionSource[]
): WelcomeSessionSource | null {
  if (!sessions.length) return null

  const withHistory = sessions.find(
    (session) => session.turn_count > 0 || Boolean(session.session_summary?.trim())
  )
  return withHistory ?? null
}

/**
 * Build the memory line from what was actually discussed — summary, thesis,
 * live session state, transcript, or a focused LLM line for in-progress sessions.
 */
export async function resolveWelcomeMemoryDetail(
  supabase: SupabaseClient,
  session: WelcomeSessionSource
): Promise<string | null> {
  const when = relativeTimePhrase(session.started_at)

  if (session.session_summary?.trim()) {
    return formatSessionSummaryAsMemory(when, session.session_summary)
  }

  const thesis = session.extraction_output?.session_thesis?.trim()
  if (thesis) {
    return formatThesisAsMemory(when, thesis)
  }

  if (session.turn_count <= 0) {
    return null
  }

  const { data: messages } = await supabase
    .from('session_messages')
    .select('role, content, turn_number')
    .eq('session_id', session.id)
    .order('turn_number', { ascending: true })
    .limit(24)

  const orderedMessages = (messages ?? []) as WelcomeMessage[]

  if (orderedMessages.length >= 2) {
    const transcript = buildTranscript(orderedMessages)
    const generated = await generateWelcomeMemoryLine(
      transcript,
      session.entry_angle,
      session.state
    )
    if (generated) {
      const normalized = generated.replace(/^you\b/i, 'you')
      return `${capitalizeWhen(when)}, ${normalized}`
    }
  }

  return buildFromStateAndMessages(when, session.state, orderedMessages)
}
