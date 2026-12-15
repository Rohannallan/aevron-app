'use client'

import { useCallback, useEffect, useRef } from 'react'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'
import {
  evaluatePipelineUiOutcome,
  isPipelineUiTerminal,
} from '@/lib/dashboard/capture-pipeline-ui'
import {
  logPipelineSync,
  scheduleAppBootstrap,
  syncDevelopedIntoStore,
} from '@/lib/dashboard/sync-developed-into-store'
import { useAppStore } from '@/lib/stores/app-store'

const PROCESSING_POLL_MS = 3000
const PIPELINE_WATCH_TIMEOUT_MS = 280_000
const POLL_INTERVAL_MS = 2000

type SubscriptionEntry = {
  channel: RealtimeChannel
  timeoutId: ReturnType<typeof setTimeout>
  pollId: ReturnType<typeof setInterval>
  finished: boolean
}

function releaseEntry(
  supabase: ReturnType<typeof createClient>,
  entry: SubscriptionEntry
) {
  clearTimeout(entry.timeoutId)
  clearInterval(entry.pollId)
  supabase.removeChannel(entry.channel)
}

/**
 * Global host for capture-pipeline watch (realtime + poll).
 * Must live outside the dashboard so in-flight items can complete after navigation.
 */
export default function PipelineProcessingWatcher() {
  const userId = useAppStore(s => s.userId)
  const processingIdeas = useAppStore(s => s.processingIdeas)
  const processingIdeasRef = useRef(processingIdeas)
  processingIdeasRef.current = processingIdeas
  const finishingIdsRef = useRef(new Set<string>())
  const subscriptionsRef = useRef<Map<string, SubscriptionEntry>>(new Map())
  const supabaseRef = useRef<ReturnType<typeof createClient> | null>(null)
  if (supabaseRef.current === null) {
    supabaseRef.current = createClient()
  }
  const supabase = supabaseRef.current

  const finishProcessingIdea = useCallback(async (ideaId: string) => {
    if (finishingIdsRef.current.has(ideaId)) return
    finishingIdsRef.current.add(ideaId)
    const uid = useAppStore.getState().userId
    try {
      if (uid) {
        const outcome = await evaluatePipelineUiOutcome(supabase, ideaId)
        const result = await syncDevelopedIntoStore(uid, ideaId)
        logPipelineSync(ideaId, outcome, result)
      }
      useAppStore.getState().removeProcessingIdea(ideaId)
    } finally {
      finishingIdsRef.current.delete(ideaId)
    }
  }, [supabase])

  useEffect(() => {
    if (!userId || processingIdeas.length === 0) return

    const tick = async () => {
      const list = processingIdeasRef.current
      if (list.length === 0) return
      for (const { ideaId } of list) {
        const outcome = await evaluatePipelineUiOutcome(supabase, ideaId)
        if (isPipelineUiTerminal(outcome)) {
          await finishProcessingIdea(ideaId)
        } else {
          scheduleAppBootstrap(userId)
        }
      }
    }

    void tick()
    const intervalId = setInterval(() => {
      void tick()
    }, PROCESSING_POLL_MS)
    return () => clearInterval(intervalId)
  }, [userId, processingIdeas.length, finishProcessingIdea, supabase])

  useEffect(() => {
    const subs = subscriptionsRef.current

    for (const { ideaId } of processingIdeas) {
      if (subs.has(ideaId)) continue

      let finished = false

      const checkAndMaybeFinish = async (statusHint?: string | null) => {
        if (finished) return
        const outcome = await evaluatePipelineUiOutcome(supabase, ideaId, statusHint)
        if (finished || subs.get(ideaId)?.channel !== channel) return
        if (!isPipelineUiTerminal(outcome)) return
        safeFinish()
      }

      const channel = supabase
        .channel(`idea-status-${ideaId}`)
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'ideas',
            filter: `id=eq.${ideaId}`,
          },
          payload => {
            const next = payload.new as { status?: string }
            void checkAndMaybeFinish(next.status)
          }
        )
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'developments',
            filter: `idea_id=eq.${ideaId}`,
          },
          () => {
            const uid = useAppStore.getState().userId
            if (uid) scheduleAppBootstrap(uid)
            void checkAndMaybeFinish()
          }
        )
        .subscribe(status => {
          if (status === 'CHANNEL_ERROR') {
            console.warn(
              '[PipelineProcessingWatcher] realtime error idea=%s — relying on poll',
              ideaId
            )
          }
        })

      const safeFinish = () => {
        if (finished) return
        finished = true
        const entry = subs.get(ideaId)
        if (entry?.channel === channel) {
          entry.finished = true
          subs.delete(ideaId)
          releaseEntry(supabase, entry)
        } else {
          supabase.removeChannel(channel)
        }
        void finishProcessingIdea(ideaId)
      }

      const timeoutId = setTimeout(() => {
        void checkAndMaybeFinish().finally(() => {
          if (!finished) safeFinish()
        })
      }, PIPELINE_WATCH_TIMEOUT_MS)

      const pollCaptureProgress = async () => {
        if (finished) return
        const [{ count }, ideaRes] = await Promise.all([
          supabase
            .from('knowledge_graph_edges')
            .select('*', { count: 'exact', head: true })
            .or(`source_idea_id.eq.${ideaId},target_idea_id.eq.${ideaId}`)
            .is('archived_at', null),
          supabase.from('ideas').select('status').eq('id', ideaId).maybeSingle(),
        ])
        if (finished) return
        if ((count ?? 0) > 0) {
          const uid = useAppStore.getState().userId
          if (uid) scheduleAppBootstrap(uid)
        }
        await checkAndMaybeFinish(ideaRes.data?.status)
      }

      void pollCaptureProgress()
      const pollId = setInterval(() => {
        void pollCaptureProgress()
      }, POLL_INTERVAL_MS)

      subs.set(ideaId, { channel, timeoutId, pollId, finished: false })
    }

    const currentIds = new Set(processingIdeas.map(i => i.ideaId))
    for (const [ideaId, entry] of [...subs.entries()]) {
      if (!currentIds.has(ideaId)) {
        entry.finished = true
        releaseEntry(supabase, entry)
        subs.delete(ideaId)
      }
    }

    return () => {
      for (const [, entry] of [...subs.entries()]) {
        entry.finished = true
        releaseEntry(supabase, entry)
      }
      subs.clear()
    }
  }, [processingIdeas, finishProcessingIdea, supabase])

  return null
}
