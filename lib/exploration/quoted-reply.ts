import type { QuotedSelection } from '@/lib/exploration/session-chat-types'

/** Format a quote block for the composer when replying to selected text. */
export function formatQuotedReply(selection: QuotedSelection): string {
  const lines = selection.text.trim().split('\n')
  const quoted = lines.map((line) => `> ${line}`).join('\n')
  return `${quoted}\n\n`
}

/** Strip quote block prefix when sending if user didn't add their own text. */
export function buildMessageWithQuote(
  userText: string,
  selection: QuotedSelection | null | undefined
): string {
  const trimmed = userText.trim()
  if (!selection) return trimmed

  if (trimmed.startsWith('>')) return trimmed

  const quote = formatQuotedReply(selection).trimEnd()
  if (!trimmed) return quote
  return `${quote}\n\n${trimmed}`
}

/**
 * Split a persisted user message that begins with markdown-style `> quote`
 * lines into quote vs body for bubble rendering.
 */
export function parseQuotedMessageContent(content: string): {
  quoteLines: string[]
  body: string
} {
  const lines = content.replace(/\r\n/g, '\n').split('\n')
  const quoteLines: string[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (line.startsWith('> ')) {
      quoteLines.push(line.slice(2))
      i += 1
      continue
    }
    if (line === '>') {
      quoteLines.push('')
      i += 1
      continue
    }
    break
  }
  if (quoteLines.length > 0 && i < lines.length && lines[i].trim() === '') {
    i += 1
  }
  return {
    quoteLines,
    body: lines.slice(i).join('\n').trim(),
  }
}

export function buildQuotedSelectionInstruction(selection: QuotedSelection): string {
  return `QUOTED PASSAGE (mandatory focus):
The thinker selected this specific passage from a prior ${selection.role} message and is responding to it directly. Address this passage first — do not drift to unrelated themes.

"""
${selection.text.trim()}
"""`.trim()
}
