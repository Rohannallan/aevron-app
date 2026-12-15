export const NOTIFICATION_TYPES = [
  'new_development',
  'new_version',
  'contradiction',
  'thought_evolution',
  'thread_formation',
  'thread_pm_update',
  'cross_thread',
  'explorer_session',
] as const

export type NotificationType = (typeof NOTIFICATION_TYPES)[number]

export type NotificationTier = 'needs_response' | 'notable' | 'routine'

export type NotificationPayload = Record<string, unknown>

export type Notification = {
  id: string
  user_id?: string
  idea_id: string | null
  development_id: string | null
  thread_id: string | null
  session_id: string | null
  type: NotificationType
  message: string
  payload: NotificationPayload
  is_read: boolean
  created_at: string
}

export type InsertNotificationInput = {
  userId: string
  type: NotificationType
  message: string
  ideaId?: string | null
  developmentId?: string | null
  threadId?: string | null
  sessionId?: string | null
  payload?: NotificationPayload
}

export function isNotificationType(value: unknown): value is NotificationType {
  return (
    typeof value === 'string' &&
    (NOTIFICATION_TYPES as readonly string[]).includes(value)
  )
}

export function parseNotification(row: Record<string, unknown>): Notification | null {
  if (typeof row.id !== 'string') return null
  if (!isNotificationType(row.type)) return null
  if (typeof row.message !== 'string') return null
  const payload =
    row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
      ? (row.payload as NotificationPayload)
      : {}
  return {
    id: row.id,
    user_id: typeof row.user_id === 'string' ? row.user_id : undefined,
    idea_id: typeof row.idea_id === 'string' ? row.idea_id : null,
    development_id: typeof row.development_id === 'string' ? row.development_id : null,
    thread_id: typeof row.thread_id === 'string' ? row.thread_id : null,
    session_id: typeof row.session_id === 'string' ? row.session_id : null,
    type: row.type,
    message: row.message,
    payload,
    is_read: row.is_read === true,
    created_at: typeof row.created_at === 'string' ? row.created_at : '',
  }
}
