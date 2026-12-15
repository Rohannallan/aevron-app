import type { RetrievedIdeaRef } from '@/lib/exploration/retrieved-ideas'

export type MessageFeedback = 'up' | 'down' | null

export type QuotedSelection = {
  text: string
  messageIndex: number
  role: 'user' | 'assistant'
}

export type ChatMessage = {
  id?: string
  role: 'user' | 'assistant'
  content: string
  /** Shared turn number for the user/assistant pair (from session_messages). */
  turnNumber?: number
  retrievedIdeas?: RetrievedIdeaRef[]
  createdAt?: string
  streamStatus?: string | null
  pinned?: boolean
  feedback?: MessageFeedback
  attachments?: import('@/lib/exploration/session-attachments').AttachmentReceipt[]
}

export type SendMessageOptions = {
  quotedSelection?: QuotedSelection | null
  turnAction?: 'normal' | 'regenerate' | 'continue'
  /** Delete messages from this turn number onward before sending (edit-resend) */
  replaceFromTurn?: number
  skipOptimisticUser?: boolean
  attachments?: import('@/lib/exploration/session-attachments').SessionAttachment[]
  mentions?: import('@/lib/exploration/session-attachments').SessionMention[]
}
