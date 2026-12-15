/** Per-user cache tags for Next.js `unstable_cache` / `revalidateTag`. */

export function userAppCacheTag(userId: string): string {
  return `user-app:${userId}`
}

export function userAppShellCacheTag(userId: string): string {
  return `user-app-shell:${userId}`
}

export function userShellCacheTag(userId: string): string {
  return `user-shell:${userId}`
}

/** Short TTL for graph/idea bootstrap — mutations should also invalidate. */
export const APP_BOOTSTRAP_REVALIDATE_SECONDS = 45

/** Longer TTL for display name + walkthrough flags. */
export const USER_SHELL_REVALIDATE_SECONDS = 300
