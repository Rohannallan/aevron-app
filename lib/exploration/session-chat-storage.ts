import type { MessageFeedback } from '@/lib/exploration/session-chat-types'
import {
  attachmentPreviewSrc,
  parseSessionAttachments,
  parseSessionMentions,
  type SessionAttachment,
  type SessionMention,
} from '@/lib/exploration/session-attachments'

function withClientPreviews(raw: unknown): SessionAttachment[] {
  const parsed = parseSessionAttachments(raw)
  if (!Array.isArray(raw)) return parsed
  return parsed.map((item, index) => {
    const row = raw[index]
    const extra = row && typeof row === 'object' ? (row as SessionAttachment) : item
    const previewUrl = attachmentPreviewSrc({
      ...item,
      previewUrl: extra.previewUrl ?? item.previewUrl,
      image_base64: extra.image_base64 ?? item.image_base64,
    })
    return previewUrl ? { ...item, previewUrl } : item
  })
}

const homeTurnKey = (sessionId: string) => `explorer_home_turn_${sessionId}`

export function stashHomeTurnExtras(
  sessionId: string,
  extras: { attachments: SessionAttachment[]; mentions: SessionMention[] }
): void {
  if (typeof window === 'undefined') return
  try {
    const attachments = withClientPreviews(extras.attachments)
    const mentions = parseSessionMentions(extras.mentions)
    if (!attachments.length && !mentions.length) return
    sessionStorage.setItem(homeTurnKey(sessionId), JSON.stringify({ attachments, mentions }))
  } catch {
    // ignore quota errors
  }
}

export function takeHomeTurnExtras(
  sessionId: string
): { attachments: SessionAttachment[]; mentions: SessionMention[] } | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = sessionStorage.getItem(homeTurnKey(sessionId))
    if (!raw) return null
    sessionStorage.removeItem(homeTurnKey(sessionId))
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    const row = parsed as { attachments?: unknown; mentions?: unknown }
    const attachments = withClientPreviews(row.attachments)
    const mentions = parseSessionMentions(row.mentions)
    if (!attachments.length && !mentions.length) return null
    return { attachments, mentions }
  } catch {
    return null
  }
}

const draftKey = (sessionId: string) => `explorer_draft_${sessionId}`
const pinsKey = (sessionId: string) => `explorer_pins_${sessionId}`
const feedbackKey = (sessionId: string) => `explorer_feedback_${sessionId}`
const lastReadKey = (sessionId: string) => `explorer_last_read_${sessionId}`

export function loadComposerDraft(sessionId: string): string {
  if (typeof window === 'undefined') return ''
  try {
    return localStorage.getItem(draftKey(sessionId)) ?? ''
  } catch {
    return ''
  }
}

export function saveComposerDraft(sessionId: string, text: string): void {
  if (typeof window === 'undefined') return
  try {
    if (!text.trim()) {
      localStorage.removeItem(draftKey(sessionId))
      return
    }
    localStorage.setItem(draftKey(sessionId), text)
  } catch {
    // ignore quota errors
  }
}

export function clearComposerDraft(sessionId: string): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.removeItem(draftKey(sessionId))
  } catch {
    // ignore
  }
}

export function loadPinnedIndices(sessionId: string): number[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem(pinsKey(sessionId))
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((n) => typeof n === 'number') : []
  } catch {
    return []
  }
}

export function savePinnedIndices(sessionId: string, indices: number[]): void {
  if (typeof window === 'undefined') return
  try {
    if (indices.length === 0) {
      localStorage.removeItem(pinsKey(sessionId))
      return
    }
    localStorage.setItem(pinsKey(sessionId), JSON.stringify(indices))
  } catch {
    // ignore
  }
}

export function loadMessageFeedback(sessionId: string): Record<number, MessageFeedback> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(feedbackKey(sessionId))
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, MessageFeedback>
    const out: Record<number, MessageFeedback> = {}
    for (const [key, value] of Object.entries(parsed)) {
      const index = Number(key)
      if (!Number.isNaN(index) && (value === 'up' || value === 'down' || value === null)) {
        out[index] = value
      }
    }
    return out
  } catch {
    return {}
  }
}

export function saveMessageFeedback(
  sessionId: string,
  feedback: Record<number, MessageFeedback>
): void {
  if (typeof window === 'undefined') return
  try {
    const keys = Object.keys(feedback)
    if (keys.length === 0) {
      localStorage.removeItem(feedbackKey(sessionId))
      return
    }
    localStorage.setItem(feedbackKey(sessionId), JSON.stringify(feedback))
  } catch {
    // ignore
  }
}

export function loadLastReadIndex(sessionId: string): number | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = localStorage.getItem(lastReadKey(sessionId))
    if (raw == null) return null
    const n = Number(raw)
    return Number.isNaN(n) ? null : n
  } catch {
    return null
  }
}

export function saveLastReadIndex(sessionId: string, index: number): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(lastReadKey(sessionId), String(index))
  } catch {
    // ignore
  }
}
