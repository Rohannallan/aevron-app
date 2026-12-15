import { getOnboardingThoughtsForCapture } from '@/lib/onboarding/live-graph'

/** Max thoughts we accept from guest onboarding into the pending stash. */
export const MAX_PENDING_ONBOARDING_THOUGHTS = 12

/** Max characters per thought when stashing at signup. */
export const MAX_PENDING_THOUGHT_LENGTH = 8000

/**
 * Collect guest thoughts from sessionStorage for signup / finish.
 * Safe to call only in the browser.
 */
export function collectGuestOnboardingThoughts(): string[] {
  if (typeof window === 'undefined') return []

  const fromGraph = getOnboardingThoughtsForCapture()
  const ordered: string[] = [...fromGraph]

  const extras = [
    sessionStorage.getItem('ob_first_thought')?.trim(),
    sessionStorage.getItem('ob_second_thought')?.trim(),
    sessionStorage.getItem('ob_third_thought')?.trim(),
  ]

  for (const extra of extras) {
    if (extra && !ordered.includes(extra)) ordered.push(extra)
  }

  return ordered
    .map(t => t.trim())
    .filter(Boolean)
    .slice(0, MAX_PENDING_ONBOARDING_THOUGHTS)
    .map(t => (t.length > MAX_PENDING_THOUGHT_LENGTH ? t.slice(0, MAX_PENDING_THOUGHT_LENGTH) : t))
}

/** Normalize thoughts posted from the signup form (JSON string or array). */
export function parseGuestThoughtsPayload(raw: unknown): string[] {
  let parsed: unknown = raw
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return []
    try {
      parsed = JSON.parse(trimmed)
    } catch {
      return []
    }
  }
  if (!Array.isArray(parsed)) return []

  return parsed
    .filter((t): t is string => typeof t === 'string')
    .map(t => t.trim())
    .filter(Boolean)
    .slice(0, MAX_PENDING_ONBOARDING_THOUGHTS)
    .map(t => (t.length > MAX_PENDING_THOUGHT_LENGTH ? t.slice(0, MAX_PENDING_THOUGHT_LENGTH) : t))
}
