import { cache } from 'react'
import { unstable_cache } from 'next/cache'
import type { SupabaseClient } from '@supabase/supabase-js'
import { bootstrapApp, type AppBootstrapResult } from '@/lib/data/bootstrap-app'
import {
  APP_BOOTSTRAP_REVALIDATE_SECONDS,
  userAppCacheTag,
} from '@/lib/data/cache-tags'
import { createServiceClient } from '@/lib/supabase/service'

/**
 * Cross-request cached full-app bootstrap for SSR layouts.
 * Uses service role with userId scoping so the cache is not tied to cookies.
 */
export function getCachedBootstrapApp(userId: string): Promise<AppBootstrapResult> {
  return unstable_cache(
    async () => {
      const supabase = createServiceClient()
      return bootstrapApp(supabase, userId)
    },
    ['bootstrap-app', userId],
    {
      revalidate: APP_BOOTSTRAP_REVALIDATE_SECONDS,
      tags: [userAppCacheTag(userId)],
    }
  )()
}

/**
 * Prefer cached bootstrap when service role is available; otherwise use the
 * caller's user-scoped client (uncached). React.cache dedupes within one RSC request.
 */
export const getBootstrapAppForLayout = cache(
  async (
    userId: string,
    userScopedClient?: SupabaseClient
  ): Promise<AppBootstrapResult> => {
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return getCachedBootstrapApp(userId)
    }
    if (!userScopedClient) {
      throw new Error('bootstrap requires a Supabase client when service role is unset')
    }
    return bootstrapApp(userScopedClient, userId)
  }
)
