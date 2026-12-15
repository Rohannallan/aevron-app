import { formatDisplayName, isUsableDisplayName } from '@/lib/user/display-name'

/** Inclusive lower bound: created 20 hours ago still qualifies. */
export const NUDGE_WINDOW_MIN_MS = 20 * 60 * 60 * 1000
/** Exclusive upper bound: created exactly 36 hours ago no longer qualifies. */
export const NUDGE_WINDOW_MAX_MS = 36 * 60 * 60 * 1000
/** Live ideas created within this of signup still count as first-session burst. */
export const SIGNUP_BURST_MS = 2 * 60 * 60 * 1000

export const FIRST_SESSION_NUDGE_FROM = 'Rohan from Aevronlabs <explorer@aevron.co>'
export const FIRST_SESSION_NUDGE_REPLY_TO = 'explorer@aevron.co'
export const FIRST_SESSION_NUDGE_INTRO = "I'm Rohan, founder of Aevronlabs."

export type FirstSessionNudgeKind = 'quiet_confirmed' | 'unconfirmed_pending'

export type FirstSessionNudgeInput = {
  createdAt: Date
  now: Date
  emailConfirmedAt: Date | null
  nudgeSentAt: Date | null
  hasPendingThoughts: boolean
  lastVisitedAt: Date | null
  liveIdeaCreatedAts: Date[]
}

export function isInNudgeWindow(createdAt: Date, now: Date): boolean {
  const age = now.getTime() - createdAt.getTime()
  return age >= NUDGE_WINDOW_MIN_MS && age < NUDGE_WINDOW_MAX_MS
}

export function sameUtcDate(a: Date, b: Date): boolean {
  return a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10)
}

export function parseMaybeDate(value: string | null | undefined): Date | null {
  if (!value) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

export function hasNonEmptyThoughts(thoughts: unknown): boolean {
  return (
    Array.isArray(thoughts) &&
    thoughts.some(t => typeof t === 'string' && t.trim().length > 0)
  )
}

function allLiveIdeasInSignupBurst(createdAt: Date, liveIdeaCreatedAts: Date[]): boolean {
  if (liveIdeaCreatedAts.length === 0) return true
  const origin = createdAt.getTime()
  return liveIdeaCreatedAts.every(t => {
    const delta = t.getTime() - origin
    return delta >= 0 && delta <= SIGNUP_BURST_MS
  })
}

/**
 * Who gets the day-2 email. Pure — no mail, no DB.
 *
 * Confirmed quiet: no later-day visit, and either no live ideas or all of them
 * were created in the signup burst. Unconfirmed: only if pending thoughts exist.
 */
export function classifyFirstSessionNudge(
  input: FirstSessionNudgeInput
): FirstSessionNudgeKind | null {
  if (input.nudgeSentAt) return null
  if (!isInNudgeWindow(input.createdAt, input.now)) return null

  if (!input.emailConfirmedAt) {
    return input.hasPendingThoughts ? 'unconfirmed_pending' : null
  }

  const noReturnVisit =
    !input.lastVisitedAt || sameUtcDate(input.createdAt, input.lastVisitedAt)
  if (!noReturnVisit) return null

  const littleUse = allLiveIdeasInSignupBurst(input.createdAt, input.liveIdeaCreatedAts)
  if (!littleUse) return null

  return 'quiet_confirmed'
}

/** Stored name only. Never invent one from the email local-part. */
export function firstSessionNudgeGreeting(displayName: string | null | undefined): string {
  if (!isUsableDisplayName(displayName)) return 'Hi,'
  return `Hi ${formatDisplayName(displayName)},`
}

export function buildFirstSessionNudgeEmail(args: {
  kind: FirstSessionNudgeKind
  displayName: string | null | undefined
  dashboardUrl: string
}): { subject: string; text: string } {
  const greeting = firstSessionNudgeGreeting(args.displayName)

  if (args.kind === 'unconfirmed_pending') {
    return {
      subject: 'your thoughts are still here — Rohan',
      text: [
        greeting,
        '',
        FIRST_SESSION_NUDGE_INTRO,
        '',
        "You wrote a few thoughts before confirming your email. They're saved.",
        '',
        "Open the confirm link in your inbox and they'll be in your graph. If that email is gone, just reply here.",
        '',
        'Rohan',
      ].join('\n'),
    }
  }

  return {
    subject: 'quick note from Rohan (Aevron)',
    text: [
      greeting,
      '',
      FIRST_SESSION_NUDGE_INTRO,
      '',
      'You signed up yesterday. I wanted to make sure you can actually get in and capture a thought — one is enough.',
      '',
      `Your dashboard: ${args.dashboardUrl}`,
      '',
      'If something felt off, just reply. I read these.',
      '',
      'Rohan',
    ].join('\n'),
  }
}
