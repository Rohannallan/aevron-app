'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { logBehavioralEvent } from '@/lib/behavioral-events'
import { createClient } from '@/lib/supabase/client'
import { fetchIdeaDevelopmentVersions } from '@/lib/data/fetch-scoped-bootstrap-rows'
import {
  fetchAdvisorOutput,
  fetchAnalystOutput,
  fetchDomainStanceMetaByAgentTypes,
  fetchExplainerOutput,
  fetchExecutorOutput,
  fetchLatestAgentType,
  fetchProgressionHistory,
  fetchProgressionOutputByStep,
  fetchSignalOutput,
  fetchValidatorOutput,
} from '@/lib/data/fetch-validator-output'
import type { DomainStanceMeta } from '@/lib/agents/domain-stance-meta'
import type { AdvisorOutput } from '@/app/agents/advisor'
import type { AnalystOutput } from '@/app/agents/analyst'
import type { ExplainerOutput } from '@/app/agents/explainer'
import type { ExecutorOutput } from '@/app/agents/executor-output'
import type { SignalOutput } from '@/app/agents/signal'
import type { ValidatorOutput } from '@/app/agents/validator'
import { Maximize2Icon, Minimize2Icon, SparklesIcon, XIcon } from './Icons'
import AdvisorOutputSection from './AdvisorOutputSection'
import AnalystOutputSection from './AnalystOutputSection'
import DomainStanceCue from './DomainStanceCue'
import ExplainerOutputSection from './ExplainerOutputSection'
import SignalOutputSection from './SignalOutputSection'
import ValidatorOutputSection from './ValidatorOutputSection'
import type { Development, IdeaData } from './types'
import { FormattedDate, RelativeTime } from '@/components/ClientTime'
import VersionTimeline from './VersionTimeline'
import DevelopmentModal from './DevelopmentModal'
import DevelopmentFeedbackSection from './DevelopmentFeedbackSection'
import ProgressionSection from './ProgressionSection'
import DevelopFromCaptureSection from './DevelopFromCaptureSection'
import { IdeaEntityChips } from './IdeaEntityChips'
import { hasAgentOutput, hasLatestDevelopment } from '@/lib/ideas/agent-output-status'
import {
  applyPillMutedHover,
  pillMuted,
  resetPillMutedHover,
} from '@/lib/ui/pill-button'
import { sortConnectionsForDisplay } from '@/lib/connections/sort-connections-for-display'
import {
  connectionCaption,
  claimInsightForAgents,
  relationshipGloss,
} from '@/lib/claims'
import ConnectionInsightEditor from './ConnectionInsightEditor'
import { syncDevelopedIntoStore } from '@/lib/dashboard/sync-developed-into-store'
import { useLiveIdea } from '@/lib/dashboard/use-live-idea'
import { useAppStore } from '@/lib/stores/app-store'

const PANEL_REFRESH_POLL_MS = 5000

function formatExecutorArtifactLabel(artifactType: string): string {
  const labels: Record<string, string> = {
    gtm_outreach_sequence: 'GTM plan',
    study_plan: 'Study plan',
    research_plan: 'Research plan',
    pitch_narrative: 'Pitch narrative',
    campaign_brief: 'Campaign brief',
    product_roadmap: 'Product roadmap',
    hiring_brief: 'Hiring brief',
    generic_execution_plan: 'Execution plan',
  }
  return labels[artifactType] ?? 'Execution plan'
}

const PROGRESSION_AGENT_BADGE: Record<string, { bg: string; color: string; label: string }> = {
  validator: { bg: 'rgba(16, 185, 129, 0.15)', color: '#34d399', label: 'Validated' },
  advisor: { bg: 'rgba(59, 130, 246, 0.15)', color: '#60a5fa', label: 'Advised' },
  analyst: { bg: 'rgba(20, 184, 166, 0.15)', color: '#2dd4bf', label: 'Analysed' },
  explainer: { bg: 'rgba(59, 130, 246, 0.15)', color: '#60a5fa', label: 'Explained' },
  executor: { bg: 'rgba(249, 115, 22, 0.15)', color: '#fb923c', label: 'Executed' },
  signal: { bg: 'rgba(234, 179, 8, 0.15)', color: '#fde047', label: 'Signal' },
}

const isProgressionAgent = (type: string | null): type is keyof typeof PROGRESSION_AGENT_BADGE =>
  type != null && type in PROGRESSION_AGENT_BADGE

function completedAgentFromIdea(idea: IdeaData | null | undefined): string | null {
  if (!idea) return null
  const withSignal = idea as IdeaData & { signal_status?: string | null }
  if (withSignal.signal_status === 'completed') return 'signal'
  if (idea.executor_status === 'completed') return 'executor'
  if (idea.explainer_status === 'completed') return 'explainer'
  if (idea.analyst_status === 'completed') return 'analyst'
  if (idea.advisor_status === 'completed') return 'advisor'
  if (idea.validator_status === 'completed') return 'validator'
  if (idea.developer_status === 'completed' || hasLatestDevelopment(idea)) return 'developer'
  return null
}

const dismissedAnglesCache = new Map<string, Set<number>>()

type Props = {
  idea: IdeaData | null
  isOpen: boolean
  onClose: () => void
  activeVersionIdx?: number
  feedbackActive?: boolean
}

