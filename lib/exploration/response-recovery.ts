import type { ChatMessage } from './session-chat-types'
import type { TurnStreamStatus } from './turn-stream'

export type ResponseAttempt = NonNullable<TurnStreamStatus['attempt']>

/** Never mistake the latest answer from an older/replaced turn for this reply. */
export function findRecoverableResponse(messages: ChatMessage[], attempt: ResponseAttempt): ChatMessage | null {
  return messages.find((message) => message.id === attempt.assistantMessageId &&
    message.turnNumber === attempt.turnNumber && message.role === 'assistant' &&
    (message.streamStatus === 'complete' || message.streamStatus === 'partial') &&
    Boolean(message.content.trim())) ?? null
}
