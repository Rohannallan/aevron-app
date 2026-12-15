import { cache } from 'react'
import { unstable_cache } from 'next/cache'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  APP_BOOTSTRAP_REVALIDATE_SECONDS,
  userAppShellCacheTag,
} from '@/lib/data/cache-tags'
import { bootstrapShell, type AppShellBootstrapResult } from '@/lib/data/bootstrap-shell'
import { createServiceClient } from '@/lib/supabase/service'

/** Next.js data cache rejects entries ≥ 2MB; stay under that with headroom. */
const DATA_CACHE_MAX_BYTES = 1_800_000

const SKIP_DATA_CACHE = { __aevron_skip_data_cache: true } as const

/** Holds a just-computed oversized shell so we don't bootstrap twice on cache miss. */
const overflowShell = new Map<string, AppShellBootstrapResult>()

function fitsDataCache(value: unknown): boolean {
  try {
    return Buffer.byteLength(JSON.stringify(value), 'utf8') < DATA_CACHE_MAX_BYTES
  } catch {
    return false
  }
}

function loadBootstrapShell(userId: string): Promise<AppShellBootstrapResult> {
  return bootstrapShell(createServiceClient(), userId)
}

export async function getCachedBootstrapShell(userId: string): Promise<AppShellBootstrapResult> {
  const cached = await unstable_cache(
    async () => {
      const result = await loadBootstrapShell(userId)
      if (!fitsDataCache(result)) {
        overflowShell.set(userId, result)
        return SKIP_DATA_CACHE
      }
      return result
    },
    ['bootstrap-shell', userId],
    {
      revalidate: APP_BOOTSTRAP_REVALIDATE_SECONDS,
      tags: [userAppShellCacheTag(userId)],
    }
  )()

  if (
    cached &&
    typeof cached === 'object' &&
    '__aevron_skip_data_cache' in cached &&
    cached.__aevron_skip_data_cache === true
  ) {
    const held = overflowShell.get(userId)
    if (held) {
      overflowShell.delete(userId)
      return held
    }
    return loadBootstrapShell(userId)
  }

  return cached as AppShellBootstrapResult
}

export const getBootstrapShellForLayout = cache(
  async (
    userId: string,
    userScopedClient?: SupabaseClient
  ): Promise<AppShellBootstrapResult> => {
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return getCachedBootstrapShell(userId)
    }
    if (!userScopedClient) {
      throw new Error('bootstrap shell requires a Supabase client when service role is unset')
    }
    return bootstrapShell(userScopedClient, userId)
  }
)
