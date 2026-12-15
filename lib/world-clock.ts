/**
 * Single world-clock for prompts, thread deadlines, and risk.
 * Calendar dates are always the thinker's IANA timezone — never guessed from
 * model training data, never silently UTC when a profile timezone exists.
 */
import type { SupabaseClient } from '@supabase/supabase-js'

export const DEFAULT_TIMEZONE = 'UTC'
export const TIMEZONE_COOKIE = 'aevron_timezone'

export type WorldClock = {
  nowMs: number
  timeZone: string
  utcIso: string
  /** YYYY-MM-DD in the thinker's timezone */
  localDate: string
  /** HH:mm in the thinker's timezone (24h) */
  localTime: string
  weekday: string
  /** e.g. GMT+5:30 / UTC */
  offsetLabel: string
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat('en-US', { timeZone }).format(new Date())
    return true
  } catch {
    return false
  }
}

export function resolveTimeZone(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_TIMEZONE
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 64) return DEFAULT_TIMEZONE
  return isValidTimeZone(trimmed) ? trimmed : DEFAULT_TIMEZONE
}

function part(
  parts: Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes
): string {
  return parts.find((p) => p.type === type)?.value ?? ''
}

export function snapshotWorldClock(opts?: {
  nowMs?: number
  timeZone?: string | null
}): WorldClock {
  const nowMs = opts?.nowMs ?? Date.now()
  const timeZone = resolveTimeZone(opts?.timeZone)
  const date = new Date(nowMs)

  const dateParts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'shortOffset',
  }).formatToParts(date)

  const year = part(dateParts, 'year')
  const month = part(dateParts, 'month').padStart(2, '0')
  const day = part(dateParts, 'day').padStart(2, '0')
  const hour = part(dateParts, 'hour').padStart(2, '0')
  const minute = part(dateParts, 'minute').padStart(2, '0')
  const weekday = part(dateParts, 'weekday')
  const offsetLabel = part(dateParts, 'timeZoneName') || 'UTC'

  return {
    nowMs,
    timeZone,
    utcIso: date.toISOString(),
    localDate: `${year}-${month}-${day}`,
    localTime: `${hour}:${minute}`,
    weekday,
    offsetLabel,
  }
}

/** Integer calendar-day delta: target minus today. Negative = overdue. */
export function calendarDaysUntil(
  targetYmd: string,
  todayYmd: string
): number | null {
  const target = parseYmdUtc(targetYmd)
  const today = parseYmdUtc(todayYmd)
  if (target == null || today == null) return null
  return Math.round((target - today) / 86_400_000)
}

export function formatCalendarDaysUntilLabel(days: number): string {
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  if (days === -1) return 'yesterday — overdue'
  if (days < 0) return `overdue ${-days} days`
  return `in ${days} days`
}

export function formatTargetDateForPrompt(
  targetYmd: string | null | undefined,
  clock: WorldClock
): string | null {
  if (!targetYmd) return null
  const days = calendarDaysUntil(targetYmd, clock.localDate)
  if (days == null) return `target=${targetYmd}`
  return `target=${targetYmd} (${formatCalendarDaysUntilLabel(days)})`
}

/**
 * Authoritative clock block for every reasoning LLM call.
 * Must stay out of Explorer's cacheable prefix — time changes every turn.
 */
export function formatWorldClockPromptBlock(clock: WorldClock): string {
  return `WORLD CLOCK (authoritative — do not guess the date or time from training data)
Timezone: ${clock.timeZone} (${clock.offsetLabel})
Now: ${clock.weekday} ${clock.localDate} ${clock.localTime}
Calendar date: ${clock.localDate}
Use this clock for "today", "tomorrow", this week, deadlines, overdue, recency, and any date math. Relative words in the thinker's messages and action items resolve against this clock. Thread target dates are calendar dates in this timezone.`
}

export async function loadWorldClockForUser(
  supabase: SupabaseClient,
  userId: string,
  nowMs = Date.now()
): Promise<WorldClock> {
  const { data, error } = await supabase
    .from('user_profiles')
    .select('timezone')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) {
    console.warn('[world-clock] timezone load failed user=%s: %s', userId, error.message)
  }

  return snapshotWorldClock({
    nowMs,
    timeZone: (data as { timezone?: string | null } | null)?.timezone,
  })
}

function parseYmdUtc(ymd: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim())
  if (!m) return null
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return Number.isFinite(ms) ? ms : null
}
