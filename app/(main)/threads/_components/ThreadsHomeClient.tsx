'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import NeuralBackground from '@/components/NeuralBackground'
import ConnectionsPopover from '@/app/dashboard/_components/ConnectionsPopover'
import { Share2Icon } from '@/app/dashboard/_components/Icons'
import IdeaPanel from '@/app/dashboard/_components/IdeaPanel'
import type { IdeaData } from '@/app/dashboard/_components/types'
import {
  accentAlpha,
  colors,
  glass,
  pageGradients,
  radii,
} from '@/lib/design-tokens'
import { useIdeaLookup } from '@/lib/dashboard/use-live-idea'
import { stripAtMarkersFromContent } from '@/lib/entities/mention-text'
import { useAppStore } from '@/lib/stores/app-store'
import type { ThreadIdeaDevelopment } from '@/lib/threads/developments'
import type {
  ThreadListItem,
  CaptureRole,
  ThreadEntailedClaimView,
  ThreadWorkingConjectureView,
  ThreadSubproblemView,
  ThreadClosedItemView,
} from '@/lib/threads/types'
import { calendarDaysUntil, formatCalendarDaysUntilLabel, snapshotWorldClock } from '@/lib/world-clock'
import { connectionCaption, claimInsightForAgents } from '@/lib/claims'
import ThreadHomeCard from './ThreadHomeCard'
import ThreadDetailHeader from './ThreadDetailHeader'
import ThreadEvidenceAccordion from './ThreadEvidenceAccordion'
import ThreadInquiryGrid from './ThreadInquiryGrid'
import ThreadRelatedIdeasFooter from './ThreadRelatedIdeasFooter'
import {
  type AvailableIdea,
  labelStyle,
  relativeTime,
  CaptureRoleChip,
  NoveltyChip,
  RiskBadge,
  truncate,
} from './thread-home-shared'
import { CreateThreadModal, MergeThreadModal } from './thread-modals'

export type { ThreadListItem, AvailableIdea }

type ThreadActionItemView = {
  id: string
  content: string
  is_done: boolean
  created_at: string
  completed_at: string | null
}

type TimelineItem = {
  idea_id: string
  position: number
  confirmed_at: string
  content: string
  developments?: ThreadIdeaDevelopment[]
  novelty?: 'novel' | 'reinforcing' | 'redundant' | null
  capture_role?: CaptureRole | null
  literature_source?: string | null
  evidence_status?: 'candidate' | 'in' | 'out'
  evidence_reason?: string | null
  question_stance?: 'supports' | 'tests' | 'contradicts' | 'mentions' | null
  quote?: string | null
  source_idea_id?: string | null
}

export type { TimelineItem }

function fallbackIdeaFromTimeline(item: TimelineItem): IdeaData {
  return {
    id: item.idea_id,
    raw_content: item.content,
    status: 'raw',
    developer_status: null,
    validator_status: null,
    advisor_status: null,
    analyst_status: null,
    executor_status: null,
    explainer_status: null,
    latest_agent_type: null,
    latest_progression_output: null,
    themes: [],
    created_at: item.confirmed_at,
    project_name: null,
    is_parent: false,
    is_child: false,
    parent_idea_id: null,
    decomposition_order: null,
    connectionCount: 0,
    connections: [],
    developments: [],
    bridge_development: null,
    thread_id: null,
    thread: null,
  }
}

type ThreadArcEdge = {
  id: string
  source_idea_id: string
  target_idea_id: string
  source_content: string
  target_content: string
  strength_score: number
  relationship_type: string | null
  insight: string | null
  contradiction: boolean
  contradiction_reason: string | null
}

type ThreadArcEdges = {
  connections: ThreadArcEdge[]
  contradictions: ThreadArcEdge[]
}

type ThreadCrossLinkView = {
  linkId: string
  otherThreadId: string
  otherThreadTitle: string
  direction: 'source' | 'target'
  triggerIdeaId: string
  layer1_score: number | null
  layer2_score: number | null
  created_at: string
}

type ThreadForkProposalView = {
  id: string
  thread_id: string
  first_pivot_idea_id: string
  first_pivot_position: number
  pivot_count: number
  status: 'pending'
  created_at: string
}

const EMPTY_EDGES: ThreadArcEdges = { connections: [], contradictions: [] }

type Props = {
  threads: ThreadListItem[]
  initialTimelines: Record<string, TimelineItem[]>
  availableIdeas: AvailableIdea[]
  loadError: string | null
  /** Optional deep-link into a thread detail view (e.g. ?thread=). */
  initialDeepId?: string | null
  initialFocusIdeaId?: string | null
  /** Optional second thread for cross-thread notifications (?also=). */
  initialAlsoId?: string | null
  researchModelEnabled?: boolean
}

function targetDateCopy(ymd: string, daysUntil: number | null): string {
  if (daysUntil == null || !Number.isFinite(daysUntil)) return `target ${ymd}`
  return `target ${ymd} (${formatCalendarDaysUntilLabel(Math.round(daysUntil))})`
}

function daysUntilFromYmd(ymd: string): number | null {
  return calendarDaysUntil(ymd, snapshotWorldClock().localDate)
}

