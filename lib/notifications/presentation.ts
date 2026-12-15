import type {
  Notification,
  NotificationTier,
  NotificationType,
} from '@/lib/notifications/types'

export function notificationTier(n: Notification): NotificationTier {
  if (n.type === 'contradiction') return 'needs_response'
  if (n.type === 'thought_evolution' && n.payload?.kind === 'retraction') {
    return 'needs_response'
  }
  if (
    n.type === 'thread_pm_update' &&
    (n.payload?.action === 'mark_delivered' || n.payload?.action === 'mark_archived')
  ) {
    return 'needs_response'
  }
  if (
    n.type === 'new_development' ||
    n.type === 'new_version' ||
    (n.type === 'thread_pm_update' &&
      (n.payload?.action === 'action_item_add' || n.payload?.action === 'action_item_toggle'))
  ) {
    return 'routine'
  }
  return 'notable'
}

export function notificationLabel(type: NotificationType): string {
  switch (type) {
    case 'new_development':
    case 'new_version':
      return 'Development'
    case 'contradiction':
      return 'Contradiction'
    case 'thought_evolution':
      return 'Thought evolution'
    case 'thread_formation':
      return 'New thread'
    case 'thread_pm_update':
      return 'Thread update'
    case 'cross_thread':
      return 'Cross-thread'
    case 'explorer_session':
      return 'Explorer'
  }
}

export function notificationTag(n: Notification): string {
  if (n.type === 'new_development') return 'dev'
  if (n.type === 'new_version') return 'v+'
  if (n.type === 'contradiction') return 'in-thread'
  if (n.type === 'thought_evolution') {
    return n.payload?.kind === 'retraction' ? 'retract' : 'reconcile'
  }
  if (n.type === 'thread_formation') return 'thread'
  if (n.type === 'thread_pm_update') {
    const action = typeof n.payload?.action === 'string' ? n.payload.action : 'pm'
    return action.replace(/_/g, ' ')
  }
  if (n.type === 'cross_thread') return 'cross'
  return 'session'
}

export function notificationHref(n: Notification): string | null {
  switch (n.type) {
    case 'thread_formation':
    case 'thread_pm_update':
      return n.thread_id ? `/threads?thread=${n.thread_id}` : '/threads'
    case 'cross_thread': {
      const other =
        typeof n.payload?.target_thread_id === 'string'
          ? n.payload.target_thread_id
          : typeof n.payload?.source_thread_id === 'string'
            ? n.payload.source_thread_id
            : null
      if (n.thread_id) {
        return other && other !== n.thread_id
          ? `/threads?thread=${n.thread_id}&also=${other}`
          : `/threads?thread=${n.thread_id}`
      }
      return '/threads'
    }
    case 'thought_evolution':
      if (n.session_id) return `/exploration/${n.session_id}`
      if (n.thread_id) return `/threads?thread=${n.thread_id}`
      return n.idea_id ? `/graph?highlight=${n.idea_id}` : null
    case 'explorer_session':
      return n.session_id ? `/exploration/${n.session_id}` : '/exploration'
    case 'contradiction':
      if (n.thread_id) return `/threads?thread=${n.thread_id}`
      return '/graph?filter=contradictions'
    case 'new_development':
    case 'new_version':
      if (n.thread_id) return `/threads?thread=${n.thread_id}`
      if (n.idea_id) return `/graph?highlight=${n.idea_id}`
      return null
  }
}

export function notificationAccent(tier: NotificationTier): string {
  if (tier === 'needs_response') return '#ef4444'
  if (tier === 'notable') return '#a78bfa'
  return '#64748b'
}

export function notificationTierHeading(tier: NotificationTier): string {
  if (tier === 'needs_response') return 'Needs a look'
  if (tier === 'notable') return 'Notable'
  return 'Routine'
}

export function notificationDestinationHint(
  n: Notification,
  opts?: { ideaOnDashboard?: boolean }
): string {
  if (
    (n.type === 'new_development' || n.type === 'new_version') &&
    opts?.ideaOnDashboard
  ) {
    return 'Open idea'
  }
  switch (n.type) {
    case 'thread_formation':
    case 'thread_pm_update':
    case 'cross_thread':
      return 'Open thread'
    case 'thought_evolution':
      if (n.session_id) return 'Open session'
      if (n.thread_id) return 'Open thread'
      return 'View on map'
    case 'explorer_session':
      return 'Open session'
    case 'contradiction':
      return n.thread_id ? 'Open thread' : 'View on map'
    case 'new_development':
    case 'new_version':
      return n.thread_id ? 'Open thread' : 'View on map'
  }
}

const TIER_ORDER: Record<NotificationTier, number> = {
  needs_response: 0,
  notable: 1,
  routine: 2,
}

export function sortNotificationsForInbox(items: Notification[]): Notification[] {
  return [...items].sort((a, b) => {
    const tierDiff = TIER_ORDER[notificationTier(a)] - TIER_ORDER[notificationTier(b)]
    if (tierDiff !== 0) return tierDiff
    return Date.parse(b.created_at) - Date.parse(a.created_at)
  })
}
