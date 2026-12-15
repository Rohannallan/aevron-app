import type { ExplorerNotificationSource } from '@/lib/exploration/explorer-welcome'

export type DashboardWelcome = {
  greeting: string
  lead: string
  detail: string | null
}

function timeGreeting(displayName: string | null): string {
  const hour = new Date().getHours()
  const period = hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'
  return displayName ? `Good ${period}, ${displayName}.` : `Good ${period}.`
}

function notificationLead(triggerType: string): string {
  switch (triggerType) {
    case 'unresolved_contradiction':
      return 'A tension on your map is unresolved.'
    case 'returning_idea':
      return 'An idea keeps coming back.'
    case 'new_connection_post_session':
      return 'Something changed while you were away.'
    case 'dense_cluster_no_synthesis':
      return 'Several captures may entail a thought you did not write.'
    case 'dormant_thinker':
      return "I've been thinking about something you left behind."
    default:
      return "Here's what's happening in your thinking."
  }
}

function truncate(text: string, max: number): string {
  const trimmed = text.trim()
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max - 1)}…`
}

export function buildDashboardWelcome({
  displayName,
  notification,
  hasBriefingItems,
  topHeadline,
  ideaCount,
}: {
  displayName: string | null
  notification?: ExplorerNotificationSource | null
  hasBriefingItems: boolean
  topHeadline?: string | null
  ideaCount: number
}): DashboardWelcome {
  const greeting = timeGreeting(displayName)

  if (notification?.message?.trim()) {
    return {
      greeting,
      lead: notificationLead(notification.trigger_type),
      detail: notification.message.trim(),
    }
  }

  if (topHeadline) {
    return {
      greeting,
      lead: hasBriefingItems ? 'Here\'s what changed.' : 'Your map is quiet.',
      detail: topHeadline,
    }
  }

  if (ideaCount === 0) {
    return {
      greeting,
      lead: 'Type a thought in the bar above.',
      detail: 'Aevron will say what follows, or stay quiet.',
    }
  }

  if (ideaCount < 8) {
    return {
      greeting,
      lead: 'Your map is taking shape.',
      detail: 'Keep capturing — thoughts that follow from yours will show up here to keep or kill.',
    }
  }

  return {
    greeting,
    lead: 'Welcome back to your control room.',
    detail: hasBriefingItems
      ? 'A few threads moved since you were last here.'
      : 'Nothing urgent — browse, develop, or explore when something pulls you.',
  }
}

export function formatTopHeadline(items: { headline: string; detail: string }[]): string | null {
  if (!items.length) return null
  const primary = items[0]
  if (items.length === 1) {
    return primary.detail || primary.headline
  }
  return `${primary.headline} ${truncate(primary.detail, 120)}`
}