export default function ThreadsHomeClient({
  threads: initialThreads,
  initialTimelines,
  availableIdeas: initialAvailable,
  loadError,
  initialDeepId = null,
  initialFocusIdeaId = null,
  initialAlsoId = null,
  researchModelEnabled = false,
}: Props) {
  const router = useRouter()
  const ideaLookup = useIdeaLookup()
  const feedbackActive = useAppStore((s) => s.feedbackActive)
  const [selectedIdea, setSelectedIdea] = useState<IdeaData | null>(null)
  const [isPanelOpen, setIsPanelOpen] = useState(false)
  const [connectionsAnchor, setConnectionsAnchor] = useState<{
    ideaId: string
    el: HTMLElement
  } | null>(null)
  const [threads, setThreads] = useState(initialThreads)
  const [availableIdeas, setAvailableIdeas] = useState(initialAvailable)
  const [timelinesById, setTimelinesById] = useState<
    Record<string, TimelineItem[]>
  >(initialTimelines)
  const [view, setView] = useState<'home' | 'deep'>(
    initialDeepId ? 'deep' : 'home'
  )
  const [deepId, setDeepId] = useState<string | null>(initialDeepId)
  const [timeline, setTimeline] = useState<TimelineItem[]>(
    initialDeepId ? (initialTimelines[initialDeepId] ?? []) : []
  )
  const [arcEdges, setArcEdges] = useState<ThreadArcEdges>(EMPTY_EDGES)
  const [crossLinks, setCrossLinks] = useState<ThreadCrossLinkView[]>([])
  const [forkProposal, setForkProposal] = useState<ThreadForkProposalView | null>(null)
  const [actionItems, setActionItems] = useState<ThreadActionItemView[]>([])
  const [pendingEntailedClaims, setPendingEntailedClaims] = useState<
    ThreadEntailedClaimView[]
  >([])
  const [workingConjectures, setWorkingConjectures] = useState<
    ThreadWorkingConjectureView[]
  >([])
  const [pinnedConjectureId, setPinnedConjectureId] = useState<string | null>(
    null
  )
  const [subproblems, setSubproblems] = useState<ThreadSubproblemView[]>([])
  const [closedItems, setClosedItems] = useState<ThreadClosedItemView[]>([])
  const [newActionContent, setNewActionContent] = useState('')
  const [highlightIdeaId, setHighlightIdeaId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [mergeOpen, setMergeOpen] = useState(false)
  const [busyAction, setBusyAction] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [deepLoadError, setDeepLoadError] = useState<string | null>(null)
  const [deepLoadRetrying, setDeepLoadRetrying] = useState(false)
  const deepIdRef = useRef(deepId)
  deepIdRef.current = deepId
  /** Optional target_date when declaring (Phase 3 — not a standalone surface). */
  const [declareTargetDate, setDeclareTargetDate] = useState('')
  /** One-shot target_date for already-declared threads missing a date. */
  const [oneShotTargetDate, setOneShotTargetDate] = useState('')
  /** Completion sentence gate for delivered / deliberate archive. */
  const [completionPrompt, setCompletionPrompt] = useState<
    null | 'delivered' | 'archived'
  >(null)
  const [completionNote, setCompletionNote] = useState('')
  const [continueBusy, setContinueBusy] = useState(false)
  const [showActionComposer, setShowActionComposer] = useState(false)
  const [showStatusControls, setShowStatusControls] = useState(false)
  const actionItemInputRef = useRef<HTMLInputElement>(null)
  const prioritySelectRef = useRef<HTMLSelectElement>(null)

  const deepThread = useMemo(
    () => threads.find((t) => t.id === deepId) ?? null,
    [threads, deepId]
  )
  const alsoThread = useMemo(
    () =>
      initialAlsoId && initialAlsoId !== deepId
        ? threads.find((t) => t.id === initialAlsoId) ?? null
        : null,
    [threads, initialAlsoId, deepId]
  )

  useEffect(() => {
    setShowActionComposer(false)
    setShowStatusControls(false)
  }, [deepId])

  useEffect(() => {
    if (!initialFocusIdeaId) return
    const el = document.querySelector(`[data-evidence-idea="${CSS.escape(initialFocusIdeaId)}"]`)
    if (el instanceof HTMLElement) el.scrollIntoView({ block: 'center' })
  }, [initialFocusIdeaId, timeline])

  const reportTimelineLoadError = useCallback((id: string, message: string) => {
    if (deepIdRef.current === id) setDeepLoadError(message)
  }, [])

  const loadTimeline = useCallback(async (id: string, signal?: AbortSignal) => {
    const fail = (message: string) => {
      if (!signal?.aborted) reportTimelineLoadError(id, message)
      return null
    }
    try {
      const res = await fetch(`/api/threads/${id}`, { signal })
      if (!res.ok) {
        let detail = ''
        try {
          const body = (await res.json()) as { error?: string }
          detail = body.error?.trim() ?? ''
        } catch {
          /* ignore unreadable error bodies */
        }
        if (res.status === 401) {
          return fail('Your session expired. Sign in again, then retry.')
        }
        if (res.status === 404) {
          return fail('This thread could not be found.')
        }
        return fail(detail || 'Could not load this thread. Captures are still shown — retry to load developments.')
      }
      const data = (await res.json()) as {
        thread: ThreadListItem
        timeline: TimelineItem[]
        edges?: ThreadArcEdges
        crossLinks?: ThreadCrossLinkView[]
        forkProposal?: ThreadForkProposalView | null
        actionItems?: ThreadActionItemView[]
        risk?: {
          atRisk: boolean
          tensionAgeDays: number | null
          pivotToResolutionRatio: number | null
          daysUntilTarget: number | null
        } | null
        state: {
          live_question: string | null
          open_tensions: string[]
          resolved_fronts: string[]
          synthesis_updated_at: string | null
          working_question?: string | null
          working_question_source_idea_id?: string | null
          working_question_edited_at?: string | null
          pinned_conjecture_id?: string | null
          pending_entailed_claims?: ThreadEntailedClaimView[]
          working_conjectures?: ThreadWorkingConjectureView[]
          subproblems?: ThreadSubproblemView[]
          closed_items?: ThreadClosedItemView[]
        }
      }
    const risk = data.risk
    setThreads((prev) => {
      const nextItem: ThreadListItem = {
        id: data.thread.id,
        title: data.thread.title,
        live_question: data.state.live_question,
        working_question: data.state.working_question ?? data.thread.working_question ?? null,
        working_question_source_idea_id:
          data.state.working_question_source_idea_id ??
          data.thread.working_question_source_idea_id ??
          null,
        working_question_edited_at:
          data.state.working_question_edited_at ??
          data.thread.working_question_edited_at ??
          null,
        open_tensions: data.state.open_tensions ?? [],
        resolved_fronts: data.state.resolved_fronts ?? [],
        capture_count: data.thread.capture_count,
        status: data.thread.status,
        priority: data.thread.priority ?? 'normal',
        target_date: data.thread.target_date ?? null,
        declared: data.thread.declared === true,
        declared_at: data.thread.declared_at ?? null,
        last_activity_at: data.thread.last_activity_at,
        synthesis_updated_at: data.state.synthesis_updated_at,
        at_risk: risk?.atRisk === true,
        risk_tension_age_days: risk?.tensionAgeDays ?? null,
        risk_pivot_ratio: risk?.pivotToResolutionRatio ?? null,
        days_until_target: risk?.daysUntilTarget ?? null,
      }
      const mapped = prev.map((t) =>
        t.id === id
          ? {
              ...t,
              ...nextItem,
              capture_count: data.thread.capture_count ?? t.capture_count,
              last_activity_at:
                data.thread.last_activity_at ?? t.last_activity_at,
              title: data.thread.title ?? t.title,
            }
          : t
      )
      if (mapped.some((t) => t.id === id)) return mapped
      return [...mapped, nextItem]
    })
    const tl = data.timeline ?? []
    const edges = data.edges ?? EMPTY_EDGES
    const links = data.crossLinks ?? []
    const fork = data.forkProposal ?? null
    const items = data.actionItems ?? []
    const pendingClaims = data.state.pending_entailed_claims ?? []
    const conjectures = data.state.working_conjectures ?? []
    const subproblemRows = data.state.subproblems ?? []
    const closedRows = data.state.closed_items ?? []
    const pinnedId = data.state.pinned_conjecture_id ?? null
    setTimelinesById((prev) => ({ ...prev, [id]: tl }))
    if (deepIdRef.current === id) {
      setDeepLoadError(null)
      setPendingEntailedClaims(pendingClaims)
      setWorkingConjectures(conjectures)
      setSubproblems(subproblemRows)
      setClosedItems(closedRows)
      setPinnedConjectureId(pinnedId)
    }
    return {
      timeline: tl,
      edges,
      crossLinks: links,
      forkProposal: fork,
      actionItems: items,
      pendingEntailedClaims: pendingClaims,
      workingConjectures: conjectures,
      subproblems: subproblemRows,
      closedItems: closedRows,
      pinnedConjectureId: pinnedId,
    }
    } catch (err) {
      if (signal?.aborted) return null
      if (err instanceof DOMException && err.name === 'AbortError') return null
      return fail(
        'Could not load this thread. Captures are still shown — retry to load developments.'
      )
    }
  }, [reportTimelineLoadError])

  const applyThreadDetail = useCallback(
    (loaded: {
      timeline: TimelineItem[]
      edges: ThreadArcEdges
      crossLinks: ThreadCrossLinkView[]
      forkProposal: ThreadForkProposalView | null
      actionItems: ThreadActionItemView[]
      pendingEntailedClaims?: ThreadEntailedClaimView[]
      workingConjectures?: ThreadWorkingConjectureView[]
      subproblems?: ThreadSubproblemView[]
      closedItems?: ThreadClosedItemView[]
      pinnedConjectureId?: string | null
    }) => {
      setTimeline(loaded.timeline)
      setArcEdges(loaded.edges)
      setCrossLinks(loaded.crossLinks)
      setForkProposal(loaded.forkProposal)
      setActionItems(loaded.actionItems)
      setPendingEntailedClaims(loaded.pendingEntailedClaims ?? [])
      setWorkingConjectures(loaded.workingConjectures ?? [])
      setSubproblems(loaded.subproblems ?? [])
      setClosedItems(loaded.closedItems ?? [])
      setPinnedConjectureId(loaded.pinnedConjectureId ?? null)
    },
    []
  )

  const retryDeepLoad = useCallback(() => {
    if (!deepId) return
    setDeepLoadRetrying(true)
    void (async () => {
      try {
        const loaded = await loadTimeline(deepId)
        if (loaded) applyThreadDetail(loaded)
      } finally {
        setDeepLoadRetrying(false)
      }
    })()
  }, [deepId, loadTimeline, applyThreadDetail])

  useEffect(() => {
    if (view !== 'deep' || !deepId) return
    const ac = new AbortController()
    let backoffAttempt = 0
    let backoffTimer: number | undefined
    setDeepLoadError(null)

    const run = async (fromPoll: boolean) => {
      const loaded = await loadTimeline(deepId, ac.signal)
      if (ac.signal.aborted) return
      if (loaded) {
        applyThreadDetail(loaded)
        backoffAttempt = 0
        return
      }
      if (!fromPoll && backoffAttempt < 3) {
        const delay = 1000 * 2 ** backoffAttempt
        backoffAttempt += 1
        backoffTimer = window.setTimeout(() => {
          void run(false)
        }, delay)
      }
    }

    void run(false)
    const timer = window.setInterval(() => {
      void run(true)
    }, 8000)
    return () => {
      ac.abort()
      window.clearInterval(timer)
      if (backoffTimer !== undefined) window.clearTimeout(backoffTimer)
    }
  }, [view, deepId, loadTimeline, applyThreadDetail])

  useEffect(() => {
    if (!highlightIdeaId) return
    const timer = window.setTimeout(() => setHighlightIdeaId(null), 2200)
    return () => window.clearTimeout(timer)
  }, [highlightIdeaId])

  function focusTimelineIdea(ideaId: string) {
    setHighlightIdeaId(ideaId)
    const el = document.getElementById(`thread-tl-${ideaId}`)
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const resolveFork = useCallback(
    async (action: 'accept' | 'dismiss') => {
      if (!deepId || !forkProposal || busyAction) return
      setBusyAction(true)
      setActionError(null)
      try {
        const res = await fetch(`/api/threads/${deepId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: action === 'accept' ? 'fork_accept' : 'fork_dismiss',
            proposalId: forkProposal.id,
          }),
        })
        const data = (await res.json()) as {
          ok?: boolean
          error?: string
          newThreadId?: string
        }
        if (!res.ok) {
          setActionError(data.error ?? 'Fork action failed')
          return
        }
        setForkProposal(null)
        if (action === 'accept' && data.newThreadId) {
          // Refresh source spine, then open the new fork thread (loadTimeline
          // upserts it into the home list).
          await loadTimeline(deepId)
          setDeepId(data.newThreadId)
          const newLoaded = await loadTimeline(data.newThreadId)
          if (newLoaded) {
            setTimeline(newLoaded.timeline)
            setArcEdges(newLoaded.edges)
            setCrossLinks(newLoaded.crossLinks)
            setForkProposal(newLoaded.forkProposal)
            setActionItems(newLoaded.actionItems)
          }
        } else {
          const loaded = await loadTimeline(deepId)
          if (loaded) {
            setTimeline(loaded.timeline)
            setArcEdges(loaded.edges)
            setCrossLinks(loaded.crossLinks)
            setForkProposal(loaded.forkProposal)
            setActionItems(loaded.actionItems)
          }
        }
      } catch {
        setActionError('Fork action failed')
      } finally {
        setBusyAction(false)
      }
    },
    [deepId, forkProposal, busyAction, loadTimeline]
  )

  function enterDeep(id: string) {
    setDeepId(id)
    setTimeline(timelinesById[id] ?? [])
    setArcEdges(EMPTY_EDGES)
    setCrossLinks([])
    setForkProposal(null)
    setActionItems([])
    setPendingEntailedClaims([])
    setWorkingConjectures([])
    setPinnedConjectureId(null)
    setSubproblems([])
    setNewActionContent('')
    setHighlightIdeaId(null)
    setView('deep')
    setActionError(null)
    setDeepLoadError(null)
  }

  function backHome() {
    setView('home')
    setDeepId(null)
    setArcEdges(EMPTY_EDGES)
    setCrossLinks([])
    setActionItems([])
    setPendingEntailedClaims([])
    setWorkingConjectures([])
    setPinnedConjectureId(null)
    setSubproblems([])
    setClosedItems([])
    setHighlightIdeaId(null)
    setActionError(null)
    setDeepLoadError(null)
    setIsPanelOpen(false)
    setSelectedIdea(null)
    setConnectionsAnchor(null)
  }

  const ideaFromTimeline = useCallback(
    (item: TimelineItem): IdeaData =>
      ideaLookup.get(item.idea_id) ?? fallbackIdeaFromTimeline(item),
    [ideaLookup]
  )

  const openPanel = useCallback((idea: IdeaData) => {
    setSelectedIdea(idea)
    setIsPanelOpen(true)
  }, [])

  const closePanel = useCallback(() => setIsPanelOpen(false), [])

  async function patchThread(
    threadId: string,
    body: Record<string, unknown>
  ): Promise<{ ok: boolean; error?: string; data?: Record<string, unknown> }> {
    const res = await fetch(`/api/threads/${threadId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = (await res.json()) as {
      ok?: boolean
      error?: string
      data?: Record<string, unknown>
    }
    if (!res.ok) return { ok: false, error: data.error ?? 'Request failed' }
    return { ok: true, data: data.data ?? data }
  }

  async function handleDeclare() {
    if (!deepId || busyAction) return
    setBusyAction(true)
    setActionError(null)
    try {
      const body: Record<string, unknown> = { action: 'declare' }
      const td = declareTargetDate.trim()
      if (td) body.targetDate = td
      const result = await patchThread(deepId, body)
      if (!result.ok) {
        setActionError(result.error ?? 'Could not declare')
        return
      }
      setThreads((prev) =>
        prev.map((t) =>
          t.id === deepId
            ? {
                ...t,
                declared: true,
                declared_at:
                  (result.data?.declared_at as string | undefined) ??
                  new Date().toISOString(),
                target_date:
                  (result.data?.target_date as string | null | undefined) ??
                  (td || t.target_date),
                days_until_target: (() => {
                  const next =
                    (result.data?.target_date as string | null | undefined) ??
                    (td || t.target_date)
                  return next ? daysUntilFromYmd(next) : t.days_until_target
                })(),
              }
            : t
        )
      )
      setDeclareTargetDate('')
    } catch {
      setActionError('Could not declare')
    } finally {
      setBusyAction(false)
    }
  }

  async function handleOneShotTargetDate() {
    if (!deepId || busyAction) return
    const td = oneShotTargetDate.trim()
    if (!td) {
      setActionError('Pick a target date')
      return
    }
    setBusyAction(true)
    setActionError(null)
    try {
      // Lighter path: declare action accepts targetDate when already declared.
      const result = await patchThread(deepId, {
        action: 'declare',
        targetDate: td,
      })
      if (!result.ok) {
        setActionError(result.error ?? 'Could not set target date')
        return
      }
      setThreads((prev) =>
        prev.map((t) =>
          t.id === deepId
            ? {
                ...t,
                target_date: td,
                declared: true,
                days_until_target: daysUntilFromYmd(td),
              }
            : t
        )
      )
      setOneShotTargetDate('')
    } catch {
      setActionError('Could not set target date')
    } finally {
      setBusyAction(false)
    }
  }

  async function handlePriorityChange(priority: string) {
    if (!deepId || busyAction) return
    setBusyAction(true)
    setActionError(null)
    try {
      const result = await patchThread(deepId, {
        action: 'set_priority',
        priority,
      })
      if (!result.ok) {
        setActionError(result.error ?? 'Could not set priority')
        return
      }
      setThreads((prev) =>
        prev.map((t) => (t.id === deepId ? { ...t, priority } : t))
      )
    } catch {
      setActionError('Could not set priority')
    } finally {
      setBusyAction(false)
    }
  }

  async function handleCompletionSubmit() {
    if (!deepId || busyAction || !completionPrompt) return
    const note = completionNote.trim()
    if (!note) {
      setActionError('One sentence required before this status change')
      return
    }
    setBusyAction(true)
    setActionError(null)
    try {
      const result = await patchThread(deepId, {
        action:
          completionPrompt === 'delivered' ? 'mark_delivered' : 'mark_archived',
        completionNote: note,
      })
      if (!result.ok) {
        setActionError(result.error ?? 'Could not update status')
        return
      }
      setThreads((prev) => prev.filter((t) => t.id !== deepId))
      setCompletionPrompt(null)
      setCompletionNote('')
      backHome()
    } catch {
      setActionError('Could not update status')
    } finally {
      setBusyAction(false)
    }
  }

  async function handleAddActionItem() {
    if (!deepId || busyAction) return
    const content = newActionContent.trim()
    if (!content) return
    setBusyAction(true)
    setActionError(null)
    try {
      const result = await patchThread(deepId, {
        action: 'action_item_add',
        content,
      })
      if (!result.ok) {
        setActionError(result.error ?? 'Could not add action item')
        return
      }
      const item = result.data as ThreadActionItemView | undefined
      if (item?.id) {
        setActionItems((prev) => [
          ...prev,
          {
            id: item.id,
            content: item.content,
            is_done: item.is_done === true,
            created_at: item.created_at,
            completed_at: item.completed_at ?? null,
          },
        ])
        setNewActionContent('')
      } else {
        const loaded = await loadTimeline(deepId)
        if (loaded) setActionItems(loaded.actionItems)
        setNewActionContent('')
      }
    } catch {
      setActionError('Could not add action item')
    } finally {
      setBusyAction(false)
    }
  }

  async function handleContinueThread() {
    if (!deepThread || continueBusy) return
    const newest = timeline.length > 0 ? timeline[timeline.length - 1] : null
    const pinnedText = researchModelEnabled
      ? workingConjectures.find(
          (c) => c.id === pinnedConjectureId || c.pinned
        )?.claim_text?.trim()
      : null
    const seedQuestion = researchModelEnabled
      ? deepThread.working_question?.trim() || pinnedText
      : deepThread.live_question?.trim()
    const entryAngle = (
      seedQuestion ||
      newest?.content?.trim() ||
      deepThread.title
    ).trim()
    if (!entryAngle) return

    setContinueBusy(true)
    setActionError(null)
    try {
      const res = await fetch('/api/exploration/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idea_id: newest?.idea_id ?? null,
          entry_angle: entryAngle,
          entry_type: seedQuestion ? 'question' : 'angle',
          auto_start: true,
        }),
      })
      const data = (await res.json()) as { session_id?: string; error?: string }
      if (!res.ok || !data.session_id) {
        setActionError(data.error ?? 'Could not open a session')
        return
      }
      router.push(`/exploration/${data.session_id}`)
    } catch {
      setActionError('Could not open a session')
    } finally {
      setContinueBusy(false)
    }
  }

  function handleActionRowAddItem() {
    if (!deepThread?.declared) {
      setActionError('Action items require declaration (Stage 4)')
      const targetId = researchModelEnabled
        ? 'thread-execution-panel'
        : 'thread-side-project'
      document.getElementById(targetId)?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      })
      return
    }
    setShowActionComposer(true)
    setActionError(null)
    window.requestAnimationFrame(() => actionItemInputRef.current?.focus())
  }

  function handleActionRowUpdateStatus() {
    setShowStatusControls(true)
    window.requestAnimationFrame(() => {
      const targetId = researchModelEnabled
        ? 'thread-execution-panel'
        : 'thread-side-priority'
      document.getElementById(targetId)?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      })
      prioritySelectRef.current?.focus()
    })
  }

  async function handleSaveWorkingQuestion(text: string) {
    if (!deepId || busyAction) return
    setBusyAction(true)
    setActionError(null)
    try {
      const result = await patchThread(deepId, {
        action: 'set_working_question',
        workingQuestion: text,
      })
      if (!result.ok) {
        setActionError(result.error ?? 'Could not save working question')
        return
      }
      const saved =
        (result.data?.working_question as string | undefined) ?? text.trim()
      setThreads((prev) =>
        prev.map((t) =>
          t.id === deepId
            ? {
                ...t,
                working_question: saved,
                working_question_edited_at: new Date().toISOString(),
              }
            : t
        )
      )
    } catch {
      setActionError('Could not save working question')
    } finally {
      setBusyAction(false)
    }
  }

  async function handleEntailedClaimVerdict(
    entailedClaimId: string,
    verdict: 'keep' | 'kill'
  ) {
    if (!deepId || busyAction) return
    setBusyAction(true)
    setActionError(null)
    try {
      const result = await patchThread(deepId, {
        action: 'entailed_claim_verdict',
        entailedClaimId,
        verdict,
      })
      if (!result.ok) {
        setActionError(result.error ?? 'Could not update proposed thought')
        return
      }
      const loaded = await loadTimeline(deepId)
      if (loaded) applyThreadDetail(loaded)
    } catch {
      setActionError('Could not update proposed thought')
    } finally {
      setBusyAction(false)
    }
  }

  async function handlePinConjecture(conjectureId: string) {
    if (!deepId || busyAction) return
    setBusyAction(true)
    setActionError(null)
    try {
      const result = await patchThread(deepId, {
        action: 'pin_conjecture',
        conjectureId,
      })
      if (!result.ok) {
        setActionError(result.error ?? 'Could not pin conjecture')
        return
      }
      setPinnedConjectureId(conjectureId)
      setWorkingConjectures((prev) =>
        prev.map((row) => ({
          ...row,
          pinned: row.id === conjectureId,
        }))
      )
    } catch {
      setActionError('Could not pin conjecture')
    } finally {
      setBusyAction(false)
    }
  }

  async function handleUnpinConjecture() {
    if (!deepId || busyAction) return
    setBusyAction(true)
    setActionError(null)
    try {
      const result = await patchThread(deepId, {
        action: 'unpin_conjecture',
      })
      if (!result.ok) {
        setActionError(result.error ?? 'Could not unpin conjecture')
        return
      }
      setPinnedConjectureId(null)
      setWorkingConjectures((prev) =>
        prev.map((row) => ({ ...row, pinned: false }))
      )
    } catch {
      setActionError('Could not unpin conjecture')
    } finally {
      setBusyAction(false)
    }
  }

  async function handleCloseSubproblem(subproblemId: string) {
    if (!deepId || busyAction) return
    setBusyAction(true)
    setActionError(null)
    try {
      const result = await patchThread(deepId, {
        action: 'close_subproblem',
        subproblemId,
      })
      if (!result.ok) {
        setActionError(result.error ?? 'Could not close subproblem')
        return
      }
      setSubproblems((prev) => prev.filter((row) => row.id !== subproblemId))
      const loaded = await loadTimeline(deepId)
      if (loaded) applyThreadDetail(loaded)
    } catch {
      setActionError('Could not close subproblem')
    } finally {
      setBusyAction(false)
    }
  }

  async function handleToggleActionItem(item: ThreadActionItemView) {
    if (!deepId || busyAction) return
    setBusyAction(true)
    setActionError(null)
    try {
      const result = await patchThread(deepId, {
        action: 'action_item_toggle',
        actionItemId: item.id,
        isDone: !item.is_done,
      })
      if (!result.ok) {
        setActionError(result.error ?? 'Could not update action item')
        return
      }
      const updated = result.data as ThreadActionItemView | undefined
      if (updated?.id) {
        setActionItems((prev) =>
          prev.map((row) =>
            row.id === updated.id
              ? {
                  id: updated.id,
                  content: updated.content,
                  is_done: updated.is_done === true,
                  created_at: updated.created_at,
                  completed_at: updated.completed_at ?? null,
                }
              : row
          )
        )
      }
    } catch {
      setActionError('Could not update action item')
    } finally {
      setBusyAction(false)
    }
  }

  function handleCreated(thread: ThreadListItem, usedIdeaIds: string[]) {
    const used = new Set(usedIdeaIds)
    for (const idea of availableIdeas) {
      if (idea.parent_idea_id && used.has(idea.parent_idea_id)) used.add(idea.id)
    }
    setThreads((prev) => [thread, ...prev.filter((t) => t.id !== thread.id)])
    setAvailableIdeas((prev) => prev.filter((idea) => !used.has(idea.id)))
    setCreateOpen(false)
    enterDeep(thread.id)
  }

  async function handleRemove(threadId: string, item: TimelineItem) {
    setBusyAction(true)
    setActionError(null)
    try {
      const res = await fetch(`/api/threads/${threadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'remove', ideaId: item.idea_id }),
      })
      const data = (await res.json()) as { error?: string }
      if (!res.ok) {
        setActionError(data.error ?? 'Could not remove thought')
        return
      }
      setAvailableIdeas((prev) => [
        {
          id: item.idea_id,
          raw_content: item.content,
          created_at: item.confirmed_at,
          is_parent: false,
          is_child: false,
          parent_idea_id: null,
        },
        ...prev.filter((i) => i.id !== item.idea_id),
      ])
      const loaded = await loadTimeline(threadId)
      if (loaded) {
        setTimeline(loaded.timeline)
        setArcEdges(loaded.edges)
        setTimelinesById((prev) => ({
          ...prev,
          [threadId]: loaded.timeline,
        }))
      }
    } catch {
      setActionError('Could not remove thought')
    } finally {
      setBusyAction(false)
    }
  }

  async function handleMove(
    fromThreadId: string,
    item: TimelineItem,
    toThreadId: string
  ) {
    setBusyAction(true)
    setActionError(null)
    try {
      const res = await fetch(`/api/threads/${fromThreadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'move',
          ideaId: item.idea_id,
          toThreadId,
        }),
      })
      const data = (await res.json()) as { error?: string }
      if (!res.ok) {
        setActionError(data.error ?? 'Could not move thought')
        return
      }
      const loaded = await loadTimeline(fromThreadId)
      if (loaded) {
        setTimeline(loaded.timeline)
        setArcEdges(loaded.edges)
      }
      await loadTimeline(toThreadId)
    } catch {
      setActionError('Could not move thought')
    } finally {
      setBusyAction(false)
    }
  }

  async function handleAddIdeas(threadId: string, ideaIds: string[]) {
    setBusyAction(true)
    setActionError(null)
    try {
      const res = await fetch(`/api/threads/${threadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'add', ideaIds }),
      })
      const data = (await res.json()) as { error?: string }
      if (!res.ok) {
        setActionError(data.error ?? 'Could not add thoughts')
        return
      }
      const used = new Set(ideaIds)
      for (const idea of availableIdeas) {
        if (idea.parent_idea_id && used.has(idea.parent_idea_id)) used.add(idea.id)
      }
      setAvailableIdeas((prev) => prev.filter((i) => !used.has(i.id)))
      setEditOpen(false)
      const loaded = await loadTimeline(threadId)
      if (loaded) {
        setTimeline(loaded.timeline)
        setArcEdges(loaded.edges)
        setTimelinesById((prev) => ({
          ...prev,
          [threadId]: loaded.timeline,
        }))
      }
    } catch {
      setActionError('Could not add thoughts')
    } finally {
      setBusyAction(false)
    }
  }

  async function handleMerge(sourceId: string, targetId: string) {
    setBusyAction(true)
    setActionError(null)
    try {
      const res = await fetch('/api/threads/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceThreadId: sourceId,
          targetThreadId: targetId,
        }),
      })
      const data = (await res.json()) as { error?: string }
      if (!res.ok) {
        setActionError(data.error ?? 'Could not merge threads')
        return
      }
      setThreads((prev) => prev.filter((t) => t.id !== sourceId))
      setMergeOpen(false)
      enterDeep(targetId)
    } catch {
      setActionError('Could not merge threads')
    } finally {
      setBusyAction(false)
    }
  }

  const renderTimelineCaptures = (truncateContent: boolean) => {
    if (!deepThread) return null
    if (timeline.length === 0) {
      return <Muted>No captures in this arc yet.</Muted>
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
        {[...timeline].reverse().map((item, i) => {
          const developments = item.developments ?? []
          const hasDevelopment = developments.some(developmentHasVisibleContent)
          const idea = ideaFromTimeline(item)
          const body = truncateContent
            ? truncate(item.content, 280)
            : stripAtMarkersFromContent(item.content)
          return (
            <div
              key={`${truncateContent ? 'legacy' : 'tl'}-${item.idea_id}-${item.position}`}
              id={`thread-tl-${item.idea_id}`}
              style={{
                padding: hasDevelopment ? '16px 14px' : '16px 0',
                margin: hasDevelopment ? '8px 0' : 0,
                borderTop:
                  !hasDevelopment && i === 0
                    ? `1px solid ${colors.border}`
                    : hasDevelopment
                      ? `1px solid rgba(${colors.accentRgb}, 0.16)`
                      : undefined,
                borderBottom: hasDevelopment
                  ? `1px solid rgba(${colors.accentRgb}, 0.08)`
                  : `1px solid ${colors.borderFaint}`,
                borderLeft: hasDevelopment
                  ? `1px solid rgba(${colors.accentRgb}, 0.12)`
                  : undefined,
                borderRight: hasDevelopment
                  ? `1px solid rgba(${colors.accentRgb}, 0.12)`
                  : undefined,
                background:
                  highlightIdeaId === item.idea_id
                    ? accentAlpha(0.08)
                    : hasDevelopment
                      ? 'rgba(139, 92, 246, 0.04)'
                      : undefined,
                borderRadius: hasDevelopment
                  ? 10
                  : highlightIdeaId === item.idea_id
                    ? 8
                    : undefined,
                transition: 'background 0.35s ease',
              }}
            >
              <button
                type="button"
                onClick={() => openPanel(idea)}
                aria-label="Open idea details"
                style={{
                  display: 'block',
                  width: '100%',
                  margin: 0,
                  padding: 0,
                  border: 'none',
                  background: 'transparent',
                  textAlign: 'left',
                  cursor: 'pointer',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 14,
                  lineHeight: 1.55,
                  color: hasDevelopment ? colors.foreground : colors.bodyAlt,
                }}
              >
                {body}
              </button>
              {item.literature_source ? (
                <p
                  style={{
                    margin: '8px 0 0',
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 12,
                    lineHeight: 1.45,
                    color: colors.slateMuted,
                  }}
                >
                  {item.literature_source}
                </p>
              ) : null}
              {researchModelEnabled && item.capture_role ? (
                <div style={{ marginTop: 8 }}>
                  <CaptureRoleChip role={item.capture_role} />
                </div>
              ) : (
                !researchModelEnabled &&
                item.novelty && (
                  <div style={{ marginTop: 8 }}>
                    <NoveltyChip novelty={item.novelty} />
                  </div>
                )
              )}
              {hasDevelopment ? (
                <TimelineDevelopmentHistory developments={developments} />
              ) : null}
              <div
                style={{
                  marginTop: 10,
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 8,
                  alignItems: 'center',
                }}
              >
                <TimelineConnectionTrigger
                  idea={idea}
                  onConnectionClick={(clickedIdea, el) =>
                    setConnectionsAnchor((prev) =>
                      prev?.ideaId === clickedIdea.id
                        ? null
                        : { ideaId: clickedIdea.id, el }
                    )
                  }
                />
                <SmallAction
                  disabled={busyAction}
                  onClick={() => void handleRemove(deepThread.id, item)}
                >
                  Remove
                </SmallAction>
                {threads.filter((t) => t.id !== deepThread.id).length > 0 ? (
                  <MoveSelect
                    disabled={busyAction}
                    threads={threads.filter((t) => t.id !== deepThread.id)}
                    onMove={(toId) => void handleMove(deepThread.id, item, toId)}
                  />
                ) : null}
              </div>
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div
      style={{
        width: '100%',
        minHeight: '100vh',
        background: pageGradients.synthesis,
      }}
    >
      <div
        className="threads-neural-layer"
        aria-hidden
        style={{
          position: 'fixed',
          top: 57,
          left: 220,
          right: 0,
          bottom: 0,
          zIndex: 0,
          pointerEvents: 'none',
          overflow: 'hidden',
        }}
      >
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: pageGradients.synthesisNeural,
          }}
        />
        <NeuralBackground variant="synthesis" />
      </div>

      <main
        className="threads-main purple-scroll"
        style={{
          position: 'relative',
          zIndex: 1,
          minHeight: '100vh',
          padding: view === 'deep' ? '28px 40px 80px' : '40px 48px 96px',
          color: colors.foreground,
        }}
      >
        <AnimatePresence mode="wait">
          {view === 'home' ? (
            <motion.div
              key="home"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.28 }}
            >
              <header
                style={{
                  marginBottom: 40,
                  display: 'flex',
                  alignItems: 'flex-end',
                  justifyContent: 'space-between',
                  gap: 20,
                }}
              >
                <div>
                  <h1
                    style={{
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 34,
                      fontWeight: 600,
                      margin: 0,
                      letterSpacing: '-0.03em',
                      color: colors.hero,
                    }}
                  >
                    Threads
                  </h1>
                  <p
                    style={{
                      margin: '10px 0 0',
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 15,
                      color: colors.foregroundSubtle,
                      lineHeight: 1.55,
                      maxWidth: 420,
                    }}
                  >
                    Continuity of thought — each arc shows where it stands and
                    what it holds. Click to enter.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                  <GhostButton onClick={() => router.push('/threads/manage')}>
                    Manage
                  </GhostButton>
                  {threads.length >= 2 && (
                    <GhostButton onClick={() => setMergeOpen(true)}>
                      Merge
                    </GhostButton>
                  )}
                  <AccentButton onClick={() => setCreateOpen(true)}>
                    New thread
                  </AccentButton>
                </div>
              </header>

              {loadError && <ErrorBanner text={loadError} />}

              {!threads.length && !loadError && (
                <EmptyState
                  onCreate={() => setCreateOpen(true)}
                />
              )}

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 16,
                }}
              >
                {threads.map((t, index) => (
                  <ThreadHomeCard
                    key={t.id}
                    thread={t}
                    timeline={timelinesById[t.id] ?? []}
                    index={index}
                    onOpen={enterDeep}
                    researchModelEnabled={researchModelEnabled}
                  />
                ))}
              </div>
            </motion.div>
          ) : deepThread ? (
              <motion.div
                key="deep"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3 }}
              >
                <button
                  type="button"
                  onClick={backHome}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    marginBottom: 28,
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                    color: colors.slate,
                    cursor: 'pointer',
                  }}
                >
                  All threads
                </button>

                {alsoThread && (
                  <p
                    style={{
                      margin: '0 0 16px',
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 13,
                      color: colors.slate,
                    }}
                  >
                    Also connected:{' '}
                    <button
                      type="button"
                      onClick={() => enterDeep(alsoThread.id)}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        cursor: 'pointer',
                        fontFamily: 'inherit',
                        fontSize: 'inherit',
                        color: colors.hero,
                        textDecoration: 'underline',
                        textUnderlineOffset: 3,
                      }}
                    >
                      {alsoThread.title}
                    </button>
                  </p>
                )}

                {researchModelEnabled ? (
                  <ThreadDetailHeader
                    workingQuestion={deepThread.working_question ?? null}
                    workingQuestionSourceIdeaId={
                      deepThread.working_question_source_idea_id ?? null
                    }
                    workingQuestionEditedAt={
                      deepThread.working_question_edited_at ?? null
                    }
                    capturePositionByIdeaId={
                      new Map(timeline.map((item) => [item.idea_id, item.position]))
                    }
                    chipCounts={{
                      pending_entailed_c_count: pendingEntailedClaims.length,
                      open_subproblems_count: subproblems.length,
                      working_conjectures_count: workingConjectures.length,
                    }}
                    status={deepThread.status}
                    atRisk={deepThread.at_risk}
                    priority={deepThread.priority ?? 'normal'}
                    declared={deepThread.declared}
                    targetDate={deepThread.target_date}
                    daysUntilTarget={deepThread.days_until_target}
                    lastActivityAt={deepThread.last_activity_at}
                    continueBusy={continueBusy}
                    busyAction={busyAction}
                    canMerge={threads.length >= 2}
                    canComplete={
                      deepThread.status !== 'delivered' &&
                      deepThread.status !== 'archived'
                    }
                    onContinue={() => void handleContinueThread()}
                    onMerge={() => setMergeOpen(true)}
                    onMarkDelivered={() => {
                      setCompletionNote('')
                      setActionError(null)
                      setCompletionPrompt('delivered')
                    }}
                    onArchive={() => {
                      setCompletionNote('')
                      setActionError(null)
                      setCompletionPrompt('archived')
                    }}
                    onEdit={() => setEditOpen(true)}
                    onPriorityChange={(p) => void handlePriorityChange(p)}
                    onSaveWorkingQuestion={handleSaveWorkingQuestion}
                  />
                ) : (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 16,
                    marginBottom: 8,
                  }}
                >
                  <h1
                    style={{
                      margin: 0,
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 32,
                      fontWeight: 600,
                      letterSpacing: '-0.03em',
                      color: colors.hero,
                      lineHeight: 1.2,
                    }}
                  >
                    {deepThread.title}
                  </h1>
                  <div style={{ display: 'flex', gap: 8, flexShrink: 0, flexWrap: 'wrap' }}>
                    {deepThread.at_risk && <RiskBadge />}
                    {threads.length >= 2 && (
                      <GhostButton onClick={() => setMergeOpen(true)}>
                        Merge
                      </GhostButton>
                    )}
                    {deepThread.status !== 'delivered' &&
                      deepThread.status !== 'archived' && (
                        <>
                          <GhostButton
                            onClick={() => {
                              setCompletionNote('')
                              setActionError(null)
                              setCompletionPrompt('delivered')
                            }}
                          >
                            Mark delivered
                          </GhostButton>
                          <GhostButton
                            onClick={() => {
                              setCompletionNote('')
                              setActionError(null)
                              setCompletionPrompt('archived')
                            }}
                          >
                            Archive
                          </GhostButton>
                        </>
                      )}
                    <AccentButton onClick={() => setEditOpen(true)}>
                      Edit
                    </AccentButton>
                  </div>
                </div>
                )}

                {actionError && <ErrorBanner text={actionError} />}
                {deepLoadError && (
                  <ErrorBanner
                    text={deepLoadError}
                    onRetry={retryDeepLoad}
                    retrying={deepLoadRetrying}
                  />
                )}

                {completionPrompt && (
                  <section
                    style={{
                      marginTop: 16,
                      padding: '14px 16px',
                      borderRadius: 8,
                      border: `1px solid ${colors.borderStrong}`,
                      background: 'rgba(255,255,255,0.03)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                      maxWidth: 520,
                    }}
                  >
                    <div style={labelStyle}>
                      {completionPrompt === 'delivered'
                        ? 'What was delivered?'
                        : 'Why archive this arc?'}
                    </div>
                    <textarea
                      aria-label="Completion sentence"
                      value={completionNote}
                      disabled={busyAction}
                      rows={2}
                      placeholder="One sentence — required and saved"
                      onChange={(e) => setCompletionNote(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '10px 12px',
                        borderRadius: 6,
                        border: `1px solid ${colors.borderStrong}`,
                        background: 'rgba(0,0,0,0.25)',
                        color: colors.foreground,
                        fontFamily: 'Inter, sans-serif',
                        fontSize: 14,
                        lineHeight: 1.4,
                        resize: 'vertical',
                      }}
                    />
                    <div style={{ display: 'flex', gap: 8 }}>
                      <AccentButton
                        onClick={() => void handleCompletionSubmit()}
                      >
                        {completionPrompt === 'delivered'
                          ? 'Confirm delivered'
                          : 'Confirm archive'}
                      </AccentButton>
                      <GhostButton
                        onClick={() => {
                          setCompletionPrompt(null)
                          setCompletionNote('')
                          setActionError(null)
                        }}
                      >
                        Cancel
                      </GhostButton>
                    </div>
                  </section>
                )}

                {researchModelEnabled && (
                  <ThreadInquiryGrid
                    pendingEntailedClaims={pendingEntailedClaims}
                    workingConjectures={workingConjectures}
                    pinnedConjectureId={pinnedConjectureId}
                    subproblems={subproblems}
                    closedItems={closedItems}
                    timeline={timeline}
                    captureCount={deepThread.capture_count}
                    arcEdges={arcEdges}
                    onFocusIdea={focusTimelineIdea}
                    declared={deepThread.declared}
                    declareTargetDate={declareTargetDate}
                    onDeclareTargetDateChange={setDeclareTargetDate}
                    onDeclare={() => void handleDeclare()}
                    oneShotTargetDate={oneShotTargetDate}
                    onOneShotTargetDateChange={setOneShotTargetDate}
                    onSetTargetDate={() => void handleOneShotTargetDate()}
                    hasTargetDate={!!deepThread.target_date}
                    actionItems={actionItems}
                    newActionContent={newActionContent}
                    onNewActionContentChange={setNewActionContent}
                    onAddActionItem={() => void handleAddActionItem()}
                    onToggleActionItem={(item) => void handleToggleActionItem(item)}
                    busy={busyAction}
                    onEntailedVerdict={handleEntailedClaimVerdict}
                    onPinConjecture={handlePinConjecture}
                    onUnpinConjecture={handleUnpinConjecture}
                    onCloseSubproblem={handleCloseSubproblem}
                    threadId={deepId}
                    workingQuestion={deepThread.working_question}
                    onEvidenceChanged={() => {
                      if (deepId) void loadTimeline(deepId)
                    }}
                  />
                )}

                <div
                  className="threads-deep-layout"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: researchModelEnabled
                      ? 'minmax(0, 1fr)'
                      : 'minmax(0, 1fr) minmax(260px, 340px)',
                    gap: 40,
                    alignItems: 'start',
                    marginTop: researchModelEnabled ? 24 : 28,
                    maxWidth: researchModelEnabled ? 880 : undefined,
                  }}
                >
                  <div className="threads-deep-main">
                    {!researchModelEnabled && (
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 8,
                        alignItems: 'center',
                        marginBottom: 20,
                      }}
                    >
                      <button
                        type="button"
                        disabled={continueBusy}
                        onClick={() => void handleContinueThread()}
                        style={{
                          height: 36,
                          padding: '0 16px',
                          borderRadius: radii.md,
                          border: `1px solid ${accentAlpha(0.45)}`,
                          background: accentAlpha(0.2),
                          color: colors.accentLight,
                          fontFamily: 'Inter, sans-serif',
                          fontSize: 13,
                          fontWeight: 600,
                          cursor: continueBusy ? 'wait' : 'pointer',
                          opacity: continueBusy ? 0.65 : 1,
                          boxShadow: `0 0 20px ${accentAlpha(0.18)}`,
                        }}
                      >
                        {continueBusy ? 'Opening…' : 'Continue this thread'}
                      </button>
                      <GhostButton onClick={handleActionRowAddItem}>
                        Add action item
                      </GhostButton>
                      <GhostButton onClick={handleActionRowUpdateStatus}>
                        Update status
                      </GhostButton>
                      </div>
                    )}
                    {!researchModelEnabled && showActionComposer && deepThread.declared && (
                      <div
                        style={{
                          display: 'flex',
                          gap: 8,
                          alignItems: 'center',
                          marginBottom: 16,
                        }}
                      >
                        <input
                          ref={actionItemInputRef}
                          type="text"
                          value={newActionContent}
                          onChange={(e) => setNewActionContent(e.target.value)}
                          placeholder="Add an action item…"
                          disabled={busyAction}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              void handleAddActionItem()
                            }
                          }}
                          style={{
                            flex: 1,
                            height: 34,
                            padding: '0 10px',
                            borderRadius: 6,
                            border: `1px solid ${colors.borderStrong}`,
                            background: 'rgba(255,255,255,0.03)',
                            color: colors.foreground,
                            fontFamily: 'Inter, sans-serif',
                            fontSize: 13,
                          }}
                        />
                        <button
                          type="button"
                          disabled={busyAction || !newActionContent.trim()}
                          onClick={() => void handleAddActionItem()}
                          style={{
                            height: 34,
                            padding: '0 12px',
                            borderRadius: 6,
                            border: `1px solid ${colors.border}`,
                            background: 'transparent',
                            color: colors.slate,
                            fontFamily: 'Inter, sans-serif',
                            fontSize: 12,
                            cursor:
                              busyAction || !newActionContent.trim()
                                ? 'not-allowed'
                                : 'pointer',
                            opacity:
                              busyAction || !newActionContent.trim() ? 0.5 : 1,
                          }}
                        >
                          Add
                        </button>
                      </div>
                    )}
                    {!researchModelEnabled && showStatusControls && (
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: 8,
                          alignItems: 'center',
                          marginBottom: 16,
                        }}
                      >
                        <select
                          aria-label="Thread priority"
                          value={deepThread.priority ?? 'normal'}
                          disabled={busyAction}
                          onChange={(e) => void handlePriorityChange(e.target.value)}
                          style={{
                            height: 34,
                            padding: '0 10px',
                            borderRadius: 6,
                            border: `1px solid ${colors.borderStrong}`,
                            background: 'rgba(255,255,255,0.03)',
                            color: colors.foreground,
                            fontFamily: 'Inter, sans-serif',
                            fontSize: 13,
                          }}
                        >
                          <option value="high">High</option>
                          <option value="normal">Normal</option>
                          <option value="low">Low</option>
                        </select>
                      </div>
                    )}
                {researchModelEnabled ? (
                  <>
                  <ThreadEvidenceAccordion count={timeline.length}>
                    {renderTimelineCaptures(false)}
                  </ThreadEvidenceAccordion>
                  <ThreadRelatedIdeasFooter
                    links={crossLinks}
                    onOpenThread={enterDeep}
                  />
                  </>
                ) : (
                <section style={{ marginTop: 44 }}>
                  <div style={{ ...labelStyle, marginBottom: 16 }}>Timeline</div>
                  {renderTimelineCaptures(true)}
                </section>
                )}
                  </div>
                  <aside className="threads-deep-side">
                {!researchModelEnabled && (
                <>
                <div id="thread-execution-panel">
                <section
                  id="thread-side-priority"
                  style={{
                    marginTop: 0,
                    padding: '4px 0 4px',
                    borderTop: 'none',
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 20,
                    alignItems: 'flex-end',
                  }}
                >
                  <div>
                    <div style={{ ...labelStyle, marginBottom: 8 }}>Priority</div>
                    <select
                      ref={prioritySelectRef}
                      aria-label="Thread priority"
                      value={deepThread.priority ?? 'normal'}
                      disabled={busyAction}
                      onChange={(e) => void handlePriorityChange(e.target.value)}
                      style={{
                        height: 34,
                        padding: '0 10px',
                        borderRadius: 6,
                        border: `1px solid ${colors.borderStrong}`,
                        background: 'rgba(255,255,255,0.03)',
                        color: colors.foreground,
                        fontFamily: 'Inter, sans-serif',
                        fontSize: 13,
                      }}
                    >
                      <option value="high">High</option>
                      <option value="normal">Normal</option>
                      <option value="low">Low</option>
                    </select>
                  </div>

                  {deepThread.declared ? (
                    <div id="thread-side-project">
                      <div style={{ ...labelStyle, marginBottom: 8 }}>
                        Project
                      </div>
                      <div
                        style={{
                          fontFamily: 'Inter, sans-serif',
                          fontSize: 13,
                          color: colors.bodyAlt,
                          lineHeight: 1.4,
                        }}
                      >
                        Declared
                        {deepThread.declared_at
                          ? ` · ${relativeTime(deepThread.declared_at)}`
                          : ''}
                        {deepThread.target_date
                          ? ` · ${targetDateCopy(deepThread.target_date, deepThread.days_until_target)}`
                          : ''}
                      </div>
                      {!deepThread.target_date && (
                        <div
                          style={{
                            display: 'flex',
                            gap: 8,
                            marginTop: 10,
                            alignItems: 'center',
                          }}
                        >
                          <input
                            type="date"
                            aria-label="Set target date once"
                            value={oneShotTargetDate}
                            disabled={busyAction}
                            onChange={(e) =>
                              setOneShotTargetDate(e.target.value)
                            }
                            style={{
                              height: 34,
                              padding: '0 10px',
                              borderRadius: 6,
                              border: `1px solid ${colors.borderStrong}`,
                              background: 'rgba(255,255,255,0.03)',
                              color: colors.foreground,
                              fontFamily: 'Inter, sans-serif',
                              fontSize: 13,
                            }}
                          />
                          <button
                            type="button"
                            disabled={busyAction || !oneShotTargetDate}
                            onClick={() => void handleOneShotTargetDate()}
                            style={{
                              height: 34,
                              padding: '0 12px',
                              borderRadius: 6,
                              border: `1px solid ${colors.borderStrong}`,
                              background: 'rgba(255,255,255,0.04)',
                              color: colors.accentMuted,
                              fontFamily: 'Inter, sans-serif',
                              fontSize: 12,
                              cursor:
                                busyAction || !oneShotTargetDate
                                  ? 'not-allowed'
                                  : 'pointer',
                              opacity:
                                busyAction || !oneShotTargetDate ? 0.5 : 1,
                            }}
                          >
                            Set target
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div id="thread-side-project">
                      <div style={{ ...labelStyle, marginBottom: 8 }}>
                        Project
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: 8,
                          alignItems: 'center',
                        }}
                      >
                        <input
                          type="date"
                          aria-label="Optional target date at declare"
                          value={declareTargetDate}
                          disabled={busyAction}
                          onChange={(e) =>
                            setDeclareTargetDate(e.target.value)
                          }
                          style={{
                            height: 34,
                            padding: '0 10px',
                            borderRadius: 6,
                            border: `1px solid ${colors.borderStrong}`,
                            background: 'rgba(255,255,255,0.03)',
                            color: colors.foreground,
                            fontFamily: 'Inter, sans-serif',
                            fontSize: 13,
                          }}
                        />
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleDeclare()}
                          style={{
                            height: 34,
                            padding: '0 12px',
                            borderRadius: 6,
                            border: `1px solid rgba(${colors.accentRgb}, 0.35)`,
                            background: `rgba(${colors.accentRgb}, 0.12)`,
                            color: colors.accentMuted,
                            fontFamily: 'Inter, sans-serif',
                            fontSize: 12,
                            cursor: busyAction ? 'not-allowed' : 'pointer',
                            opacity: busyAction ? 0.5 : 1,
                          }}
                        >
                          Declare as project
                        </button>
                      </div>
                      <div
                        style={{
                          marginTop: 6,
                          fontFamily: 'Inter, sans-serif',
                          fontSize: 11,
                          color: colors.slateMuted,
                        }}
                      >
                        Optional target date — set once at declare
                      </div>
                    </div>
                  )}
                </section>

                {deepThread.declared && (
                  <section style={{ marginTop: 22 }}>
                    <div style={{ ...labelStyle, marginBottom: 12 }}>
                      Action items
                      {actionItems.length > 0 ? ` · ${actionItems.length}` : ''}
                    </div>
                    {actionItems.length === 0 ? (
                      <Muted>None yet — add what you intend to finish.</Muted>
                    ) : (
                      <ul
                        style={{
                          margin: 0,
                          padding: 0,
                          listStyle: 'none',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 8,
                        }}
                      >
                        {actionItems.map((item) => (
                          <li
                            key={item.id}
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              gap: 10,
                              padding: '8px 0',
                              borderBottom: `1px solid ${colors.borderFaint}`,
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={item.is_done}
                              disabled={busyAction}
                              aria-label={
                                item.is_done
                                  ? `Mark incomplete: ${item.content}`
                                  : `Mark done: ${item.content}`
                              }
                              onChange={() => void handleToggleActionItem(item)}
                              style={{ marginTop: 3 }}
                            />
                            <span
                              style={{
                                fontFamily: 'Inter, sans-serif',
                                fontSize: 14,
                                lineHeight: 1.45,
                                color: item.is_done
                                  ? colors.slateMuted
                                  : colors.bodyAlt,
                                textDecoration: item.is_done
                                  ? 'line-through'
                                  : 'none',
                              }}
                            >
                              {item.content}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <div
                      style={{
                        marginTop: 12,
                        display: 'flex',
                        gap: 8,
                        alignItems: 'center',
                      }}
                    >
                      <input
                        type="text"
                        value={newActionContent}
                        onChange={(e) => setNewActionContent(e.target.value)}
                        placeholder="Add an action item…"
                        disabled={busyAction}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault()
                            void handleAddActionItem()
                          }
                        }}
                        style={{
                          flex: 1,
                          height: 34,
                          padding: '0 10px',
                          borderRadius: 6,
                          border: `1px solid ${colors.borderStrong}`,
                          background: 'rgba(255,255,255,0.03)',
                          color: colors.foreground,
                          fontFamily: 'Inter, sans-serif',
                          fontSize: 13,
                        }}
                      />
                      <button
                        type="button"
                        disabled={busyAction || !newActionContent.trim()}
                        onClick={() => void handleAddActionItem()}
                        style={{
                          height: 34,
                          padding: '0 12px',
                          borderRadius: 6,
                          border: `1px solid ${colors.border}`,
                          background: 'transparent',
                          color: colors.slate,
                          fontFamily: 'Inter, sans-serif',
                          fontSize: 12,
                          cursor:
                            busyAction || !newActionContent.trim()
                              ? 'not-allowed'
                              : 'pointer',
                          opacity:
                            busyAction || !newActionContent.trim() ? 0.5 : 1,
                        }}
                      >
                        Add
                      </button>
                    </div>
                  </section>
                )}

                </div>
                </>
                )}

                {!researchModelEnabled && (
                <section
                  style={{
                    marginTop: 22,
                    padding: '28px 0 8px',
                    borderTop: `1px solid ${colors.border}`,
                    position: 'relative',
                  }}
                >
                  <div
                    aria-hidden
                    style={{
                      position: 'absolute',
                      left: '20%',
                      top: 40,
                      width: 420,
                      height: 420,
                      borderRadius: '50%',
                      background: `radial-gradient(circle, ${accentAlpha(0.09)} 0%, transparent 68%)`,
                      pointerEvents: 'none',
                    }}
                  />
                  <div style={{ ...labelStyle, marginBottom: 12 }}>Live claim</div>
                  <p
                    style={{
                      margin: 0,
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 22,
                      fontWeight: 500,
                      lineHeight: 1.45,
                      color: colors.foreground,
                      letterSpacing: '-0.015em',
                      position: 'relative',
                    }}
                  >
                    {deepThread.live_question ??
                      'Synthesis runs after confirmed captures — last completed state only.'}
                  </p>
                  <p
                    style={{
                      margin: '8px 0 0',
                      fontSize: 12,
                      color: colors.slateMuted,
                      fontFamily: 'Inter, sans-serif',
                      position: 'relative',
                    }}
                  >
                    The live claim of this arc.
                  </p>
                  {timeline.some((item) => item.novelty) && (
                    <div style={{ marginTop: 10, position: 'relative' }}>
                      {(() => {
                        const latest = [...timeline]
                          .filter((item) => item.novelty)
                          .sort((a, b) => b.position - a.position)[0]
                        return latest?.novelty ? (
                          <NoveltyChip novelty={latest.novelty} />
                        ) : null
                      })()}
                    </div>
                  )}
                  {deepThread.synthesis_updated_at && (
                    <p
                      style={{
                        margin: '12px 0 0',
                        fontSize: 12,
                        color: colors.slateMuted,
                        fontFamily: 'Inter, sans-serif',
                      }}
                    >
                      Updated {relativeTime(deepThread.synthesis_updated_at)}
                    </p>
                  )}
                </section>
                )}

                {forkProposal && (
                  <section
                    role="group"
                    aria-label="Thread fork proposal"
                    style={{
                      marginTop: 22,
                      padding: '12px 14px',
                      borderLeft: `2px solid rgba(${colors.accentRgb}, 0.45)`,
                      background: 'rgba(255,255,255,0.015)',
                      borderTop: `1px solid ${colors.borderFaint}`,
                      borderRight: `1px solid ${colors.borderFaint}`,
                      borderBottom: `1px solid ${colors.borderFaint}`,
                      borderRadius: '0 8px 8px 0',
                    }}
                  >
                    <div style={{ ...labelStyle, marginBottom: 8, color: colors.slateMuted }}>
                      System · fork proposal
                    </div>
                    <p
                      style={{
                        margin: '0 0 12px',
                        fontFamily: 'Inter, sans-serif',
                        fontSize: 14,
                        lineHeight: 1.5,
                        color: colors.foreground,
                      }}
                    >
                      This thread may have split into two directions — split it?
                    </p>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void resolveFork('accept')}
                        style={{
                          height: 28,
                          padding: '0 12px',
                          borderRadius: 6,
                          border: `1px solid rgba(${colors.accentRgb}, 0.35)`,
                          background: `rgba(${colors.accentRgb}, 0.12)`,
                          color: colors.accentMuted,
                          fontFamily: 'Inter, sans-serif',
                          fontSize: 12,
                          cursor: busyAction ? 'not-allowed' : 'pointer',
                          opacity: busyAction ? 0.5 : 1,
                        }}
                      >
                        Split thread
                      </button>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void resolveFork('dismiss')}
                        style={{
                          height: 28,
                          padding: '0 12px',
                          borderRadius: 6,
                          border: `1px solid ${colors.border}`,
                          background: 'transparent',
                          color: colors.slate,
                          fontFamily: 'Inter, sans-serif',
                          fontSize: 12,
                          cursor: busyAction ? 'not-allowed' : 'pointer',
                          opacity: busyAction ? 0.5 : 1,
                        }}
                      >
                        Not now
                      </button>
                    </div>
                  </section>
                )}

                {!researchModelEnabled && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 22,
                    marginTop: 22,
                  }}
                >
                  <section>
                    <div style={{ ...labelStyle, marginBottom: 10 }}>
                      Open tensions
                    </div>
                    {deepThread.open_tensions.length === 0 ? (
                      <Muted>None yet.</Muted>
                    ) : (
                      <ul style={listReset}>
                        {deepThread.open_tensions.map((t) => (
                          <li key={t} style={listItem}>
                            {t}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                  <section>
                    <div style={{ ...labelStyle, marginBottom: 10 }}>
                      Resolved fronts
                    </div>
                    {deepThread.resolved_fronts.length === 0 ? (
                      <Muted>None yet.</Muted>
                    ) : (
                      <ul style={listReset}>
                        {deepThread.resolved_fronts.map((t) => (
                          <li key={t} style={listItem}>
                            {t}
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
                )}

                {!researchModelEnabled && (
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 22,
                    marginTop: 22,
                  }}
                >
                  <section>
                    <div style={{ ...labelStyle, marginBottom: 10 }}>
                      Connections
                      {arcEdges.connections.length > 0
                        ? ` · ${arcEdges.connections.length}`
                        : ''}
                    </div>
                    {arcEdges.connections.length === 0 ? (
                      <Muted>None in this arc yet.</Muted>
                    ) : (
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 12,
                        }}
                      >
                        {arcEdges.connections.map((edge) => (
                          <ArcEdgeCard
                            key={edge.id}
                            edge={edge}
                            onFocusIdea={focusTimelineIdea}
                          />
                        ))}
                      </div>
                    )}
                  </section>
                  <section>
                    <div style={{ ...labelStyle, marginBottom: 10 }}>
                      Contradictions
                      {arcEdges.contradictions.length > 0
                        ? ` · ${arcEdges.contradictions.length}`
                        : ''}
                    </div>
                    {arcEdges.contradictions.length === 0 ? (
                      <Muted>None in this arc yet.</Muted>
                    ) : (
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 12,
                        }}
                      >
                        {arcEdges.contradictions.map((edge) => (
                          <ArcEdgeCard
                            key={edge.id}
                            edge={edge}
                            onFocusIdea={focusTimelineIdea}
                            contradiction
                          />
                        ))}
                      </div>
                    )}
                  </section>
                </div>
                )}

                <section style={{ marginTop: 22 }}>
                  {!researchModelEnabled ? (
                  <>
                  <div style={{ ...labelStyle, marginBottom: 10 }}>
                    Linked threads
                    {crossLinks.length > 0 ? ` · ${crossLinks.length}` : ''}
                  </div>
                  {crossLinks.length === 0 ? (
                    <Muted>None in this arc yet.</Muted>
                  ) : (
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 12,
                      }}
                    >
                      {crossLinks.map((link) => (
                        <button
                          key={link.linkId}
                          type="button"
                          onClick={() => enterDeep(link.otherThreadId)}
                          style={{
                            textAlign: 'left',
                            padding: '12px 14px',
                            borderRadius: radii.md,
                            ...glass.panel,
                            cursor: 'pointer',
                            fontFamily: 'Inter, sans-serif',
                          }}
                        >
                          <div
                            style={{
                              fontSize: 14,
                              fontWeight: 600,
                              color: colors.foreground,
                              letterSpacing: '-0.01em',
                            }}
                          >
                            {link.otherThreadTitle}
                          </div>
                          <div
                            style={{
                              marginTop: 6,
                              fontSize: 12,
                              color: colors.slateMuted,
                            }}
                          >
                            Linked ·{' '}
                            {link.direction === 'source'
                              ? 'originated from'
                              : 'linked to'}{' '}
                            · {relativeTime(link.created_at)}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                  </>
                  ) : null}
                </section>

                  </aside>
                </div>
              </motion.div>
          ) : (
              <motion.div
                key="deep-missing"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3 }}
              >
                <button
                  type="button"
                  onClick={backHome}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    marginBottom: 28,
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                    color: colors.slate,
                    cursor: 'pointer',
                  }}
                >
                  All threads
                </button>
                {deepLoadError ? (
                  <ErrorBanner
                    text={deepLoadError}
                    onRetry={retryDeepLoad}
                    retrying={deepLoadRetrying}
                  />
                ) : (
                  <Muted>Loading this thread…</Muted>
                )}
              </motion.div>
          )}
        </AnimatePresence>
      </main>

      {createOpen && (
        <CreateThreadModal
          availableIdeas={availableIdeas}
          onClose={() => setCreateOpen(false)}
          onCreated={handleCreated}
        />
      )}

      {editOpen && deepThread && (
        <EditThreadModal
          thread={deepThread}
          availableIdeas={availableIdeas}
          busy={busyAction}
          onClose={() => setEditOpen(false)}
          onAdd={(ids) => void handleAddIdeas(deepThread.id, ids)}
          onRename={async (title) => {
            setBusyAction(true)
            try {
              const res = await fetch(`/api/threads/${deepThread.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'rename', title }),
              })
              if (!res.ok) {
                const data = (await res.json()) as { error?: string }
                setActionError(data.error ?? 'Could not rename')
                return
              }
              setThreads((prev) =>
                prev.map((t) =>
                  t.id === deepThread.id ? { ...t, title } : t
                )
              )
            } finally {
              setBusyAction(false)
            }
          }}
        />
      )}

      {mergeOpen && (deepThread || threads[0]) && (
        <MergeThreadModal
          current={deepThread ?? threads[0]!}
          others={threads.filter(
            (t) => t.id !== (deepThread?.id ?? threads[0]?.id)
          )}
          busy={busyAction}
          onClose={() => setMergeOpen(false)}
          onMerge={(sourceId, targetId) => void handleMerge(sourceId, targetId)}
        />
      )}

      <IdeaPanel
        idea={selectedIdea}
        isOpen={isPanelOpen}
        onClose={closePanel}
        feedbackActive={feedbackActive}
      />
      {connectionsAnchor && (
        <ConnectionsPopover
          isOpen
          ideaId={connectionsAnchor.ideaId}
          anchorContent={
            timeline.find((row) => row.idea_id === connectionsAnchor.ideaId)
              ?.content ??
            ideaLookup.get(connectionsAnchor.ideaId)?.raw_content ??
            selectedIdea?.raw_content ??
            null
          }
          connections={
            ideaLookup.get(connectionsAnchor.ideaId)?.connections ??
            selectedIdea?.connections ??
            []
          }
          anchorRef={{ current: connectionsAnchor.el as HTMLButtonElement }}
          onOpenPanel={(ideaId) => {
            const nextIdea = ideaLookup.get(ideaId)
            if (nextIdea) {
              setSelectedIdea(nextIdea)
              setIsPanelOpen(true)
            }
            setConnectionsAnchor(null)
          }}
          onClose={() => setConnectionsAnchor(null)}
        />
      )}

      <style>{`
        @media (max-width: 900px) {
          .threads-neural-layer { left: 0 !important; }
          .threads-main { padding: 24px 16px 64px !important; }
          .threads-deep-split { grid-template-columns: 1fr !important; }
          /* Intentional: stack timeline+developments above the side column. Same content, one column. */
          .threads-deep-layout { grid-template-columns: 1fr !important; gap: 28px !important; }
        }
      `}</style>
    </div>
  )
}

