import { revalidateTag } from 'next/cache'
import { userAppCacheTag, userAppShellCacheTag, userShellCacheTag } from '@/lib/data/cache-tags'

/** Purge cached bootstrap for a user after idea/graph/settings mutations. */
export function invalidateUserAppCache(userId: string): void {
  revalidateTag(userAppCacheTag(userId), 'max')
  revalidateTag(userAppShellCacheTag(userId), 'max')
}

/** Purge shell profile (display name / walkthrough) after settings/onboarding writes. */
export function invalidateUserShellCache(userId: string): void {
  revalidateTag(userShellCacheTag(userId), 'max')
}

export function invalidateUserCaches(userId: string): void {
  invalidateUserAppCache(userId)
  invalidateUserShellCache(userId)
}