export default function IdeaPanel({
  idea,
  isOpen,
  onClose,
  activeVersionIdx,
  feedbackActive: feedbackActiveProp = true,
}: Props) {
  const router = useRouter()
  const liveIdea = useLiveIdea(idea)
  const panelIdea = liveIdea ?? idea
  const open = isOpen && panelIdea !== null
  const panelScrollRef = useRef<HTMLDivElement>(null)
  const liveConnections = useMemo(
    () => sortConnectionsForDisplay(panelIdea?.connections ?? []),
    [panelIdea?.connections]
  )

  const [versionIdx, setVersionIdx] = useState(activeVersionIdx ?? 0)
  const [developmentVersions, setDevelopmentVersions] = useState<Development[]>(
    idea?.developments ?? []
  )
  const [versionsLoading, setVersionsLoading] = useState(false)
  const [explorationLoading, setExplorationLoading] = useState<string | null>(null)
  const [sessions, setSessions] = useState<
    Array<{
      id: string
      entry_angle: string
      entry_type: 'angle' | 'question'
      session_thesis: string | null
      turn_count: number
      started_at: string
      ended_at: string | null
      status: string
    }>
  >([])
  const [sessionsLoading, setSessionsLoading] = useState(false)
  const [feedbackActive, setFeedbackActive] = useState(feedbackActiveProp)
  const [dismissedAngles, setDismissedAngles] = useState<Set<number>>(
    () => dismissedAnglesCache.get(idea?.id ?? '') ?? new Set()
  )
  const [isRedeveloping, setIsRedeveloping] = useState(false)
  const [validatorOutput, setValidatorOutput] = useState<ValidatorOutput | null>(null)
  const [advisorOutput, setAdvisorOutput] = useState<AdvisorOutput | null>(null)
  const [analystOutput, setAnalystOutput] = useState<AnalystOutput | null>(null)
  const [explainerOutput, setExplainerOutput] = useState<ExplainerOutput | null>(null)
  const [executorOutput, setExecutorOutput] = useState<ExecutorOutput | null>(null)
  const [domainStanceByAgent, setDomainStanceByAgent] = useState<
    Record<string, DomainStanceMeta | null>
  >({})
  const [signalOutput, setSignalOutput] = useState<SignalOutput | null>(null)
  const [latestAgentType, setLatestAgentType] = useState<string | null>(null)
  const [progressionHistory, setProgressionHistory] = useState<
    Array<{ agent_type: string; label: string; created_at: string; step_index: number }>
  >([])
  const [selectedAgentType, setSelectedAgentType] = useState<string | null>(null)
  const [selectedOutput, setSelectedOutput] = useState<Record<string, unknown> | null>(null)
  const [selectedStepLabel, setSelectedStepLabel] = useState<string | null>(null)
  const [stepLoading, setStepLoading] = useState(false)
  const [validatorLoading, setValidatorLoading] = useState(false)
  const [rejectionInputIdx, setRejectionInputIdx] = useState<number | null>(null)
  const [rejectionReasons, setRejectionReasons] = useState<Record<number, string>>({})
  const [pendingProgressionAgent, setPendingProgressionAgent] = useState<string | null>(null)
  const [manualOrchestratePending, setManualOrchestratePending] = useState(false)
  const [explorerGate, setExplorerGate] = useState<{
    gateStatus: string | null
    explorerPending: boolean
    hasActiveSession: boolean
    activeSessionId: string | null
  } | null>(null)
  const [isExpanded, setIsExpanded] = useState(false)

  useEffect(() => {
    setFeedbackActive(feedbackActiveProp)
  }, [feedbackActiveProp])

  useEffect(() => {
    if (!open) return
    const syncFeedbackActive = async () => {
      try {
        const supabase = createClient()
        const {
          data: { user },
        } = await supabase.auth.getUser()
        if (!user) return
        const { data } = await supabase
          .from('user_profiles')
          .select('feedback_active')
          .eq('user_id', user.id)
          .single()
        if (data) setFeedbackActive(data.feedback_active ?? true)
      } catch (err) {
        console.error('[IdeaPanel] failed to load feedback_active:', err)
      }
    }
    void syncFeedbackActive()
  }, [open])

  // Reset version index only when the idea changes
  useEffect(() => {
    setVersionIdx(activeVersionIdx ?? 0)
  }, [idea?.id, activeVersionIdx])

  useEffect(() => {
    setDevelopmentVersions(idea?.developments ?? [])
  }, [idea?.developments])

  useEffect(() => {
    if (!idea?.id) return
    setDismissedAngles(dismissedAnglesCache.get(idea.id) ?? new Set())
    setIsRedeveloping(false)
    setValidatorOutput(null)
    setAdvisorOutput(null)
    setAnalystOutput(null)
    setExplainerOutput(null)
    setExecutorOutput(null)
    setSignalOutput(null)
    setDomainStanceByAgent({})
    setLatestAgentType(null)
    setProgressionHistory([])
    setSelectedAgentType(null)
    setSelectedOutput(null)
    setSelectedStepLabel(null)
    setManualOrchestratePending(false)
    setExplorerGate(null)
  }, [idea?.id])

  useEffect(() => {
    if (!open || !panelIdea?.id) return
    panelScrollRef.current?.scrollTo({ top: 0 })
  }, [open, panelIdea?.id])

  useEffect(() => {
    if (!open || !panelIdea?.id || !hasAgentOutput(panelIdea)) return
    const supabase = createClient()
    void logBehavioralEvent(supabase, {
      eventType: 'opened_development',
      ideaId: panelIdea.id,
      metadata: { source: 'idea_panel' },
    })
  }, [open, panelIdea?.id, panelIdea])

  const loadDevelopmentVersions = useCallback(async (options?: { silent?: boolean }) => {
    if (!panelIdea?.id) return
    if (!options?.silent) setVersionsLoading(true)
    try {
      const supabase = createClient()
      const versions = await fetchIdeaDevelopmentVersions(supabase, panelIdea.id)
      setDevelopmentVersions(versions)
    } catch (err) {
      console.error('[IdeaPanel] failed to load development versions:', err)
    } finally {
      if (!options?.silent) setVersionsLoading(false)
    }
  }, [panelIdea?.id])

  const loadProgressionData = useCallback(
    async (options?: { silent?: boolean }) => {
      if (!panelIdea?.id) return
      if (!options?.silent) setValidatorLoading(true)
      try {
        const supabase = createClient()
        const [agentType, validatorData, advisorData, analystData, explainerData, executorData, signalData, history, stanceMap] =
          await Promise.all([
            fetchLatestAgentType(supabase, panelIdea.id),
            fetchValidatorOutput(supabase, panelIdea.id),
            fetchAdvisorOutput(supabase, panelIdea.id),
            fetchAnalystOutput(supabase, panelIdea.id),
            fetchExplainerOutput(supabase, panelIdea.id),
            fetchExecutorOutput(supabase, panelIdea.id),
            fetchSignalOutput(supabase, panelIdea.id),
            fetchProgressionHistory(supabase, panelIdea.id),
            fetchDomainStanceMetaByAgentTypes(supabase, panelIdea.id, [
              'analyst',
              'advisor',
              'validator',
              'explainer',
              'executor',
              'developer',
              'signal',
            ]),
          ])
        setLatestAgentType(agentType)
        setValidatorOutput(validatorData)
        setAdvisorOutput(advisorData)
        setAnalystOutput(analystData)
        setExplainerOutput(explainerData)
        setExecutorOutput(executorData?.output ?? null)
        setSignalOutput(signalData)
        setDomainStanceByAgent(stanceMap)
        setProgressionHistory(history)
        if (!options?.silent) {
          setSelectedAgentType(null)
          setSelectedOutput(null)
          setSelectedStepLabel(null)
        }
      } catch (err) {
        console.error('[IdeaPanel] failed to load progression data:', err)
      } finally {
        if (!options?.silent) setValidatorLoading(false)
      }
    },
    [panelIdea?.id]
  )

  const refreshPanelData = useCallback(
    async (options?: { silent?: boolean }) => {
      await Promise.all([
        loadProgressionData(options),
        loadDevelopmentVersions(options),
      ])
      const userId = useAppStore.getState().userId
      if (userId && panelIdea?.id) {
        void syncDevelopedIntoStore(userId, panelIdea.id)
      }
    },
    [loadDevelopmentVersions, loadProgressionData, panelIdea?.id]
  )

  useEffect(() => {
    if (!open || !panelIdea?.id) return

    let cancelled = false
    void (async () => {
      try {
        const res = await fetch(`/api/ideas/${panelIdea.id}/resolve-explorer-gate`, {
          method: 'POST',
        })
        if (!res.ok || cancelled) return
        const data = (await res.json()) as {
          gateStatus?: string | null
          explorerPending?: boolean
          hasActiveSession?: boolean
          activeSessionId?: string | null
          downgraded?: boolean
        }
        if (cancelled) return
        setExplorerGate({
          gateStatus: data.gateStatus ?? null,
          explorerPending: Boolean(data.explorerPending),
          hasActiveSession: Boolean(data.hasActiveSession),
          activeSessionId: data.activeSessionId ?? null,
        })
        if (data.downgraded) {
          void refreshPanelData({ silent: true })
        }
      } catch (err) {
        console.error('[IdeaPanel] resolve-explorer-gate failed:', err)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [open, panelIdea?.id, refreshPanelData])

  const handleProgressionStepClick = useCallback(
    async (entry: {
      agent_type: string
      label: string
      step_index: number
    }) => {
      if (!panelIdea?.id) return

      const isLatest =
        progressionHistory.length > 0 &&
        entry.label === progressionHistory[progressionHistory.length - 1]?.label

      if (isLatest && !selectedAgentType) return

      if (selectedStepLabel === entry.label) {
        setSelectedAgentType(null)
        setSelectedOutput(null)
        setSelectedStepLabel(null)
        return
      }

      if (isLatest) {
        setSelectedAgentType(null)
        setSelectedOutput(null)
        setSelectedStepLabel(null)
        return
      }

      setStepLoading(true)
      try {
        const supabase = createClient()
        const output = await fetchProgressionOutputByStep(
          supabase,
          panelIdea.id,
          entry.agent_type,
          entry.step_index
        )
        setSelectedAgentType(entry.agent_type)
        setSelectedOutput(output)
        setSelectedStepLabel(entry.label)
      } catch {
        // silent fail
      } finally {
        setStepLoading(false)
      }
    },
    [idea?.id, progressionHistory, selectedAgentType, selectedStepLabel]
  )

  const handlePanelRefresh = useCallback(() => {
    void refreshPanelData({ silent: true })
  }, [refreshPanelData])

  const handleProgressionAgentStarted = useCallback((agent: string) => {
    setPendingProgressionAgent(agent)
    void refreshPanelData({ silent: true })
  }, [refreshPanelData])

  useEffect(() => {
    if (!pendingProgressionAgent) return
    if (latestAgentType === pendingProgressionAgent) {
      setPendingProgressionAgent(null)
      void refreshPanelData({ silent: false })
    }
  }, [latestAgentType, pendingProgressionAgent, refreshPanelData])

  useEffect(() => {
    if (!open || !panelIdea?.id) return
    void refreshPanelData()
  }, [open, panelIdea?.id, refreshPanelData])

  useEffect(() => {
    if (!open || !panelIdea?.id) return
    void loadDevelopmentVersions({ silent: true })
  }, [open, panelIdea?.id, panelIdea?.developments, loadDevelopmentVersions])

  const agentIsRunning = Boolean(
    manualOrchestratePending ||
      pendingProgressionAgent ||
      panelIdea?.developer_status === 'running' ||
      panelIdea?.validator_status === 'running' ||
      panelIdea?.advisor_status === 'running' ||
      panelIdea?.analyst_status === 'running' ||
      panelIdea?.executor_status === 'running' ||
      panelIdea?.explainer_status === 'running'
  )

  useEffect(() => {
    if (!manualOrchestratePending || !panelIdea) return
    if (hasAgentOutput(panelIdea) || hasLatestDevelopment(panelIdea)) {
      setManualOrchestratePending(false)
    }
  }, [manualOrchestratePending, panelIdea])

  useEffect(() => {
    if (!open || !panelIdea?.id || !agentIsRunning) return

    const pollId = window.setInterval(() => {
      void refreshPanelData({ silent: true })
    }, PANEL_REFRESH_POLL_MS)

    return () => window.clearInterval(pollId)
  }, [agentIsRunning, open, panelIdea?.id, refreshPanelData])

  // Realtime — refresh panel when new agent output lands for this idea
  useEffect(() => {
    if (!open || !panelIdea?.id) return
    const supabase = createClient()

    const channel = supabase
      .channel(`idea-progression-${panelIdea.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'idea_progressions',
          filter: `idea_id=eq.${panelIdea.id}`,
        },
        () => {
          void refreshPanelData({ silent: true })
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'developments',
          filter: `idea_id=eq.${panelIdea.id}`,
        },
        () => {
          void refreshPanelData({ silent: true })
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'ideas',
          filter: `id=eq.${panelIdea.id}`,
        },
        () => {
          void refreshPanelData({ silent: true })
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [open, panelIdea?.id, refreshPanelData])

  useEffect(() => {
    if (!open) setIsExpanded(false)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (isExpanded) {
        setIsExpanded(false)
        return
      }
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose, isExpanded])

  useEffect(() => {
    if (!idea?.id) return
    const loadSessions = async () => {
      setSessionsLoading(true)
      try {
        const supabase = createClient()
        const [{ data: sessionRows }, { data: development }] = await Promise.all([
          supabase
            .from('exploration_sessions')
            .select('id, entry_angle, entry_type, turn_count, started_at, ended_at, status')
            .eq('idea_id', idea.id)
            .eq('status', 'completed')
            .is('deleted_at', null)
            .order('started_at', { ascending: false })
            .limit(5),
          supabase
            .from('developments')
            .select('session_thesis')
            .eq('idea_id', idea.id)
            .eq('is_latest', true)
            .maybeSingle(),
        ])

        const thesis = development?.session_thesis ?? null
        setSessions(
          (sessionRows ?? []).map((s, index) => ({
            id: s.id,
            entry_angle: s.entry_angle,
            entry_type: s.entry_type as 'angle' | 'question',
            session_thesis: index === 0 ? thesis : null,
            turn_count: s.turn_count,
            started_at: s.started_at,
            ended_at: s.ended_at,
            status: s.status,
          }))
        )
      } catch (err) {
        console.error('[IdeaPanel] failed to load sessions:', err)
      } finally {
        setSessionsLoading(false)
      }
    }
    loadSessions()
  }, [idea?.id])

  const dev = developmentVersions[versionIdx] ?? null

  const latestHistoryAgent =
    progressionHistory[progressionHistory.length - 1]?.agent_type ?? null

  // If store/fetch data has no latestAgentType yet, fall back to history/status/output data.
  const activeAgentType = selectedAgentType
    ?? latestAgentType
    ?? panelIdea?.latest_agent_type
    ?? latestHistoryAgent
    ?? completedAgentFromIdea(panelIdea)
    ?? (signalOutput ? 'signal' : null)
    ?? (validatorOutput ? 'validator' : null)
    ?? (advisorOutput ? 'advisor' : null)
    ?? (analystOutput ? 'analyst' : null)
    ?? (explainerOutput ? 'explainer' : null)
    ?? (executorOutput ? 'executor' : null)
  const outputLoading = validatorLoading || stepLoading

  const displayValidatorOutput =
    activeAgentType === 'validator'
      ? selectedAgentType === 'validator' && selectedOutput
        ? (selectedOutput as unknown as ValidatorOutput)
        : validatorOutput
      : null

  const displayAdvisorOutput =
    activeAgentType === 'advisor'
      ? selectedAgentType === 'advisor' && selectedOutput
        ? (selectedOutput as unknown as AdvisorOutput)
        : advisorOutput
      : null

  const displayAnalystOutput =
    activeAgentType === 'analyst'
      ? selectedAgentType === 'analyst' && selectedOutput
        ? (selectedOutput as unknown as AnalystOutput)
        : analystOutput
      : null

  const displayExplainerOutput =
    activeAgentType === 'explainer'
      ? selectedAgentType === 'explainer' && selectedOutput
        ? (selectedOutput as unknown as ExplainerOutput)
        : explainerOutput
      : null

  const displayExecutorOutput =
    activeAgentType === 'executor'
      ? selectedAgentType === 'executor' && selectedOutput
        ? (selectedOutput as unknown as ExecutorOutput)
        : executorOutput
      : null

  const displaySignalOutput =
    activeAgentType === 'signal'
      ? selectedAgentType === 'signal' && selectedOutput
        ? (selectedOutput as unknown as SignalOutput)
        : signalOutput
      : null

  const progressionOutputForNext: Record<string, unknown> | null =
    selectedOutput ??
    (activeAgentType === 'validator'
      ? (validatorOutput as Record<string, unknown> | null)
      : activeAgentType === 'advisor'
        ? (advisorOutput as Record<string, unknown> | null)
        : activeAgentType === 'analyst'
          ? (analystOutput as Record<string, unknown> | null)
          : activeAgentType === 'executor'
            ? (executorOutput as Record<string, unknown> | null)
            : activeAgentType === 'explainer'
              ? (explainerOutput as Record<string, unknown> | null)
              : activeAgentType === 'signal'
                ? (signalOutput as Record<string, unknown> | null)
                : null)

  const showDeveloperOutput =
    hasLatestDevelopment(panelIdea) &&
    !!dev &&
    (activeAgentType === 'developer' || !isProgressionAgent(activeAgentType)) &&
    !(outputLoading && activeAgentType == null && !selectedAgentType)

  const outputGateStatus =
    explorerGate?.gateStatus ?? panelIdea?.output_agent_gate?.status
  const explorerPending =
    explorerGate?.explorerPending ??
    (outputGateStatus === 'EXPLORER' && !hasAgentOutput(panelIdea))
  const tier1ReadyForOutput =
    panelIdea?.status === 'connected' ||
    panelIdea?.status === 'held' ||
    panelIdea?.status === 'tagged'
  const showDevelopFromCapture =
    tier1ReadyForOutput &&
    !hasAgentOutput(panelIdea) &&
    !hasLatestDevelopment(panelIdea) &&
    (outputGateStatus === 'SILENT' ||
      outputGateStatus === 'EXPLORER' ||
      explorerPending) &&
    !agentIsRunning
  const angles = dev?.suggested_angles
    ? dev.suggested_angles.split('\n\n').filter(Boolean)
    : []

  const handleStartSession = async (entryAngle: string, entryType: 'angle' | 'question') => {
    if (!idea?.id) return
    setExplorationLoading(entryAngle)
    try {
      const response = await fetch('/api/exploration/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          idea_id: idea.id,
          entry_angle: entryAngle,
          entry_type: entryType,
        }),
      })
      if (!response.ok) throw new Error('Failed to start session')
      const data = await response.json()
      router.push(`/exploration/${data.session_id}`)
    } catch (err) {
      console.error('[IdeaPanel] failed to start exploration session:', err)
      setExplorationLoading(null)
    }
  }

  const exploreButtonStyle = {
    display: 'inline-flex' as const,
    alignItems: 'center' as const,
    gap: 6,
    marginTop: 10,
    marginLeft: 0,
    padding: '6px 14px',
    borderRadius: 20,
    border: '1px solid rgba(139, 92, 246, 0.3)',
    background: 'rgba(139, 92, 246, 0.08)',
    color: '#a78bfa',
    fontSize: 11,
    fontWeight: 500,
    fontFamily: 'Inter, sans-serif',
    letterSpacing: '0.04em',
    cursor: 'pointer' as const,
    transition: 'all 0.2s ease',
  }

  const angleCardStyle = (active: boolean) => ({
    borderRadius: 10,
    border: `1px solid ${active ? 'rgba(139, 92, 246, 0.22)' : 'rgba(255, 255, 255, 0.08)'}`,
    background: active ? 'rgba(139, 92, 246, 0.06)' : 'rgba(255, 255, 255, 0.02)',
    padding: '12px 12px 14px',
    transition: 'border-color 0.2s ease, background 0.2s ease',
  })

  const angleSecondaryButtonStyle = {
    padding: '6px 14px',
    borderRadius: 8,
    border: '1px solid rgba(255, 255, 255, 0.1)',
    background: 'rgba(255, 255, 255, 0.04)',
    color: '#94a3b8',
    fontSize: 12,
    fontFamily: 'Inter, sans-serif',
    fontWeight: 500,
    cursor: 'pointer' as const,
    transition: 'background 0.15s ease, border-color 0.15s ease, color 0.15s ease',
  }

  const handleRejectAngle = async (idx: number, angleText: string, reason: string) => {
    const next = new Set(dismissedAngles).add(idx)
    setDismissedAngles(next)
    dismissedAnglesCache.set(idea?.id ?? '', next)
    setRejectionInputIdx(null)
    if (!dev?.id || !idea?.id) return

    setIsRedeveloping(true)

    try {
      const res = await fetch('/api/ideas/reject-angle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          development_id: dev.id,
          idea_id: idea.id,
          angle_index: idx,
          angle_text: angleText,
          rejection_reason: reason || null,
        }),
      })

      if (res.ok) {
        // Agent 3 has completed — re-fetch the latest development
        const supabase = createClient()
        const versions = await fetchIdeaDevelopmentVersions(supabase, idea.id)
        if (versions.length > 0) {
          setDevelopmentVersions(versions)
          setVersionIdx(0)
          // Clear dismissed angles — new development has new angles
          const empty = new Set<number>()
          setDismissedAngles(empty)
          dismissedAnglesCache.set(idea.id, empty)
        }
      }
    } catch (e) {
      console.error('[IdeaPanel] reject-angle failed:', e)
    } finally {
      setIsRedeveloping(false)
    }
  }

  return (
    <DevelopmentModal
      isOpen={open}
      onClose={onClose}
      isExpanded={isExpanded}
      onToggleExpand={() => setIsExpanded((prev) => !prev)}
      panelClassName="idea-panel-sheet"
      width="45vw"
      minWidth={420}
      maxWidth={640}
      zIndexBackdrop={90}
      zIndexPanel={100}
    >
      {panelIdea && (
          <div ref={panelScrollRef} className="panel-scroll idea-panel-content" style={{ padding: 28, position: 'relative', height: '100%', overflowY: 'auto' }}>
            {/* Header actions */}
            <div
              style={{
                position: 'absolute',
                top: 20,
                right: 20,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <div className="hidden md:flex items-center gap-2">
                <button
                  type="button"
                  className="btn-icon-press idea-panel-expand"
                  onClick={() => setIsExpanded((prev) => !prev)}
                  title={isExpanded ? 'Collapse' : 'Expand to full screen'}
                  aria-label={isExpanded ? 'Collapse panel' : 'Expand panel to full screen'}
                  style={{
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: '#64748b',
                    padding: 4,
                    display: 'flex',
                    alignItems: 'center',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.color = '#f1f5f9')}
                  onMouseLeave={(e) => (e.currentTarget.style.color = '#64748b')}
                >
                  {isExpanded ? (
                    <Minimize2Icon size={16} color="currentColor" />
                  ) : (
                    <Maximize2Icon size={16} color="currentColor" />
                  )}
                </button>
              </div>
              <button
                className="btn-icon-press idea-panel-close"
                onClick={onClose}
                aria-label="Close"
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: '#64748b',
                  padding: 4,
                  display: 'flex',
                  alignItems: 'center',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.color = '#f1f5f9')}
                onMouseLeave={(e) => (e.currentTarget.style.color = '#64748b')}
              >
                <XIcon size={18} color="currentColor" />
              </button>
            </div>

            {/* Status badge */}
            {activeAgentType !== null ? (
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                height: 24,
                padding: '0 10px',
                borderRadius: 12,
                background: isProgressionAgent(activeAgentType)
                  ? PROGRESSION_AGENT_BADGE[activeAgentType].bg
                  : 'rgba(139, 92, 246, 0.15)',
                color: isProgressionAgent(activeAgentType)
                  ? PROGRESSION_AGENT_BADGE[activeAgentType].color
                  : '#a78bfa',
                fontSize: 11,
                fontWeight: 500,
              }}>
                <SparklesIcon size={12} color={
                  isProgressionAgent(activeAgentType)
                    ? PROGRESSION_AGENT_BADGE[activeAgentType].color
                    : '#a78bfa'
                } />
                {activeAgentType === 'developer'
                  ? hasLatestDevelopment(panelIdea)
                    ? 'Developed'
                    : 'Developing'
                  : isProgressionAgent(activeAgentType)
                    ? PROGRESSION_AGENT_BADGE[activeAgentType].label
                    : hasLatestDevelopment(panelIdea)
                      ? 'Developed'
                      : 'Processed'}
              </div>
            ) : panelIdea?.output_agent_gate?.status === 'AUTO_OUTPUT' &&
              !hasLatestDevelopment(panelIdea) ? (
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                height: 24,
                padding: '0 10px',
                borderRadius: 12,
                background: 'rgba(139, 92, 246, 0.12)',
                color: '#a78bfa',
                fontSize: 11,
                fontWeight: 500,
              }}>
                {agentIsRunning ? 'Developing…' : 'Queued for output agents…'}
              </div>
            ) : manualOrchestratePending ? (
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                height: 24,
                padding: '0 10px',
                borderRadius: 12,
                background: 'rgba(139, 92, 246, 0.12)',
                color: '#a78bfa',
                fontSize: 11,
                fontWeight: 500,
              }}>
                Developing…
              </div>
            ) : explorerPending && outputGateStatus === 'EXPLORER' ? (
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                height: 24,
                padding: '0 10px',
                borderRadius: 12,
                background: 'rgba(236, 72, 153, 0.12)',
                color: '#f472b6',
                fontSize: 11,
                fontWeight: 500,
              }}>
                Explore pending
              </div>
            ) : (
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                height: 24,
                padding: '0 10px',
                borderRadius: 12,
                background: 'rgba(255,255,255,0.06)',
                color: '#64748b',
                fontSize: 11,
                fontWeight: 500,
              }}>
                Raw
              </div>
            )}

            {/* Title */}
            <h2 style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 22,
              fontWeight: 700,
              color: '#f1f5f9',
              marginTop: 12,
              marginBottom: 0,
              lineHeight: 1.3,
            }}>
              {panelIdea.raw_content}
            </h2>

            <IdeaEntityChips ideaId={panelIdea.id} />

            {showDevelopFromCapture && panelIdea ? (
              <DevelopFromCaptureSection
                ideaId={panelIdea.id}
                ideaContent={panelIdea.raw_content}
                gateStatus={outputGateStatus}
                explorerPending={explorerPending}
                hasActiveSession={explorerGate?.hasActiveSession ?? false}
                activeSessionId={explorerGate?.activeSessionId ?? null}
                onStarted={() => {
                  setManualOrchestratePending(true)
                  void refreshPanelData({ silent: true })
                }}
              />
            ) : null}

            {hasAgentOutput(panelIdea) && progressionHistory.length > 1 && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  marginTop: 16,
                  marginBottom: 4,
                  flexWrap: 'wrap',
                }}
              >
                <span
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 10,
                    color: '#334155',
                    marginRight: 2,
                  }}
                >
                  History
                </span>
                {progressionHistory.map((entry) => {
                  const isActive =
                    entry.label ===
                    (selectedStepLabel ?? progressionHistory[progressionHistory.length - 1]?.label)
                  return (
                    <button
                      key={`${entry.label}-${entry.created_at}`}
                      type="button"
                      onClick={() => void handleProgressionStepClick(entry)}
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
                        transition: 'all 150ms',
                      }}
                      onMouseEnter={e => {
                        if (!isActive) {
                          e.currentTarget.style.background = 'rgba(139,92,246,0.08)'
                          e.currentTarget.style.color = '#8b5cf6'
                        }
                      }}
                      onMouseLeave={e => {
                        if (!isActive) {
                          e.currentTarget.style.background = 'rgba(255,255,255,0.04)'
                          e.currentTarget.style.color = '#475569'
                        }
                      }}
                    >
                      {entry.label}
                    </button>
                  )
                })}
              </div>
            )}

            {!versionsLoading && developmentVersions.length > 1 && (
              <VersionTimeline
                developments={developmentVersions}
                activeDevelopmentId={dev?.id ?? null}
                onSelectVersion={(developmentId) => {
                  const idx = developmentVersions.findIndex(d => d.id === developmentId)
                  if (idx !== -1) setVersionIdx(idx)
                }}
              />
            )}

            {/* Executor output — summary card with link to full artifact */}
            {activeAgentType === 'executor' && (
              outputLoading ? (
                <div style={{ marginTop: 28, color: '#64748b', fontSize: 13, fontFamily: 'Inter, sans-serif' }}>
                  Loading execution plan...
                </div>
              ) : displayExecutorOutput ? (
                <div style={{ marginTop: 28 }}>
                  <p className="idea-panel-section-label" style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    color: '#475569',
                    marginBottom: 12,
                  }}>
                    Execution artifact
                  </p>
                  <DomainStanceCue agentType="executor" meta={domainStanceByAgent.executor} />
                  <div style={{
                    padding: '16px 20px',
                    borderRadius: 12,
                    background: 'rgba(249, 115, 22, 0.06)',
                    border: '1px solid rgba(249, 115, 22, 0.2)',
                  }}>
                    <div style={{
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 11,
                      fontWeight: 600,
                      color: '#fb923c',
                      letterSpacing: '0.06em',
                      textTransform: 'uppercase',
                      marginBottom: 10,
                    }}>
                      {formatExecutorArtifactLabel(displayExecutorOutput.artifact_type)}
                    </div>
                    <p style={{
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 14,
                      color: '#e2e8f0',
                      lineHeight: 1.65,
                      margin: '0 0 16px',
                    }}>
                      {displayExecutorOutput.artifact &&
                      'first_action' in displayExecutorOutput.artifact
                        ? String(displayExecutorOutput.artifact.first_action ?? '')
                        : ''}
                    </p>
                    <button
                      type="button"
                      onClick={() => router.push(`/ideas/${panelIdea.id}/artifact`)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '8px 16px',
                        borderRadius: 8,
                        border: '1px solid rgba(249, 115, 22, 0.35)',
                        background: 'rgba(249, 115, 22, 0.12)',
                        color: '#fb923c',
                        fontSize: 13,
                        fontWeight: 500,
                        fontFamily: 'Inter, sans-serif',
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                      onMouseEnter={e => {
                        e.currentTarget.style.background = 'rgba(249, 115, 22, 0.2)'
                        e.currentTarget.style.borderColor = 'rgba(249, 115, 22, 0.5)'
                      }}
                      onMouseLeave={e => {
                        e.currentTarget.style.background = 'rgba(249, 115, 22, 0.12)'
                        e.currentTarget.style.borderColor = 'rgba(249, 115, 22, 0.35)'
                      }}
                    >
                      Open execution plan
                    </button>
                  </div>
                </div>
              ) : null
            )}

            {/* Explainer output — shown when latest agent was explainer */}
            {activeAgentType === 'explainer' && (
              outputLoading ? (
                <div style={{ marginTop: 28, color: '#64748b', fontSize: 13, fontFamily: 'Inter, sans-serif' }}>
                  Loading explanation...
                </div>
              ) : displayExplainerOutput ? (
                <ExplainerOutputSection
                  output={displayExplainerOutput}
                  domainMeta={domainStanceByAgent.explainer}
                />
              ) : null
            )}

            {/* Signal output — shown when latest agent was signal */}
            {activeAgentType === 'signal' && (
              outputLoading ? (
                <div style={{ marginTop: 28, color: '#64748b', fontSize: 13, fontFamily: 'Inter, sans-serif' }}>
                  Loading signal...
                </div>
              ) : displaySignalOutput ? (
                <SignalOutputSection
                  output={displaySignalOutput}
                  domainMeta={domainStanceByAgent.signal}
                />
              ) : null
            )}

            {/* Analyst output — shown when latest agent was analyst */}
            {activeAgentType === 'analyst' && (
              outputLoading ? (
                <div style={{ marginTop: 28, color: '#64748b', fontSize: 13, fontFamily: 'Inter, sans-serif' }}>
                  Loading analysis...
                </div>
              ) : displayAnalystOutput ? (
                <AnalystOutputSection
                  output={displayAnalystOutput}
                  domainMeta={domainStanceByAgent.analyst}
                />
              ) : null
            )}

            {/* Advisor output — shown when latest agent was advisor */}
            {activeAgentType === 'advisor' && (
              outputLoading ? (
                <div style={{ marginTop: 28, color: '#64748b', fontSize: 13, fontFamily: 'Inter, sans-serif' }}>
                  Loading recommendation...
                </div>
              ) : displayAdvisorOutput ? (
                <AdvisorOutputSection
                  output={displayAdvisorOutput}
                  domainMeta={domainStanceByAgent.advisor}
                />
              ) : null
            )}

            {/* Validator output — shown when latest agent was validator */}
            {activeAgentType === 'validator' && (
              outputLoading ? (
                <div style={{ marginTop: 28, color: '#64748b', fontSize: 13, fontFamily: 'Inter, sans-serif' }}>
                  Loading validation...
                </div>
              ) : displayValidatorOutput ? (
                <ValidatorOutputSection
                  output={displayValidatorOutput}
                  domainMeta={domainStanceByAgent.validator}
                />
              ) : null
            )}

            {hasAgentOutput(panelIdea) && activeAgentType && panelIdea && (
              <ProgressionSection
                ideaId={panelIdea.id}
                latestProgressionAgent={latestAgentType}
                output={progressionOutputForNext}
                onAgentStarted={handleProgressionAgentStarted}
                onRefresh={handlePanelRefresh}
              />
            )}

            {/* Developer output — shown when latest agent was developer */}
            {hasAgentOutput(panelIdea) && showDeveloperOutput && (
              <>
                {/* What the brain built */}
                <div style={{ marginTop: 28, borderTop: '1px solid rgba(139, 92, 246, 0.08)', paddingTop: 16 }}>
                  <p className="idea-panel-section-label" style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    color: '#475569',
                    marginBottom: 12,
                  }}>
                    What the brain built
                  </p>
                  {(() => {
                    const opening =
                      selectedAgentType === 'developer' && selectedOutput?.opening_paragraph
                        ? String(selectedOutput.opening_paragraph)
                        : dev.opening_paragraph
                    if (!opening) return null
                    return (
                    <div style={{
                      background: 'rgba(139, 92, 246, 0.05)',
                      borderLeft: '3px solid #8b5cf6',
                      padding: 16,
                      borderRadius: '0 8px 8px 0',
                    }}>
                      <p className="idea-panel-opening" style={{
                        fontFamily: 'Inter, sans-serif',
                        fontSize: 14,
                        color: '#e2e8f0',
                        lineHeight: 1.75,
                        margin: 0,
                      }}>
                        {opening}
                      </p>
                    </div>
                    )
                  })()}
                </div>

                {/* Development output — mode aware */}
                {angles.length > 0 || dev.development_mode === 'analytical' || dev.development_mode === 'conceptual' ? (
                  <div style={{ marginTop: 24 }}>

                    {/* Generative mode — angles */}
                    {(dev.development_mode === 'generative' || dev.development_mode == null) && angles.length > 0 && (
                      <>
                        <p className="idea-panel-section-label" style={{
                          fontFamily: 'Inter, sans-serif',
                          fontSize: 11,
                          fontWeight: 600,
                          letterSpacing: '0.08em',
                          textTransform: 'uppercase',
                          color: '#475569',
                          marginBottom: 12,
                        }}>
                          Angles to explore
                        </p>

                        {isRedeveloping && (
                          <div style={{
                            padding: '14px 16px',
                            borderRadius: 10,
                            background: 'rgba(139, 92, 246, 0.05)',
                            border: '1px solid rgba(139, 92, 246, 0.12)',
                            marginBottom: 16,
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                          }}>
                            <span style={{
                              width: 6,
                              height: 6,
                              borderRadius: '50%',
                              background: '#8b5cf6',
                              display: 'inline-block',
                            }} />
                            <p style={{
                              fontFamily: 'Inter, sans-serif',
                              fontSize: 13,
                              color: '#7c6faa',
                              margin: 0,
                            }}>
                              Aevron is reworking this idea...
                            </p>
                          </div>
                        )}

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                          {angles.map((angle, i) => {
                            if (dismissedAngles.has(i)) return null
                            const showInput = rejectionInputIdx === i
                            return (
                              <div key={i}>
                                <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                                  <span style={{
                                    fontFamily: 'JetBrains Mono, monospace',
                                    fontSize: 12,
                                    color: '#8b5cf6',
                                    flexShrink: 0,
                                    paddingTop: 1,
                                  }}>
                                    {String(i + 1).padStart(2, '0')}
                                  </span>
                                  <p className="idea-panel-angle-title" style={{
                                    fontFamily: 'Inter, sans-serif',
                                    fontSize: 14,
                                    fontWeight: 500,
                                    color: '#f1f5f9',
                                    margin: 0,
                                    lineHeight: 1.5,
                                    flex: 1,
                                  }}>
                                    {angle}
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => setRejectionInputIdx(i)}
                                    aria-label="Dismiss angle"
                                    style={{
                                      background: 'none',
                                      border: 'none',
                                      cursor: 'pointer',
                                      color: '#334155',
                                      padding: 4,
                                      flexShrink: 0,
                                      display: 'flex',
                                      alignItems: 'center',
                                      transition: 'color 0.15s',
                                    }}
                                    onMouseEnter={e => (e.currentTarget.style.color = '#ef4444')}
                                    onMouseLeave={e => (e.currentTarget.style.color = '#334155')}
                                  >
                                    <XIcon size={14} color="currentColor" />
                                  </button>
                                </div>

                                {showInput && (
                                  <div style={{ marginTop: 10, marginLeft: 22, display: 'flex', flexDirection: 'column', gap: 8 }}>
                                    <input
                                      autoFocus
                                      type="text"
                                      placeholder="What didn't work? (optional)"
                                      value={rejectionReasons[i] ?? ''}
                                      onChange={e => setRejectionReasons(prev => ({ ...prev, [i]: e.target.value }))}
                                      onKeyDown={e => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault()
                                          handleRejectAngle(i, angle, rejectionReasons[i] ?? '')
                                        }
                                      }}
                                      style={{
                                        background: 'rgba(255,255,255,0.04)',
                                        border: '1px solid rgba(255,255,255,0.08)',
                                        borderRadius: 8,
                                        padding: '8px 12px',
                                        fontFamily: 'Inter, sans-serif',
                                        fontSize: 13,
                                        color: '#e2e8f0',
                                        outline: 'none',
                                        width: '100%',
                                      }}
                                    />
                                    <div style={{ display: 'flex', gap: 8 }}>
                                      <button
                                        type="button"
                                        onClick={() => handleRejectAngle(i, angle, rejectionReasons[i] ?? '')}
                                        style={{
                                          padding: '6px 14px',
                                          borderRadius: 8,
                                          border: '1px solid rgba(139,92,246,0.3)',
                                          background: 'rgba(139,92,246,0.08)',
                                          color: '#a78bfa',
                                          fontSize: 12,
                                          fontFamily: 'Inter, sans-serif',
                                          cursor: 'pointer',
                                        }}
                                      >
                                        Submit
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleRejectAngle(i, angle, '')}
                                        style={{
                                          padding: '6px 14px',
                                          borderRadius: 8,
                                          border: '1px solid rgba(255,255,255,0.06)',
                                          background: 'none',
                                          color: '#475569',
                                          fontSize: 12,
                                          fontFamily: 'Inter, sans-serif',
                                          cursor: 'pointer',
                                        }}
                                      >
                                        Skip
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setRejectionInputIdx(null)}
                                        style={{
                                          padding: '6px 14px',
                                          borderRadius: 8,
                                          border: 'none',
                                          background: 'none',
                                          color: '#334155',
                                          fontSize: 12,
                                          fontFamily: 'Inter, sans-serif',
                                          cursor: 'pointer',
                                        }}
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                )}

                                {!showInput && (
                                  <button
                                    type="button"
                                    className="btn-press"
                                    onClick={() => handleStartSession(angle, 'angle')}
                                    disabled={explorationLoading === angle}
                                    style={{
                                      ...exploreButtonStyle,
                                      cursor: explorationLoading === angle ? 'default' : 'pointer',
                                      opacity: explorationLoading === angle ? 0.6 : 1,
                                    }}
                                    onMouseEnter={e => {
                                      if (explorationLoading !== angle) {
                                        e.currentTarget.style.background = 'rgba(139, 92, 246, 0.18)'
                                        e.currentTarget.style.borderColor = 'rgba(139, 92, 246, 0.6)'
                                        e.currentTarget.style.boxShadow = '0 0 12px rgba(139, 92, 246, 0.2)'
                                      }
                                    }}
                                    onMouseLeave={e => {
                                      if (explorationLoading !== angle) {
                                        e.currentTarget.style.background = 'rgba(139, 92, 246, 0.08)'
                                        e.currentTarget.style.borderColor = 'rgba(139, 92, 246, 0.3)'
                                        e.currentTarget.style.boxShadow = 'none'
                                      }
                                    }}
                                  >
                                    {explorationLoading === angle ? '· · ·' : 'Explore with Aevron'}
                                  </button>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      </>
                    )}

                    {/* Analytical mode */}
                    {dev.development_mode === 'analytical' && dev.mode_output && (
                      <>
                        <p className="idea-panel-section-label" style={{
                          fontFamily: 'Inter, sans-serif',
                          fontSize: 11,
                          fontWeight: 600,
                          letterSpacing: '0.08em',
                          textTransform: 'uppercase',
                          color: '#475569',
                          marginBottom: 16,
                        }}>
                          What this opens
                        </p>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                          {[
                            { label: 'Unexplored implication', key: 'unexplored_implication' },
                            { label: 'Methodological gap', key: 'methodological_gap' },
                            { label: 'Structural analogy', key: 'structural_analogy' },
                          ].map(({ label, key }) => (
                            dev.mode_output![key] ? (
                              <div key={key} style={{
                                padding: '14px 16px',
                                borderRadius: 10,
                                background: 'rgba(255,255,255,0.02)',
                                border: '1px solid rgba(255,255,255,0.06)',
                              }}>
                                <p style={{
                                  fontFamily: 'Inter, sans-serif',
                                  fontSize: 10,
                                  fontWeight: 700,
                                  letterSpacing: '0.1em',
                                  textTransform: 'uppercase',
                                  color: '#475569',
                                  margin: '0 0 8px',
                                }}>
                                  {label}
                                </p>
                                <p style={{
                                  fontFamily: 'Inter, sans-serif',
                                  fontSize: 14,
                                  color: '#e2e8f0',
                                  lineHeight: 1.65,
                                  margin: 0,
                                }}>
                                  {dev.mode_output![key]}
                                </p>
                              </div>
                            ) : null
                          ))}
                          {dev.mode_output.pressure_question && (
                            <div style={{
                              padding: '14px 16px',
                              borderRadius: 10,
                              background: 'rgba(139, 92, 246, 0.05)',
                              border: '1px solid rgba(139, 92, 246, 0.12)',
                            }}>
                              <p style={{
                                fontFamily: 'Inter, sans-serif',
                                fontSize: 10,
                                fontWeight: 700,
                                letterSpacing: '0.1em',
                                textTransform: 'uppercase',
                                color: '#7c6faa',
                                margin: '0 0 8px',
                              }}>
                                Pressure question
                              </p>
                              <p style={{
                                fontFamily: 'Inter, sans-serif',
                                fontSize: 14,
                                color: '#e2e8f0',
                                lineHeight: 1.65,
                                margin: 0,
                              }}>
                                {dev.mode_output.pressure_question}
                              </p>
                              <button
                                type="button"
                                className="btn-press"
                                onClick={() => handleStartSession(dev.mode_output!.pressure_question, 'question')}
                                disabled={explorationLoading === dev.mode_output.pressure_question}
                                style={{
                                  ...exploreButtonStyle,
                                  marginLeft: 0,
                                  marginTop: 12,
                                  cursor: explorationLoading === dev.mode_output.pressure_question ? 'default' : 'pointer',
                                  opacity: explorationLoading === dev.mode_output.pressure_question ? 0.6 : 1,
                                }}
                              >
                                {explorationLoading === dev.mode_output.pressure_question ? '· · ·' : 'Explore with Aevron'}
                              </button>
                            </div>
                          )}
                        </div>
                      </>
                    )}

                    {/* Conceptual mode */}
                    {dev.development_mode === 'conceptual' && dev.mode_output && (
                      <>
                        <p className="idea-panel-section-label" style={{
                          fontFamily: 'Inter, sans-serif',
                          fontSize: 11,
                          fontWeight: 600,
                          letterSpacing: '0.08em',
                          textTransform: 'uppercase',
                          color: '#475569',
                          marginBottom: 16,
                        }}>
                          What this opens
                        </p>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                          {[
                            { label: 'Counterposition', key: 'counterposition' },
                            { label: 'Stress test', key: 'stress_test' },
                            { label: 'Hidden assumption', key: 'hidden_assumption' },
                          ].map(({ label, key }) => (
                            dev.mode_output![key] ? (
                              <div key={key} style={{
                                padding: '14px 16px',
                                borderRadius: 10,
                                background: 'rgba(255,255,255,0.02)',
                                border: '1px solid rgba(255,255,255,0.06)',
                              }}>
                                <p style={{
                                  fontFamily: 'Inter, sans-serif',
                                  fontSize: 10,
                                  fontWeight: 700,
                                  letterSpacing: '0.1em',
                                  textTransform: 'uppercase',
                                  color: '#475569',
                                  margin: '0 0 8px',
                                }}>
                                  {label}
                                </p>
                                <p style={{
                                  fontFamily: 'Inter, sans-serif',
                                  fontSize: 14,
                                  color: '#e2e8f0',
                                  lineHeight: 1.65,
                                  margin: 0,
                                }}>
                                  {dev.mode_output![key]}
                                </p>
                              </div>
                            ) : null
                          ))}
                          {dev.mode_output.pressure_question && (
                            <div style={{
                              padding: '14px 16px',
                              borderRadius: 10,
                              background: 'rgba(139, 92, 246, 0.05)',
                              border: '1px solid rgba(139, 92, 246, 0.12)',
                            }}>
                              <p style={{
                                fontFamily: 'Inter, sans-serif',
                                fontSize: 10,
                                fontWeight: 700,
                                letterSpacing: '0.1em',
                                textTransform: 'uppercase',
                                color: '#7c6faa',
                                margin: '0 0 8px',
                              }}>
                                Pressure question
                              </p>
                              <p style={{
                                fontFamily: 'Inter, sans-serif',
                                fontSize: 14,
                                color: '#e2e8f0',
                                lineHeight: 1.65,
                                margin: 0,
                              }}>
                                {dev.mode_output.pressure_question}
                              </p>
                              <button
                                type="button"
                                className="btn-press"
                                onClick={() => handleStartSession(dev.mode_output!.pressure_question, 'question')}
                                disabled={explorationLoading === dev.mode_output.pressure_question}
                                style={{
                                  ...exploreButtonStyle,
                                  marginLeft: 0,
                                  marginTop: 12,
                                  cursor: explorationLoading === dev.mode_output.pressure_question ? 'default' : 'pointer',
                                  opacity: explorationLoading === dev.mode_output.pressure_question ? 0.6 : 1,
                                }}
                              >
                                {explorationLoading === dev.mode_output.pressure_question ? '· · ·' : 'Explore with Aevron'}
                              </button>
                            </div>
                          )}
                        </div>
                      </>
                    )}

                  </div>
                ) : null}

                {/* Research questions */}
                {dev.questions_to_explore?.length > 0 && (
                  <div style={{ marginTop: 24 }}>
                    <p className="idea-panel-section-label" style={{
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 11,
                      fontWeight: 600,
                      letterSpacing: '0.08em',
                      textTransform: 'uppercase',
                      color: '#475569',
                      marginBottom: 10,
                    }}>
                      Questions to explore
                    </p>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      {dev.questions_to_explore.map((q, i) => (
                        <div key={i}>
                          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                            <span style={{
                              fontFamily: 'JetBrains Mono, monospace',
                              fontSize: 12,
                              color: '#8b5cf6',
                              flexShrink: 0,
                              paddingTop: 2,
                            }}>
                              {String(i + 1).padStart(2, '0')}
                            </span>
                            <p className="idea-panel-question" style={{
                              fontFamily: 'Inter, sans-serif',
                              fontSize: 13,
                              color: '#94a3b8',
                              lineHeight: 1.75,
                              margin: 0,
                            }}>
                              {q}
                            </p>
                          </div>
                          <button
                            type="button"
                            className="btn-press"
                            onClick={() => handleStartSession(q, 'question')}
                            disabled={explorationLoading === q}
                            style={{
                              ...exploreButtonStyle,
                              cursor: explorationLoading === q ? 'default' : 'pointer',
                              opacity: explorationLoading === q ? 0.6 : 1,
                            }}
                            onMouseEnter={e => {
                              if (explorationLoading !== q) {
                                e.currentTarget.style.background = 'rgba(139, 92, 246, 0.18)'
                                e.currentTarget.style.borderColor = 'rgba(139, 92, 246, 0.6)'
                                e.currentTarget.style.boxShadow = '0 0 12px rgba(139, 92, 246, 0.2)'
                              }
                            }}
                            onMouseLeave={e => {
                              if (explorationLoading !== q) {
                                e.currentTarget.style.background = 'rgba(139, 92, 246, 0.08)'
                                e.currentTarget.style.borderColor = 'rgba(139, 92, 246, 0.3)'
                                e.currentTarget.style.boxShadow = 'none'
                              }
                            }}
                          >
                            {explorationLoading === q ? '· · ·' : 'Explore'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {!dev && panelIdea.bridge_development && (
              <div style={{ marginTop: 16 }}>
                <p
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    color: '#475569',
                    margin: '0 0 12px',
                  }}
                >
                  What this opens
                </p>
                {panelIdea.bridge_development.generic_development && (
                  <div
                    style={{
                      background: 'rgba(139,92,246,0.05)',
                      borderLeft: '3px solid #8b5cf6',
                      padding: 16,
                      borderRadius: '0 8px 8px 0',
                    }}
                  >
                    <p
                      style={{
                        fontSize: 13,
                        color: '#e2e8f0',
                        lineHeight: 1.75,
                        margin: 0,
                        whiteSpace: 'pre-wrap',
                      }}
                    >
                      {panelIdea.bridge_development.generic_development}
                    </p>
                  </div>
                )}
                {panelIdea.bridge_development.rational_thread && (
                  <div style={{ marginTop: 16 }}>
                    <p
                      style={{
                        fontSize: 11,
                        color: '#475569',
                        textTransform: 'uppercase',
                        letterSpacing: '0.08em',
                        marginBottom: 8,
                      }}
                    >
                      Rational thread
                    </p>
                    <p
                      style={{
                        fontSize: 13,
                        color: '#94a3b8',
                        lineHeight: 1.75,
                        margin: 0,
                      }}
                    >
                      {panelIdea.bridge_development.rational_thread}
                    </p>
                  </div>
                )}
                {panelIdea.bridge_development.whats_underneath && (
                  <div style={{ marginTop: 16 }}>
                    <p
                      style={{
                        fontSize: 11,
                        color: '#475569',
                        textTransform: 'uppercase',
                        letterSpacing: '0.08em',
                        marginBottom: 8,
                      }}
                    >
                      What is underneath
                    </p>
                    <p
                      style={{
                        fontSize: 13,
                        color: '#94a3b8',
                        lineHeight: 1.75,
                        margin: 0,
                      }}
                    >
                      {panelIdea.bridge_development.whats_underneath}
                    </p>
                  </div>
                )}
              </div>
            )}

            {hasAgentOutput(panelIdea) && showDeveloperOutput && dev?.id && (
              <DevelopmentFeedbackSection
                developmentId={dev.id}
                feedback={dev.feedback ?? null}
                feedbackActive={feedbackActive}
              />
            )}

            {/* Connected ideas */}
            {liveConnections.length > 0 && (
              <div style={{ marginTop: 24, borderTop: '1px solid rgba(139, 92, 246, 0.08)', paddingTop: 16 }}>
                <p style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  fontWeight: 600,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: '#475569',
                  marginBottom: 12,
                }}>
                  Connected thoughts
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {liveConnections.slice(0, 10).map((conn, i) => (
                    <div key={conn.ideaId}>
                      {i > 0 && (
                        <div style={{
                          height: 1,
                          background: 'rgba(255,255,255,0.04)',
                          marginBottom: 12,
                        }} />
                      )}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {/* Title row */}
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          <p style={{
                            fontFamily: 'Inter, sans-serif',
                            fontSize: 13,
                            color: '#94a3b8',
                            flex: 1,
                            margin: 0,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}>
                            {conn.title}
                          </p>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 3, flexShrink: 0 }}>
                            <div style={{ width: 48, height: 3, background: 'rgba(255,255,255,0.06)', borderRadius: 2, overflow: 'hidden' }}>
                              <div style={{
                                width: `${Math.round(conn.strength_score * 100)}%`,
                                height: '100%',
                                background: '#8b5cf6',
                                borderRadius: 2,
                              }} />
                            </div>
                            <span style={{
                              fontFamily: 'JetBrains Mono, monospace',
                              fontSize: 10,
                              color: '#475569',
                            }}>
                              {conn.strength_score.toFixed(2)} · {connectionCaption(conn)}
                            </span>
                          </div>
                        </div>
                        {!claimInsightForAgents(conn) && (
                          <p
                            style={{
                              fontFamily: 'Inter, sans-serif',
                              fontSize: 11,
                              color: '#475569',
                              lineHeight: 1.5,
                              margin: 0,
                            }}
                          >
                            {relationshipGloss(conn.relationship_type, conn.contradiction)}
                          </p>
                        )}
                        {claimInsightForAgents(conn) && (
                          <div style={{
                            marginTop: 4,
                            borderLeft: '2px solid rgba(139,92,246,0.2)',
                            paddingLeft: 8,
                          }}>
                            <ConnectionInsightEditor
                              edgeId={conn.edgeId}
                              insight={claimInsightForAgents(conn)!}
                              compact
                            />
                          </div>
                        )}
                        {conn.contradiction && conn.contradiction_reason?.trim() ? (
                          <div style={{
                            marginTop: 6,
                            borderLeft: '2px solid rgba(239,68,68,0.35)',
                            paddingLeft: 8,
                          }}>
                            <div style={{
                              fontSize: 10,
                              color: '#ef4444',
                              letterSpacing: '0.06em',
                              textTransform: 'uppercase',
                              marginBottom: 4,
                            }}>
                              Contradiction
                            </div>
                            <div style={{
                              fontSize: 12,
                              color: 'rgba(255,255,255,0.72)',
                              lineHeight: 1.6,
                            }}>
                              {conn.contradiction_reason.trim()}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Session History */}
            {(sessionsLoading || sessions.length > 0) && (
              <div className="mt-8 border-t border-white/10 pt-6">
                <h4 className="mb-4 text-xs font-medium uppercase tracking-wider text-white/40">
                  Exploration History
                </h4>
                {sessionsLoading ? (
                  <p className="text-xs text-white/20">Loading sessions...</p>
                ) : (
                  <div className="space-y-3">
                    {sessions.map((session) => (
                      <div
                        key={session.id}
                        className="rounded-lg border border-white/10 bg-white/5 p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="mb-1 text-xs uppercase tracking-wider text-white/30">
                              {session.entry_type === 'angle' ? 'Angle' : 'Question'}
                            </p>
                            <p className="truncate text-sm leading-relaxed text-white/70">
                              {session.entry_angle}
                            </p>
                            {session.session_thesis && (
                              <p className="mt-2 text-xs leading-relaxed text-violet-400/70">
                                {session.session_thesis}
                              </p>
                            )}
                            <p className="mt-2 text-xs text-white/20">
                              {session.turn_count} turns ·{' '}
                              <FormattedDate date={session.started_at} preset="session" />
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              router.push(`/exploration/${session.id}/transcript`)
                            }
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '4px 10px',
                              borderRadius: 12,
                              border: '1px solid rgba(255,255,255,0.1)',
                              background: 'rgba(255,255,255,0.04)',
                              color: 'rgba(255,255,255,0.4)',
                              fontSize: 11,
                              fontFamily: 'Inter, sans-serif',
                              cursor: 'pointer',
                              transition: 'all 0.2s ease',
                              flexShrink: 0,
                              marginTop: 4,
                            }}
                            onMouseEnter={e => {
                              e.currentTarget.style.background = 'rgba(255,255,255,0.08)'
                              e.currentTarget.style.color = 'rgba(255,255,255,0.7)'
                              e.currentTarget.style.borderColor = 'rgba(255,255,255,0.2)'
                            }}
                            onMouseLeave={e => {
                              e.currentTarget.style.background = 'rgba(255,255,255,0.04)'
                              e.currentTarget.style.color = 'rgba(255,255,255,0.4)'
                              e.currentTarget.style.borderColor = 'rgba(255,255,255,0.1)'
                            }}
                          >
                            Read transcript
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Timestamp footer */}
            <div style={{ marginTop: 32, paddingTop: 16, borderTop: '1px solid rgba(139, 92, 246, 0.06)' }}>
              <RelativeTime
                date={panelIdea.created_at}
                style={{
                  fontFamily: 'JetBrains Mono, monospace',
                  fontSize: 11,
                  color: '#334155',
                }}
              />
            </div>
          </div>
      )}
    </DevelopmentModal>
  )
}