const listReset: React.CSSProperties = {
  margin: 0,
  padding: 0,
  listStyle: 'none',
}

const listItem: React.CSSProperties = {
  fontFamily: 'Inter, sans-serif',
  fontSize: 14,
  lineHeight: 1.5,
  color: colors.bodyAlt,
  marginBottom: 10,
  paddingLeft: 14,
  borderLeft: `2px solid ${accentAlpha(0.35)}`,
}

function Muted({ children }: { children: React.ReactNode }) {
  return (
    <p
      style={{
        margin: 0,
        fontFamily: 'Inter, sans-serif',
        fontSize: 14,
        color: colors.slateMuted,
      }}
    >
      {children}
    </p>
  )
}

function parseDevelopmentTextList(raw: unknown): string[] {
  if (raw == null) return []
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item).trim()).filter(Boolean)
  }
  const text = String(raw).trim()
  if (!text) return []
  if (text.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(text)
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item).trim()).filter(Boolean)
      }
    } catch {
      /* fall through to plain-text splitting */
    }
  }
  const byBlank = text.split(/\n\n+/).map((s) => s.trim()).filter(Boolean)
  if (byBlank.length > 1) return byBlank
  return [text]
}

function asDevelopmentBlob(raw: unknown): Record<string, unknown> | null {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>
  }
  if (typeof raw !== 'string') return null
  const text = raw.trim()
  if (!text.startsWith('{')) return null
  try {
    const parsed: unknown = JSON.parse(text)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
  } catch {
    return null
  }
  return null
}

