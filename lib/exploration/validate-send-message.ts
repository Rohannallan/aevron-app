import type { SendMessageRequest } from '@/app/agents/explorer-types'
import {
  attachmentsHaveText,
  parseSessionAttachments,
  parseSessionMentions,
} from '@/lib/exploration/session-attachments'

export type ParsedSendMessage =
  | { ok: true; request: SendMessageRequest }
  | { ok: false; error: string }

export function validateSendMessageRequest(body: unknown): ParsedSendMessage {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid message request' }
  }
  const row = body as Record<string, unknown>
  if (row.content != null && typeof row.content !== 'string') {
    return { ok: false, error: 'Invalid message request' }
  }
  if (
    row.turn_action != null &&
    !['normal', 'regenerate', 'continue'].includes(row.turn_action as string)
  ) {
    return { ok: false, error: 'Invalid message request' }
  }
  if (
    row.replace_from_turn != null &&
    (!Number.isSafeInteger(row.replace_from_turn) || (row.replace_from_turn as number) < 1)
  ) {
    return { ok: false, error: 'Invalid message request' }
  }
  if (row.turn_action === 'regenerate' && row.replace_from_turn != null) {
    return { ok: false, error: 'Invalid message request' }
  }

  const attachments = parseSessionAttachments(row.attachments)
  const mentions = parseSessionMentions(row.mentions)
  const content = typeof row.content === 'string' ? row.content : ''
  const turnAction = row.turn_action as SendMessageRequest['turn_action']
  if (turnAction !== 'regenerate' && !content.trim() && !attachmentsHaveText(attachments)) {
    return { ok: false, error: 'Invalid message request' }
  }

  const quoted = row.quoted_selection
  let quoted_selection: SendMessageRequest['quoted_selection']
  if (quoted && typeof quoted === 'object') {
    const quote = quoted as Record<string, unknown>
    if (typeof quote.text === 'string' && quote.text.trim()) {
      quoted_selection = {
        text: quote.text,
        message_index:
          typeof quote.message_index === 'number' ? quote.message_index : undefined,
        role: quote.role === 'user' || quote.role === 'assistant' ? quote.role : undefined,
      }
    }
  }

  return {
    ok: true,
    request: {
      content,
      quoted_selection,
      turn_action: turnAction,
      replace_from_turn:
        typeof row.replace_from_turn === 'number' ? row.replace_from_turn : undefined,
      attachments: attachments.length ? attachments : undefined,
      mentions: mentions.length ? mentions : undefined,
    },
  }
}
