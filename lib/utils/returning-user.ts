import { DISPLAY_NAME_COOKIE } from '@/lib/user/display-name'

const NAME_KEY = 'aevron_display_name'

export function persistReturningUserName(name: string) {
  if (typeof window === 'undefined') return
  localStorage.setItem(NAME_KEY, name)
  document.cookie = `${DISPLAY_NAME_COOKIE}=${encodeURIComponent(name)}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`
}

export function readReturningUserName(): string | null {
  if (typeof window === 'undefined') return null

  const stored = localStorage.getItem(NAME_KEY)
  if (stored && stored !== 'there') return stored

  const cookieMatch = document.cookie.match(
    new RegExp(`(?:^|;\\s*)${DISPLAY_NAME_COOKIE}=([^;]*)`)
  )
  if (!cookieMatch) return null

  const name = decodeURIComponent(cookieMatch[1]).trim()
  return name && name !== 'there' ? name : null
}

export function nameFromDisplayNameCookie(
  cookieValue: string | null | undefined
): string | null {
  if (!cookieValue) return null
  const name = cookieValue.trim()
  return name && name !== 'there' ? name : null
}