function titlesFromDevelopmentAngles(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item) => {
      if (typeof item === 'string') return item.trim()
      if (item && typeof item === 'object' && 'title' in item) {
        return String((item as { title: unknown }).title).trim()
      }
      return ''
    })
    .filter(Boolean)
}

/** Display fields: column values, or a JSON blob stuffed into suggested_angles (signal). */
function visibleDevelopmentContent(d: ThreadIdeaDevelopment): {
  opening: string
  angles: string[]
  questions: string[]
} {
  let opening = (d.opening_paragraph ?? '').trim()
  let angles = parseDevelopmentTextList(d.suggested_angles)
  let questions = parseDevelopmentTextList(d.questions_to_explore)

  const blob = asDevelopmentBlob(d.suggested_angles)
  if (blob) {
    if (angles.length === 1 && angles[0].trim().startsWith('{')) angles = []
    if (!opening && typeof blob.opening_paragraph === 'string') {
      opening = blob.opening_paragraph.trim()
    }
    const nestedAngles = parseDevelopmentTextList(blob.suggested_angles)
    if (nestedAngles.length) angles = nestedAngles
    const titles = titlesFromDevelopmentAngles(blob.development_angles)
    if (titles.length) angles = titles
    const nestedQuestions = parseDevelopmentTextList(
      blob.questions_to_explore ?? blob.research_questions
    )
    if (nestedQuestions.length) questions = nestedQuestions
  }

  return {
    opening,
    angles: angles.slice(0, 3),
    questions: questions.slice(0, 5),
  }
}

