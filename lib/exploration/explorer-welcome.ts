import type { WelcomeSessionSource } from '@/lib/exploration/explorer-welcome-memory'

export type ExplorerWelcomeInitiative =
  | 'notification'
  | 'unfinished'
  | 'changed'
  | 'open_thread'
  | 'return'
  | 'fresh'

export type ExplorerWelcome = {
  hasMemory: boolean
  /** Hero — Aevron initiates; not a question to the user */
  lead: string
  detail: string | null
  /** Capture textarea placeholder only */
  prompt: string
  initiative: ExplorerWelcomeInitiative
  /** Hide the duplicate notification banner when folded into the hero */
  suppressNotificationBanner: boolean
}

export type ExplorerNotificationSource = {
  trigger_type: string
  message: string
}

const CAPTURE_DEFAULT = 'Think out loud, make a claim, ask a question...'
const CAPTURE_CONTINUE = 'Continue that thread — or open a new line of thought...'
const CAPTURE_RESPOND = 'Push back, extend, or change direction...'

function truncate(text: string, max: number): string {
  const trimmed = text.trim()
  if (trimmed.length <= max) return trimmed
  const slice = trimmed.slice(0, max)
  const lastSpace = slice.lastIndexOf(' ')
  const base = lastSpace > max * 0.55 ? slice.slice(0, lastSpace) : slice
  return `${base}…`
}

function connectionPhrase(count: number): string | null {
  if (count <= 0) return null
  if (count === 1) return 'Your corpus map grew by one link while you were away.'
  return `Your corpus map grew by ${count} links while you were away.`
}

function notificationLead(triggerType: string): string {
  switch (triggerType) {
    case 'unresolved_contradiction':
      return 'A tension on your map is unresolved.'
    case 'returning_idea':
      return 'An idea keeps coming back.'
    case 'new_connection_post_session':
      return 'Something changed.'
    case 'dense_cluster_no_synthesis':
      return 'Several captures may entail a thought you did not write.'
    case 'dormant_thinker':
      return "I've been thinking about something you left behind."
    default:
      return 'Something surfaced while you were away.'
  }
}

function hasOpenThread(session: WelcomeSessionSource | null): boolean {
  if (!session) return false
  if (session.state?.contradictions_flagged?.length) return true
  if (session.turn_count > 0 && !session.session_summary?.trim() && !session.ended_at) {
    return true
  }
  return false
}

function openThreadDetail(session: WelcomeSessionSource): string | null {
  const tension = session.state?.contradictions_flagged?.at(-1)?.trim()
  if (tension) {
    return `A tension is still open around ${tension}.`
  }
  if (session.entry_angle?.trim()) {
    return session.entry_angle.trim()
  }
  return null
}

function pickUnfinishedSession(
  sessions: WelcomeSessionSource[]
): WelcomeSessionSource | null {
  return (
    sessions.find((session) => session.status === 'active' && session.turn_count > 0) ??
    null
  )
}

export function buildExplorerWelcome({
  displayName,
  memoryDetail,
  newConnectionCount,
  notification,
  sessions = [],
  welcomeSession,
}: {
  displayName: string | null
  memoryDetail: string | null
  newConnectionCount: number
  notification?: ExplorerNotificationSource | null
  sessions?: WelcomeSessionSource[]
  welcomeSession?: WelcomeSessionSource | null
}): ExplorerWelcome {
  const unfinishedSession = pickUnfinishedSession(sessions)
  const memory = memoryDetail?.trim() || null
  const connections = connectionPhrase(newConnectionCount)

  if (notification?.message?.trim()) {
    return {
      hasMemory: true,
      lead: notificationLead(notification.trigger_type),
      detail: notification.message.trim(),
      prompt: CAPTURE_RESPOND,
      initiative: 'notification',
      suppressNotificationBanner: true,
    }
  }

  if (unfinishedSession) {
    const thread = openThreadDetail(unfinishedSession)
    return {
      hasMemory: true,
      lead: "I've been sitting with what you left mid-thought.",
      detail: thread ?? memory,
      prompt: CAPTURE_CONTINUE,
      initiative: 'unfinished',
      suppressNotificationBanner: false,
    }
  }

  if (connections) {
    return {
      hasMemory: true,
      lead: 'Something changed.',
      detail: [connections, memory].filter(Boolean).join(' '),
      prompt: CAPTURE_CONTINUE,
      initiative: 'changed',
      suppressNotificationBanner: false,
    }
  }

  if (hasOpenThread(welcomeSession ?? null)) {
    const thread = welcomeSession ? openThreadDetail(welcomeSession) : null
    return {
      hasMemory: true,
      lead: "I've been thinking about something you left open.",
      detail: thread ?? memory,
      prompt: CAPTURE_CONTINUE,
      initiative: 'open_thread',
      suppressNotificationBanner: false,
    }
  }

  if (memory) {
    return {
      hasMemory: true,
      lead: "I've been sitting with your last thread.",
      detail: memory,
      prompt: CAPTURE_CONTINUE,
      initiative: 'return',
      suppressNotificationBanner: false,
    }
  }

  return {
    hasMemory: false,
    lead: displayName
      ? `${displayName}, this space remembers.`
      : 'This space remembers.',
    detail: 'Start with a claim, a tension, or something you have not finished thinking through.',
    prompt: CAPTURE_DEFAULT,
    initiative: 'fresh',
    suppressNotificationBanner: false,
  }
}

export type { WelcomeSessionSource }
