'use client'

import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  fetchDashboardThinkerSnapshot,
  type DashboardThinkerSnapshot,
} from '@/lib/dashboard/dashboard-thinker-snapshot'
import type { ExplorerNotificationSource } from '@/lib/exploration/explorer-welcome'

const emptyThinkerSnapshot: DashboardThinkerSnapshot = {
  cognitiveMap: null,
  linguisticProfile: null,
  thoughtEvolution: null,
  implications: [],
}

export type DashboardDeferredData = {
  lastVisited: string | null
  pendingNotification: ExplorerNotificationSource | null
  thinkerSnapshot: DashboardThinkerSnapshot
  ready: boolean
}

/** Loads non-blocking dashboard enrichments after the shell store is ready. */
export function useDashboardDeferredData(userId: string, enabled: boolean): DashboardDeferredData {
  const [data, setData] = useState<DashboardDeferredData>({
    lastVisited: null,
    pendingNotification: null,
    thinkerSnapshot: emptyThinkerSnapshot,
    ready: false,
  })

  useEffect(() => {
    if (!enabled || !userId) return

    let cancelled = false
    const supabase = createClient()

    void (async () => {
      const [sessionRes, notificationRes, thinkerSnapshot] = await Promise.all([
        supabase.from('user_sessions').select('last_visited_at').eq('user_id', userId).maybeSingle(),
        supabase
          .from('explorer_notifications')
          .select('trigger_type, message')
          .eq('user_id', userId)
          .eq('dismissed', false)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        fetchDashboardThinkerSnapshot(supabase, userId),
      ])

      if (cancelled) return
      setData({
        lastVisited: sessionRes.data?.last_visited_at ?? null,
        pendingNotification: notificationRes.data ?? null,
        thinkerSnapshot,
        ready: true,
      })
    })()

    return () => {
      cancelled = true
    }
  }, [enabled, userId])

  return data
}