const PROGRESSION_SOURCE_LABEL: Record<string, string> = {
  advisor: 'Advisor',
  validator: 'Validator',
  analyst: 'Analyst',
  explainer: 'Explainer',
  executor: 'Executor',
}

const PROGRESSION_CHIP_LABEL: Record<string, string> = {
  advisor: 'adv',
  validator: 'val',
  analyst: 'anl',
  explainer: 'exp',
  executor: 'ex',
}

function developmentHasVisibleContent(d: ThreadIdeaDevelopment): boolean {
  const visible = visibleDevelopmentContent(d)
  return Boolean(visible.opening || visible.angles.length || visible.questions.length)
}

function TimelineDevelopmentHistory({
  developments,
}: {
  developments: ThreadIdeaDevelopment[]
}) {
  const preferredIndex = (() => {
    const latest = developments.findIndex((d) => d.is_latest)
    const latestIndex = latest >= 0 ? latest : Math.max(0, developments.length - 1)
    if (
      developments[latestIndex] &&
      developmentHasVisibleContent(developments[latestIndex])
    ) {
      return latestIndex
    }
    const withContent = developments.findIndex(developmentHasVisibleContent)
    return withContent >= 0 ? withContent : latestIndex
  })()
  const [idx, setIdx] = useState(preferredIndex)

  useEffect(() => {
    setIdx(preferredIndex)
  }, [preferredIndex])

  const active = developments[idx] ?? developments[developments.length - 1]
  if (!active) return null

  const visible = visibleDevelopmentContent(active)
  const opening = visible.opening
  const angles = visible.angles
  const questions = visible.questions
  const trigger = (active.triggered_by ?? '').toLowerCase()
  const isLive = trigger === 'explorer_live'
  const progressionSource = PROGRESSION_SOURCE_LABEL[trigger]

  return (
    <div style={{ marginTop: 14 }}>
      {developments.length > 1 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            marginBottom: 10,
            flexWrap: 'wrap',
          }}
        >
          {developments.map((dev, i) => {
            const isActive = i === idx
            return (
              <button
                key={dev.id}
                type="button"
                onClick={() => setIdx(i)}
                style={{
                  height: 24,
                  padding: '0 10px',
                  borderRadius: 6,
                  background: isActive
                    ? 'rgba(139,92,246,0.15)'
                    : 'rgba(255,255,255,0.04)',
                  border: isActive
                    ? '1px solid rgba(139,92,246,0.35)'
                    : '1px solid rgba(255,255,255,0.08)',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  fontWeight: 700,
                  color: isActive ? '#a78bfa' : '#475569',
                  cursor: 'pointer',
                }}
              >
                {PROGRESSION_CHIP_LABEL[(dev.triggered_by ?? '').toLowerCase()] ??
                  `v${dev.version_number}`}
              </button>
            )
          })}
        </div>
      )}
      {opening ? (
        <div
          style={{
            background: 'rgba(139, 92, 246, 0.05)',
            borderLeft: '3px solid #8b5cf6',
            padding: 16,
            borderRadius: '0 8px 8px 0',
          }}
        >
          <p
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 14,
              color: '#e2e8f0',
              lineHeight: 1.75,
              margin: 0,
            }}
          >
            {opening}
          </p>
        </div>
      ) : null}
      {angles.length > 0 && (
        <ul
          style={{
            margin: opening ? '10px 0 0' : 0,
            padding: 0,
            listStyle: 'none',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          {angles.map((angle, i) => (
            <li
              key={`${i}-${angle.slice(0, 48)}`}
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
                fontStyle: 'italic',
                color: 'rgba(167, 139, 250, 0.75)',
                lineHeight: 1.6,
              }}
            >
              • {angle}
            </li>
          ))}
        </ul>
      )}
      {questions.length > 0 && (
        <ul
          style={{
            margin: opening || angles.length ? '10px 0 0' : 0,
            padding: 0,
            listStyle: 'none',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          {questions.map((question, i) => (
            <li
              key={`${i}-${question.slice(0, 48)}`}
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
                color: 'rgba(148, 163, 184, 0.9)',
                lineHeight: 1.6,
              }}
            >
              {question}
            </li>
          ))}
        </ul>
      )}
      {(isLive || progressionSource) && (
        <div
          style={{
            marginTop: 8,
            fontFamily: 'Inter, sans-serif',
            fontSize: 10,
            letterSpacing: '0.04em',
            color: 'rgba(148, 163, 184, 0.55)',
          }}
        >
          {isLive ? 'from a live session' : `from ${progressionSource}`}
        </div>
      )}
    </div>
  )
}

function ArcEdgeCard({
  edge,
  onFocusIdea,
  contradiction = false,
}: {
  edge: ThreadArcEdge
  onFocusIdea: (ideaId: string) => void
  contradiction?: boolean
}) {
  const note = contradiction
    ? edge.contradiction_reason?.trim() || claimInsightForAgents(edge)
    : claimInsightForAgents(edge)
  const linkLabel = contradiction ? 'CONTRADICTS' : connectionCaption(edge).toUpperCase()

  return (
    <div
      style={{
        padding: '12px 14px',
        borderRadius: radii.md,
        ...(contradiction
          ? {
              border: '1px solid rgba(248,113,113,0.28)',
              background: 'rgba(248,113,113,0.06)',
            }
          : glass.panel),
      }}
    >
      <button
        type="button"
        onClick={() => onFocusIdea(edge.source_idea_id)}
        style={{
          display: 'block',
          width: '100%',
          textAlign: 'left',
          background: 'none',
          border: 'none',
          padding: 0,
          cursor: 'pointer',
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          lineHeight: 1.45,
          color: colors.bodyAlt,
        }}
      >
        {truncate(edge.source_content, 100) || 'Thought'}
      </button>
      <div
        style={{
          margin: '6px 0',
          fontFamily: 'ui-monospace, Menlo, monospace',
          fontSize: 10,
          letterSpacing: '0.08em',
          color: contradiction
            ? 'rgba(248,113,113,0.75)'
            : colors.accentMuted,
        }}
      >
        {linkLabel}
      </div>
      <button
        type="button"
        onClick={() => onFocusIdea(edge.target_idea_id)}
        style={{
          display: 'block',
          width: '100%',
          textAlign: 'left',
          background: 'none',
          border: 'none',
          padding: 0,
          cursor: 'pointer',
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          lineHeight: 1.45,
          color: colors.bodyAlt,
        }}
      >
        {truncate(edge.target_content, 100) || 'Thought'}
      </button>
      {note && (
        <p
          style={{
            margin: '10px 0 0',
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            lineHeight: 1.5,
            color: colors.foregroundSubtle,
          }}
        >
          {note}
        </p>
      )}
    </div>
  )
}

function ErrorBanner({
  text,
  onRetry,
  retrying = false,
}: {
  text: string
  onRetry?: () => void
  retrying?: boolean
}) {
  return (
    <div
      role="alert"
      style={{
        marginBottom: 16,
        padding: '12px 14px',
        borderRadius: radii.md,
        border: '1px solid rgba(248,113,113,0.35)',
        background: 'rgba(248,113,113,0.08)',
        fontSize: 13,
        fontFamily: 'Inter, sans-serif',
        color: '#fecaca',
        maxWidth: 560,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
      }}
    >
      <span>{text}</span>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          disabled={retrying}
          aria-label="Retry loading thread"
          style={{
            flexShrink: 0,
            height: 28,
            padding: '0 12px',
            borderRadius: 6,
            border: '1px solid rgba(254,202,202,0.35)',
            background: 'rgba(254,202,202,0.08)',
            color: '#fecaca',
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            fontWeight: 600,
            cursor: retrying ? 'wait' : 'pointer',
            opacity: retrying ? 0.65 : 1,
          }}
        >
          {retrying ? 'Retrying…' : 'Retry'}
        </button>
      )}
    </div>
  )
}

function EmptyState({ onCreate }: { onCreate: () => void }) {
  return (
    <div
      style={{
        ...glass.panel,
        padding: '40px 32px',
        borderRadius: radii.sheet,
        maxWidth: 520,
      }}
    >
      <p
        style={{
          margin: 0,
          fontFamily: 'Inter, sans-serif',
          fontSize: 15,
          color: colors.bodyAlt,
          lineHeight: 1.55,
        }}
      >
        No threads yet. Start one here, or capture on{' '}
        <Link href="/dashboard" style={{ color: colors.accentLight }}>
          All Thoughts
        </Link>{' '}
        and confirm the proposal.
      </p>
      <div style={{ marginTop: 20 }}>
        <AccentButton onClick={onCreate}>Create a thread</AccentButton>
      </div>
    </div>
  )
}

function AccentButton({
  children,
  onClick,
}: {
  children: React.ReactNode
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        padding: '10px 16px',
        borderRadius: radii.md,
        border: `1px solid ${accentAlpha(0.35)}`,
        background: accentAlpha(0.14),
        color: colors.accentLight,
        fontFamily: 'Inter, sans-serif',
        fontSize: 13,
        fontWeight: 600,
        cursor: 'pointer',
      }}
    >
      {children}
    </button>
  )
}

function GhostButton({
  children,
  onClick,
}: {
  children: React.ReactNode
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        padding: '10px 16px',
        borderRadius: radii.md,
        border: `1px solid ${colors.borderStrong}`,
        background: 'rgba(255,255,255,0.03)',
        color: colors.slate,
        fontFamily: 'Inter, sans-serif',
        fontSize: 13,
        fontWeight: 600,
        cursor: 'pointer',
      }}
    >
      {children}
    </button>
  )
}

function TimelineConnectionTrigger({
  idea,
  onConnectionClick,
}: {
  idea: IdeaData
  onConnectionClick: (idea: IdeaData, anchor: HTMLElement) => void
}) {
  const connectionCount = idea.connectionCount
  if (connectionCount > 0) {
    return (
      <motion.div
        className="idea-card-conn"
        role="button"
        tabIndex={0}
        aria-label={`View ${connectionCount} connections`}
        onClick={(e) => {
          e.stopPropagation()
          onConnectionClick(idea, e.currentTarget)
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return
          e.preventDefault()
          e.stopPropagation()
          onConnectionClick(idea, e.currentTarget)
        }}
        whileHover={{ background: 'rgba(139,92,246,0.1)' }}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 4,
          cursor: 'pointer',
          padding: '2px 4px',
          borderRadius: 4,
        }}
      >
        <Share2Icon size={12} color={colors.accent} />
        <span
          style={{
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 11,
            color: colors.accent,
          }}
        >
          {connectionCount}
        </span>
      </motion.div>
    )
  }

  return (
    <div
      className="idea-card-conn"
      style={{ display: 'flex', alignItems: 'center', gap: 4 }}
    >
      <Share2Icon size={12} color="rgba(232, 232, 242, 0.25)" />
      <span
        style={{
          fontFamily: 'JetBrains Mono, monospace',
          fontSize: 11,
          color: 'rgba(232, 232, 242, 0.25)',
        }}
      >
        {connectionCount}
      </span>
    </div>
  )
}

function SmallAction({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      style={{
        padding: '4px 10px',
        borderRadius: radii.sm,
        border: `1px solid ${colors.border}`,
        background: 'rgba(255,255,255,0.03)',
        color: colors.slate,
        fontFamily: 'Inter, sans-serif',
        fontSize: 11,
        cursor: disabled ? 'wait' : 'pointer',
        opacity: disabled ? 0.6 : 1,
      }}
    >
      {children}
    </button>
  )
}

function MoveSelect({
  threads,
  onMove,
  disabled,
}: {
  threads: ThreadListItem[]
  onMove: (threadId: string) => void
  disabled?: boolean
}) {
  return (
    <select
      disabled={disabled}
      defaultValue=""
      onChange={(e) => {
        const v = e.target.value
        if (v) {
          onMove(v)
          e.target.value = ''
        }
      }}
      style={{
        padding: '4px 8px',
        borderRadius: radii.sm,
        border: `1px solid ${colors.border}`,
        background: 'rgba(0,0,0,0.25)',
        color: colors.slate,
        fontFamily: 'Inter, sans-serif',
        fontSize: 11,
        maxWidth: 180,
        cursor: disabled ? 'wait' : 'pointer',
      }}
    >
      <option value="" disabled>
        Move to…
      </option>
      {threads.map((t) => (
        <option key={t.id} value={t.id}>
          {truncate(t.title, 40)}
        </option>
      ))}
    </select>
  )
}

function EditThreadModal({
  thread,
  availableIdeas,
  busy,
  onClose,
  onAdd,
  onRename,
}: {
  thread: ThreadListItem
  availableIdeas: AvailableIdea[]
  busy: boolean
  onClose: () => void
  onAdd: (ideaIds: string[]) => void
  onRename: (title: string) => Promise<void>
}) {
  const [title, setTitle] = useState(thread.title)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return availableIdeas.slice(0, 40)
    return availableIdeas
      .filter((idea) => idea.raw_content.toLowerCase().includes(q))
      .slice(0, 40)
  }, [availableIdeas, query])

  function childIdsOf(parentId: string): string[] {
    return availableIdeas
      .filter((idea) => idea.parent_idea_id === parentId)
      .map((idea) => idea.id)
  }

  function toggle(id: string) {
    const kids = childIdsOf(id)
    setSelected((prev) => {
      if (prev.includes(id)) {
        const drop = new Set([id, ...kids])
        return prev.filter((x) => !drop.has(x))
      }
      return [...new Set([...prev, id, ...kids])]
    })
  }

  if (!mounted) return null

  return createPortal(
    <ModalShell title="Edit thread" onClose={onClose} ariaLabel="Edit thread">
      <p style={modalHint}>
        Rename or attach more thoughts. Remove and move live on the timeline.
      </p>
      <FieldLabel>Title</FieldLabel>
      <div style={{ display: 'flex', gap: 8 }}>
        <div style={{ flex: 1 }}>
          <TextInput value={title} onChange={setTitle} />
        </div>
        <button
          type="button"
          disabled={busy || !title.trim() || title.trim() === thread.title}
          onClick={() => void onRename(title.trim())}
          style={{
            padding: '0 14px',
            borderRadius: radii.md,
            border: `1px solid ${accentAlpha(0.35)}`,
            background: accentAlpha(0.12),
            color: colors.accentLight,
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            fontWeight: 600,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          Save title
        </button>
      </div>
      <FieldLabel>
        Add thoughts
        {selected.length > 0 ? ` · ${selected.length} selected` : ''}
      </FieldLabel>
      <TextInput
        value={query}
        onChange={setQuery}
        placeholder="Search unthreaded thoughts…"
      />
      <IdeaPicker
        ideas={filtered}
        empty={availableIdeas.length === 0}
        selected={selected}
        onToggle={toggle}
      />
      <ModalActions
        onCancel={onClose}
        cancelLabel="Close"
        busy={busy}
        primaryDisabled={selected.length === 0}
        primaryLabel={
          busy
            ? 'Adding…'
            : `Add ${selected.length} thought${selected.length === 1 ? '' : 's'}`
        }
        onPrimary={() => onAdd(selected)}
      />
    </ModalShell>,
    document.body
  )
}

const modalHint: React.CSSProperties = {
  margin: '6px 0 0',
  fontFamily: 'Inter, sans-serif',
  fontSize: 13,
  color: colors.foregroundSubtle,
  lineHeight: 1.45,
}

const modalTitle: React.CSSProperties = {
  margin: 0,
  fontFamily: 'Inter, sans-serif',
  fontSize: 18,
  fontWeight: 600,
  color: colors.foreground,
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ ...labelStyle, marginTop: 16, marginBottom: 8 }}>{children}</div>
  )
}

function TextInput({
  value,
  onChange,
  placeholder,
  autoFocus,
}: {
  value: string
  onChange: (v: string) => void
  placeholder?: string
  autoFocus?: boolean
}) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      autoFocus={autoFocus}
      style={{
        width: '100%',
        boxSizing: 'border-box',
        padding: '11px 14px',
        borderRadius: radii.md,
        border: `1px solid ${colors.borderStrong}`,
        background: 'rgba(0,0,0,0.25)',
        color: colors.foreground,
        fontFamily: 'Inter, sans-serif',
        fontSize: 14,
        outline: 'none',
        marginBottom: 4,
      }}
    />
  )
}

function IdeaPicker({
  ideas,
  empty,
  selected,
  onToggle,
}: {
  ideas: AvailableIdea[]
  empty: boolean
  selected: string[]
  onToggle: (id: string) => void
}) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        maxHeight: 240,
        overflowY: 'auto',
        marginTop: 8,
      }}
    >
      {ideas.length === 0 ? (
        <Muted>
          {empty ? 'No unthreaded thoughts yet.' : 'No matches.'}
        </Muted>
      ) : (
        ideas.map((idea) => {
          const on = selected.includes(idea.id)
          return (
            <button
              key={idea.id}
              type="button"
              onClick={() => onToggle(idea.id)}
              style={{
                textAlign: 'left',
                padding: '10px 12px',
                borderRadius: radii.md,
                border: on
                  ? `1px solid ${accentAlpha(0.4)}`
                  : `1px solid ${colors.border}`,
                background: on ? accentAlpha(0.1) : 'rgba(255,255,255,0.02)',
                cursor: 'pointer',
                color: colors.bodyAlt,
              }}
            >
              <div
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 13,
                  lineHeight: 1.4,
                }}
              >
                {truncate(idea.raw_content, 140)}
              </div>
            </button>
          )
        })
      )}
    </div>
  )
}

function ModalShell({
  title,
  ariaLabel,
  onClose,
  children,
}: {
  title: string
  ariaLabel: string
  onClose: () => void
  children: React.ReactNode
}) {
  return (
    <div
      role="dialog"
      aria-modal
      aria-label={ariaLabel}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        ...glass.overlay,
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 520,
          maxHeight: 'min(84vh, 720px)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: radii.sheet,
          ...glass.modal,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: '22px 24px 8px' }}>
          <h2 style={modalTitle}>{title}</h2>
        </div>
        <div style={{ padding: '0 24px 8px', overflowY: 'auto', flex: 1 }}>
          {children}
        </div>
      </div>
    </div>
  )
}

function ModalActions({
  onCancel,
  onPrimary,
  busy,
  primaryLabel,
  cancelLabel = 'Cancel',
  primaryDisabled,
}: {
  onCancel: () => void
  onPrimary: () => void
  busy: boolean
  primaryLabel: string
  cancelLabel?: string
  primaryDisabled?: boolean
}) {
  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'flex-end',
        gap: 10,
        padding: '16px 0 12px',
        marginTop: 12,
        borderTop: `1px solid ${colors.border}`,
      }}
    >
      <GhostButton onClick={onCancel}>{cancelLabel}</GhostButton>
      <button
        type="button"
        disabled={busy || primaryDisabled}
        onClick={onPrimary}
        style={{
          padding: '9px 16px',
          borderRadius: radii.md,
          border: `1px solid ${accentAlpha(0.4)}`,
          background: accentAlpha(0.18),
          color: colors.accentLight,
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          fontWeight: 600,
          cursor: busy || primaryDisabled ? 'not-allowed' : 'pointer',
          opacity: busy || primaryDisabled ? 0.6 : 1,
        }}
      >
        {primaryLabel}
      </button>
    </div>
  )
}
