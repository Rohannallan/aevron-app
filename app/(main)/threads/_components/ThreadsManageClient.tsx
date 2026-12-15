'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import NeuralBackground from '@/components/NeuralBackground'
import {
  accentAlpha,
  colors,
  glass,
  pageGradients,
  radii,
} from '@/lib/design-tokens'
import { stripAtMarkersFromContent } from '@/lib/entities/mention-text'
import type { ThreadListItem } from '@/lib/threads/types'
import {
  type AvailableIdea,
  labelStyle,
  relativeTime,
  RiskBadge,
  StatusChip,
  truncate,
} from './thread-home-shared'
import { CreateThreadModal, MergeThreadModal } from './thread-modals'

type SortKey =
  | 'title'
  | 'priority'
  | 'target_date'
  | 'at_risk'
  | 'status'
  | 'capture_count'
  | 'last_activity_at'

type StatusFilter = 'all' | 'active' | 'quiet' | 'delivered' | 'archived'
type PriorityFilter = 'all' | 'high' | 'normal' | 'low'
type RiskFilter = 'all' | 'at_risk' | 'clear'

type TimelineCapture = {
  idea_id: string
  position: number
  confirmed_at: string
  content: string
}

type SuggestionRow = {
  ideaId: string
  state: string
  proposedThreadId: string | null
  proposedTitle: string | null
  hasEmbedding: boolean
  candidates: Array<{ thread_id: string; title: string }>
}

const PRIORITY_RANK: Record<string, number> = { high: 0, normal: 1, low: 2 }

const selectStyle: React.CSSProperties = {
  height: 32,
  padding: '0 8px',
  borderRadius: 6,
  border: `1px solid ${colors.borderStrong}`,
  background: 'rgba(255,255,255,0.03)',
  color: colors.foreground,
  fontFamily: 'Inter, sans-serif',
  fontSize: 12,
}

export default function ThreadsManageClient({
  threads: initialThreads,
  availableIdeas: initialAvailable,
  researchModelEnabled = false,
  loadError,
}: {
  threads: ThreadListItem[]
  availableIdeas: AvailableIdea[]
  researchModelEnabled?: boolean
  loadError: string | null
}) {
  const [threads, setThreads] = useState(initialThreads)
  const [availableIdeas, setAvailableIdeas] = useState(initialAvailable)
  const [focusId, setFocusId] = useState(initialThreads[0]?.id ?? '')
  const [createOpen, setCreateOpen] = useState(false)
  const [mergeOpen, setMergeOpen] = useState(false)
  const [splitThread, setSplitThread] = useState<ThreadListItem | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sortKey, setSortKey] = useState<SortKey>('last_activity_at')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all')
  const [riskFilter, setRiskFilter] = useState<RiskFilter>('all')
  const [selectedIdeaIds, setSelectedIdeaIds] = useState<string[]>([])
  const [assignOpen, setAssignOpen] = useState(false)
  const [completion, setCompletion] = useState<{
    threadId: string
    action: 'mark_delivered' | 'mark_archived'
  } | null>(null)

  const mergeCurrent =
    threads.find((t) => t.id === focusId) ?? threads[0] ?? null
  const mergeOthers = threads.filter((t) => t.id !== mergeCurrent?.id)

  const filtered = useMemo(() => {
    return threads.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false
      if (priorityFilter !== 'all' && t.priority !== priorityFilter) return false
      if (riskFilter === 'at_risk' && !t.at_risk) return false
      if (riskFilter === 'clear' && t.at_risk) return false
      return true
    })
  }, [threads, statusFilter, priorityFilter, riskFilter])

  const sorted = useMemo(() => {
    const rows = [...filtered]
    rows.sort((a, b) => {
      const dir = sortDir === 'asc' ? 1 : -1
      switch (sortKey) {
        case 'title':
          return a.title.localeCompare(b.title) * dir
        case 'priority':
          return (
            ((PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1)) *
            dir
          )
        case 'target_date': {
          const av = a.target_date ?? ''
          const bv = b.target_date ?? ''
          if (!av && !bv) return 0
          if (!av) return 1
          if (!bv) return -1
          return av.localeCompare(bv) * dir
        }
        case 'at_risk':
          return (Number(a.at_risk) - Number(b.at_risk)) * dir
        case 'status':
          return a.status.localeCompare(b.status) * dir
        case 'capture_count':
          return (a.capture_count - b.capture_count) * dir
        default:
          return a.last_activity_at.localeCompare(b.last_activity_at) * dir
      }
    })
    return rows
  }, [filtered, sortKey, sortDir])

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
      return
    }
    setSortKey(key)
    setSortDir(key === 'title' || key === 'priority' ? 'asc' : 'desc')
  }

  function patchLocal(id: string, patch: Partial<ThreadListItem>) {
    setThreads((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)))
  }

  async function patchThread(id: string, body: Record<string, unknown>) {
    const res = await fetch(`/api/threads/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = (await res.json()) as { error?: string }
    if (!res.ok) throw new Error(data.error ?? 'Request failed')
    return data
  }

  async function handlePriority(id: string, priority: string) {
    setBusy(true)
    setError(null)
    try {
      await patchThread(id, { action: 'set_priority', priority })
      patchLocal(id, { priority })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not set priority')
    } finally {
      setBusy(false)
    }
  }

  async function handleTargetDate(thread: ThreadListItem, value: string) {
    setBusy(true)
    setError(null)
    try {
      const targetDate = value.trim() === '' ? null : value
      if (!thread.declared) {
        if (!targetDate) return
        await patchThread(thread.id, { action: 'declare', targetDate })
        patchLocal(thread.id, {
          declared: true,
          declared_at: new Date().toISOString(),
          target_date: targetDate,
        })
        return
      }
      await patchThread(thread.id, { action: 'set_target_date', targetDate })
      patchLocal(thread.id, { target_date: targetDate })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not set target date')
    } finally {
      setBusy(false)
    }
  }

  async function handleStatusChoice(thread: ThreadListItem, next: string) {
    if (next === thread.status) return
    if (next === 'delivered') {
      setCompletion({ threadId: thread.id, action: 'mark_delivered' })
      return
    }
    if (next === 'archived') {
      setCompletion({ threadId: thread.id, action: 'mark_archived' })
    }
  }

  async function submitCompletion(note: string) {
    if (!completion) return
    setBusy(true)
    setError(null)
    try {
      await patchThread(completion.threadId, {
        action: completion.action,
        completionNote: note,
      })
      patchLocal(completion.threadId, {
        status: completion.action === 'mark_delivered' ? 'delivered' : 'archived',
      })
      setCompletion(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update status')
    } finally {
      setBusy(false)
    }
  }

  function handleCreated(thread: ThreadListItem, usedIdeaIds: string[]) {
    const used = new Set(usedIdeaIds)
    for (const idea of availableIdeas) {
      if (idea.parent_idea_id && used.has(idea.parent_idea_id)) used.add(idea.id)
    }
    setThreads((prev) => [
      {
        ...thread,
        days_until_target: thread.days_until_target ?? null,
      },
      ...prev.filter((t) => t.id !== thread.id),
    ])
    setAvailableIdeas((prev) => prev.filter((idea) => !used.has(idea.id)))
    setSelectedIdeaIds((prev) => prev.filter((id) => !used.has(id)))
    setCreateOpen(false)
    setFocusId(thread.id)
  }

  async function handleMerge(sourceId: string, targetId: string) {
    setBusy(true)
    setError(null)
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
        setError(data.error ?? 'Could not merge threads')
        return
      }
      const source = threads.find((t) => t.id === sourceId)
      setThreads((prev) =>
        prev
          .filter((t) => t.id !== sourceId)
          .map((t) =>
            t.id === targetId
              ? {
                  ...t,
                  capture_count: t.capture_count + (source?.capture_count ?? 0),
                  last_activity_at: new Date().toISOString(),
                }
              : t
          )
      )
      setMergeOpen(false)
      setFocusId(targetId)
    } catch {
      setError('Could not merge threads')
    } finally {
      setBusy(false)
    }
  }

  function toggleIdea(id: string) {
    setSelectedIdeaIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    )
  }

  return (
    <div
      data-threads-manage
      style={{
        width: '100%',
        minHeight: '100vh',
        background: pageGradients.synthesis,
      }}
    >
      <div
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
        className="purple-scroll"
        style={{
          position: 'relative',
          zIndex: 1,
          minHeight: '100vh',
          padding: '36px 40px 80px',
          maxWidth: 1180,
        }}
      >
        <header
          style={{
            marginBottom: 28,
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            gap: 20,
          }}
        >
          <div>
            <Link
              href="/threads"
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
                color: colors.slate,
                textDecoration: 'none',
              }}
            >
              All threads
            </Link>
            <h1
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 34,
                fontWeight: 600,
                margin: '10px 0 0',
                letterSpacing: '-0.03em',
                color: colors.hero,
              }}
            >
              Manage threads
            </h1>
            <p
              style={{
                margin: '10px 0 0',
                fontFamily: 'Inter, sans-serif',
                fontSize: 15,
                color: colors.foregroundSubtle,
                lineHeight: 1.55,
                maxWidth: 520,
              }}
            >
              Structural view across every arc — sort, filter, split, and edit
              PM state without opening each thread.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
            {threads.length >= 2 && (
              <GhostButton
                data-manage-merge
                onClick={() => setMergeOpen(true)}
              >
                Merge
              </GhostButton>
            )}
            <AccentButton
              data-manage-new-thread
              onClick={() => setCreateOpen(true)}
            >
              New thread
            </AccentButton>
          </div>
        </header>

        {(loadError || error) && (
          <p
            style={{
              margin: '0 0 16px',
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              color: '#fecaca',
            }}
          >
            {error ?? loadError}
          </p>
        )}

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 16,
            alignItems: 'center',
          }}
        >
          <span style={labelStyle}>Filter</span>
          {(
            [
              ['all', 'All statuses'],
              ['active', 'Active'],
              ['quiet', 'Quiet'],
              ['delivered', 'Delivered'],
              ['archived', 'Archived'],
            ] as const
          ).map(([value, label]) => (
            <FilterChip
              key={value}
              label={label}
              active={statusFilter === value}
              onClick={() => setStatusFilter(value)}
            />
          ))}
          <span style={{ ...labelStyle, marginLeft: 8 }}>Priority</span>
          {(['all', 'high', 'normal', 'low'] as const).map((value) => (
            <FilterChip
              key={value}
              label={value === 'all' ? 'Any' : value}
              active={priorityFilter === value}
              onClick={() => setPriorityFilter(value)}
            />
          ))}
          <span style={{ ...labelStyle, marginLeft: 8 }}>Risk</span>
          <FilterChip
            label="Any"
            active={riskFilter === 'all'}
            onClick={() => setRiskFilter('all')}
          />
          <FilterChip
            label="At risk"
            active={riskFilter === 'at_risk'}
            onClick={() => setRiskFilter('at_risk')}
          />
          <FilterChip
            label="Clear"
            active={riskFilter === 'clear'}
            onClick={() => setRiskFilter('clear')}
          />
        </div>

        <div
          data-manage-table
          style={{
            overflowX: 'auto',
            borderRadius: radii.sheet,
            border: '1px solid rgba(255,255,255,0.08)',
            background: 'rgba(16, 14, 28, 0.55)',
            backdropFilter: 'blur(20px)',
          }}
        >
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              color: colors.foreground,
            }}
          >
            <thead>
              <tr style={{ borderBottom: `1px solid ${colors.border}` }}>
                {(
                  [
                    ['title', 'Thread'],
                    ['priority', 'Priority'],
                    ['target_date', 'Target date'],
                    ['status', 'Delivery'],
                    ['at_risk', 'Risk'],
                    ['capture_count', 'Captures'],
                    ['last_activity_at', 'Activity'],
                  ] as const
                ).map(([key, label]) => (
                  <th
                    key={key}
                    style={{
                      textAlign: 'left',
                      padding: '12px 14px',
                      fontWeight: 600,
                      color: colors.slate,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort(key)}
                      style={{
                        background: 'none',
                        border: 0,
                        padding: 0,
                        color: 'inherit',
                        font: 'inherit',
                        cursor: 'pointer',
                      }}
                    >
                      {label}
                      {sortKey === key ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
                    </button>
                  </th>
                ))}
                <th style={{ padding: '12px 14px', color: colors.slate }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {sorted.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    style={{ padding: 24, color: colors.slateMuted }}
                  >
                    No threads match these filters.
                  </td>
                </tr>
              ) : (
                sorted.map((thread) => (
                  <tr
                    key={thread.id}
                    data-thread-row={thread.id}
                    data-focused={focusId === thread.id ? 'true' : undefined}
                    onClick={() => setFocusId(thread.id)}
                    style={{
                      borderBottom: `1px solid ${colors.borderFaint}`,
                      background:
                        focusId === thread.id ? accentAlpha(0.08) : 'transparent',
                    }}
                  >
                    <td style={{ padding: '12px 14px', maxWidth: 280 }}>
                      <div data-thread-title style={{ fontWeight: 600 }}>{thread.title}</div>
                      {researchModelEnabled && thread.working_question ? (
                        <div
                          style={{
                            marginTop: 4,
                            fontSize: 11,
                            color: colors.slateMuted,
                            lineHeight: 1.4,
                          }}
                        >
                          {truncate(thread.working_question, 120)}
                        </div>
                      ) : null}
                      {thread.declared && (
                        <div
                          style={{
                            marginTop: 4,
                            fontSize: 11,
                            color: colors.slateMuted,
                          }}
                        >
                          Declared
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '12px 14px' }}>
                      <select
                        aria-label={`Priority for ${thread.title}`}
                        value={thread.priority}
                        disabled={busy}
                        onChange={(e) =>
                          void handlePriority(thread.id, e.target.value)
                        }
                        onClick={(e) => e.stopPropagation()}
                        style={selectStyle}
                      >
                        <option value="high">High</option>
                        <option value="normal">Normal</option>
                        <option value="low">Low</option>
                      </select>
                    </td>
                    <td style={{ padding: '12px 14px' }}>
                      <input
                        type="date"
                        aria-label={`Target date for ${thread.title}`}
                        value={thread.target_date ?? ''}
                        disabled={busy}
                        onChange={(e) =>
                          void handleTargetDate(thread, e.target.value)
                        }
                        onClick={(e) => e.stopPropagation()}
                        style={{ ...selectStyle, height: 32 }}
                      />
                    </td>
                    <td style={{ padding: '12px 14px' }}>
                      {thread.status === 'delivered' ||
                      thread.status === 'archived' ? (
                        <StatusChip
                          label={thread.status}
                          tone={thread.status === 'delivered' ? 'accent' : 'muted'}
                        />
                      ) : (
                        <select
                          aria-label={`Delivery status for ${thread.title}`}
                          value={thread.status === 'quiet' ? 'quiet' : 'active'}
                          disabled={busy}
                          onChange={(e) =>
                            void handleStatusChoice(thread, e.target.value)
                          }
                          onClick={(e) => e.stopPropagation()}
                          style={selectStyle}
                        >
                          <option value="active">Active</option>
                          {thread.status === 'quiet' && (
                            <option value="quiet">Quiet</option>
                          )}
                          <option value="delivered">Delivered…</option>
                          <option value="archived">Archived…</option>
                        </select>
                      )}
                    </td>
                    <td style={{ padding: '12px 14px' }}>
                      {thread.at_risk ? <RiskBadge /> : '—'}
                    </td>
                    <td style={{ padding: '12px 14px' }}>{thread.capture_count}</td>
                    <td style={{ padding: '12px 14px', color: colors.slate }}>
                      {relativeTime(thread.last_activity_at)}
                    </td>
                    <td style={{ padding: '12px 14px' }}>
                      <button
                        type="button"
                        data-manage-split
                        disabled={busy || thread.capture_count < 2}
                        onClick={(e) => {
                          e.stopPropagation()
                          setSplitThread(thread)
                        }}
                        style={{
                          padding: '6px 10px',
                          borderRadius: 6,
                          border: `1px solid ${colors.borderStrong}`,
                          background: 'transparent',
                          color: colors.slate,
                          fontFamily: 'Inter, sans-serif',
                          fontSize: 12,
                          cursor:
                            busy || thread.capture_count < 2
                              ? 'not-allowed'
                              : 'pointer',
                          opacity: thread.capture_count < 2 ? 0.45 : 1,
                        }}
                      >
                        Split
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <section style={{ marginTop: 40 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-end',
              gap: 16,
              marginBottom: 14,
            }}
          >
            <div>
              <div style={labelStyle}>Unthreaded backlog</div>
              <p
                style={{
                  margin: '8px 0 0',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 14,
                  color: colors.foregroundSubtle,
                }}
              >
                Thoughts with no thread membership. Select several, then assign
                using the same add path as a single confirm.
              </p>
            </div>
            <AccentButton
              data-bulk-assign
              onClick={() => {
                if (selectedIdeaIds.length) setAssignOpen(true)
              }}
            >
              {selectedIdeaIds.length
                ? `Assign ${selectedIdeaIds.length}`
                : 'Assign to thread'}
            </AccentButton>
          </div>
          {availableIdeas.length === 0 ? (
            <p
              style={{
                margin: 0,
                fontFamily: 'Inter, sans-serif',
                fontSize: 14,
                color: colors.slateMuted,
              }}
            >
              No unthreaded thoughts in the recent set.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  color: colors.slate,
                }}
              >
                <input
                  type="checkbox"
                  checked={
                    availableIdeas.length > 0 &&
                    selectedIdeaIds.length === availableIdeas.length
                  }
                  onChange={(e) => {
                    setSelectedIdeaIds(
                      e.target.checked ? availableIdeas.map((i) => i.id) : []
                    )
                  }}
                />{' '}
                Select all
              </label>
              {availableIdeas.map((idea) => {
                const on = selectedIdeaIds.includes(idea.id)
                return (
                  <label
                    key={idea.id}
                    data-unthreaded-row={idea.id}
                    style={{
                      display: 'flex',
                      gap: 10,
                      alignItems: 'flex-start',
                      padding: '10px 12px',
                      borderRadius: radii.md,
                      border: on
                        ? `1px solid ${accentAlpha(0.4)}`
                        : `1px solid ${colors.border}`,
                      background: on
                        ? accentAlpha(0.08)
                        : 'rgba(255,255,255,0.02)',
                      color: colors.bodyAlt,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => toggleIdea(idea.id)}
                    />
                    <span style={{ fontSize: 13, lineHeight: 1.4 }}>
                      {truncate(idea.raw_content, 180)}
                    </span>
                  </label>
                )
              })}
            </div>
          )}
        </section>
      </main>

      {createOpen && (
        <CreateThreadModal
          availableIdeas={availableIdeas}
          onClose={() => setCreateOpen(false)}
          onCreated={handleCreated}
        />
      )}

      {mergeOpen && mergeCurrent && mergeOthers.length > 0 && (
        <MergeThreadModal
          current={mergeCurrent}
          others={mergeOthers}
          busy={busy}
          onClose={() => setMergeOpen(false)}
          onMerge={(sourceId, targetId) => void handleMerge(sourceId, targetId)}
        />
      )}

      {splitThread && (
        <SplitThreadModal
          thread={splitThread}
          busy={busy}
          onClose={() => setSplitThread(null)}
          onSplit={async (splitPosition, title) => {
            setBusy(true)
            setError(null)
            try {
              const data = (await patchThread(splitThread.id, {
                action: 'split',
                splitPosition,
                title,
              })) as {
                newThreadId?: string
                originalCaptureCount?: number
                newCaptureCount?: number
              }
              if (!data.newThreadId) throw new Error('Split did not create a thread')
              patchLocal(splitThread.id, {
                capture_count: data.originalCaptureCount ?? 0,
              })
              setThreads((prev) => [
                {
                  id: data.newThreadId!,
                  title,
                  live_question: null,
                  open_tensions: [],
                  resolved_fronts: [],
                  capture_count: data.newCaptureCount ?? 0,
                  status: 'active',
                  priority: 'normal',
                  target_date: null,
                  declared: false,
                  declared_at: null,
                  last_activity_at: new Date().toISOString(),
                  synthesis_updated_at: null,
                  at_risk: false,
                  risk_tension_age_days: null,
                  risk_pivot_ratio: null,
                  days_until_target: null,
                },
                ...prev,
              ])
              setSplitThread(null)
              setFocusId(data.newThreadId)
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Could not split')
            } finally {
              setBusy(false)
            }
          }}
        />
      )}

      {assignOpen && (
        <BulkAssignModal
          ideas={availableIdeas.filter((i) => selectedIdeaIds.includes(i.id))}
          threads={threads.filter(
            (t) => t.status !== 'archived' && t.status !== 'delivered'
          )}
          busy={busy}
          onClose={() => setAssignOpen(false)}
          onAssign={async (assignments) => {
            setBusy(true)
            setError(null)
            try {
              const byThread = new Map<string, string[]>()
              for (const row of assignments) {
                const list = byThread.get(row.threadId) ?? []
                list.push(row.ideaId)
                byThread.set(row.threadId, list)
              }
              const used = new Set<string>()
              for (const [threadId, ideaIds] of byThread) {
                const data = (await patchThread(threadId, {
                  action: 'add',
                  ideaIds,
                })) as { attached?: number; skipped?: number; error?: string }
                const attached = data.attached ?? 0
                if (attached > 0) {
                  setThreads((prev) =>
                    prev.map((t) =>
                      t.id === threadId
                        ? { ...t, capture_count: t.capture_count + attached }
                        : t
                    )
                  )
                  for (const id of ideaIds) used.add(id)
                }
              }
              for (const idea of availableIdeas) {
                if (idea.parent_idea_id && used.has(idea.parent_idea_id)) {
                  used.add(idea.id)
                }
              }
              setAvailableIdeas((prev) => prev.filter((i) => !used.has(i.id)))
              setSelectedIdeaIds([])
              setAssignOpen(false)
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Could not assign')
            } finally {
              setBusy(false)
            }
          }}
        />
      )}

      {completion && (
        <CompletionNoteModal
          action={completion.action}
          busy={busy}
          onClose={() => setCompletion(null)}
          onSubmit={(note) => void submitCompletion(note)}
        />
      )}
    </div>
  )
}

function FilterChip({
  label,
  active,
  onClick,
}: {
  label: string
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        padding: '5px 10px',
        borderRadius: 999,
        border: active
          ? `1px solid ${accentAlpha(0.4)}`
          : `1px solid ${colors.border}`,
        background: active ? accentAlpha(0.12) : 'transparent',
        color: active ? colors.accentLight : colors.slate,
        fontFamily: 'Inter, sans-serif',
        fontSize: 12,
        cursor: 'pointer',
      }}
    >
      {label}
    </button>
  )
}

function AccentButton({
  children,
  onClick,
  ...rest
}: {
  children: React.ReactNode
  onClick: () => void
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      onClick={onClick}
      {...rest}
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
  ...rest
}: {
  children: React.ReactNode
  onClick: () => void
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      onClick={onClick}
      {...rest}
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

function SplitThreadModal({
  thread,
  busy,
  onClose,
  onSplit,
}: {
  thread: ThreadListItem
  busy: boolean
  onClose: () => void
  onSplit: (splitPosition: number, title: string) => Promise<void>
}) {
  const [timeline, setTimeline] = useState<TimelineCapture[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [cutPosition, setCutPosition] = useState<number | null>(null)
  const [title, setTitle] = useState(`Split from ${thread.title}`.slice(0, 200))

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch(`/api/threads/${thread.id}`)
        const data = (await res.json()) as {
          timeline?: TimelineCapture[]
          error?: string
        }
        if (cancelled) return
        if (!res.ok) {
          setLoadError(data.error ?? 'Could not load timeline')
          return
        }
        const items = [...(data.timeline ?? [])].sort(
          (a, b) => a.position - b.position
        )
        setTimeline(items)
      } catch {
        if (!cancelled) setLoadError('Could not load timeline')
      }
    })()
    return () => {
      cancelled = true
    }
  }, [thread.id])

  const cutItem = timeline?.find((item) => item.position === cutPosition) ?? null
  const canSplit =
    cutPosition != null &&
    timeline != null &&
    timeline.some((item) => item.position < cutPosition) &&
    timeline.some((item) => item.position >= cutPosition) &&
    title.trim().length > 0

  return createPortal(
    <div
      role="dialog"
      aria-modal
      aria-label="Split thread"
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
          maxWidth: 560,
          maxHeight: 'min(84vh, 760px)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: radii.sheet,
          ...glass.modal,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: '22px 24px 8px' }}>
          <h2
            style={{
              margin: 0,
              fontFamily: 'Inter, sans-serif',
              fontSize: 18,
              fontWeight: 600,
              color: colors.foreground,
            }}
          >
            Split “{truncate(thread.title, 40)}”
          </h2>
          <p
            style={{
              margin: '8px 0 0',
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              color: colors.foregroundSubtle,
              lineHeight: 1.45,
            }}
          >
            Click a capture to mark “split from here forward.” Earlier captures
            stay; this one and everything after move to the new thread.
          </p>
        </div>
        <div style={{ padding: '0 24px 8px', overflowY: 'auto', flex: 1 }}>
          <div style={{ ...labelStyle, marginTop: 12, marginBottom: 8 }}>
            New thread title
          </div>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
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
            }}
          />
          <div style={{ ...labelStyle, marginTop: 18, marginBottom: 8 }}>
            Timeline
          </div>
          {loadError && (
            <p style={{ color: '#fecaca', fontSize: 13 }}>{loadError}</p>
          )}
          {!timeline && !loadError && (
            <p style={{ color: colors.slateMuted, fontSize: 13 }}>Loading…</p>
          )}
          {timeline && (
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {timeline.map((item, i) => {
                const selected = item.position === cutPosition
                const moving =
                  cutPosition != null && item.position >= cutPosition
                const isFirst = i === 0
                return (
                  <button
                    key={`${item.idea_id}-${item.position}`}
                    type="button"
                    disabled={isFirst}
                    onClick={() => setCutPosition(item.position)}
                    style={{
                      textAlign: 'left',
                      padding: '14px 0',
                      border: 0,
                      borderTop: `1px solid ${colors.border}`,
                      background: selected
                        ? accentAlpha(0.1)
                        : moving
                          ? 'rgba(139, 92, 246, 0.04)'
                          : 'transparent',
                      cursor: isFirst ? 'not-allowed' : 'pointer',
                      opacity: isFirst ? 0.55 : 1,
                      color: colors.bodyAlt,
                    }}
                  >
                    <div
                      style={{
                        fontFamily: 'Inter, sans-serif',
                        fontSize: 14,
                        lineHeight: 1.55,
                      }}
                    >
                      {stripAtMarkersFromContent(item.content)}
                    </div>
                    <div
                      style={{
                        marginTop: 6,
                        fontSize: 11,
                        color: colors.slateMuted,
                      }}
                    >
                      {isFirst
                        ? 'Stays on original'
                        : selected
                          ? 'Split from here forward'
                          : moving
                            ? 'Moves to new thread'
                            : 'Click to split from here'}
                    </div>
                  </button>
                )
              })}
            </div>
          )}
          {cutItem && (
            <p
              style={{
                marginTop: 12,
                fontSize: 13,
                color: colors.foregroundSubtle,
              }}
            >
              Cut at position {cutItem.position}.
            </p>
          )}
        </div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
            padding: '16px 24px 20px',
          }}
        >
          <GhostButton onClick={onClose}>Cancel</GhostButton>
          <AccentButton
            onClick={() => {
              if (canSplit && cutPosition != null && !busy) {
                void onSplit(cutPosition, title.trim())
              }
            }}
          >
            {busy ? 'Splitting…' : 'Split thread'}
          </AccentButton>
        </div>
      </div>
    </div>,
    document.body
  )
}

function BulkAssignModal({
  ideas,
  threads,
  busy,
  onClose,
  onAssign,
}: {
  ideas: AvailableIdea[]
  threads: ThreadListItem[]
  busy: boolean
  onClose: () => void
  onAssign: (
    rows: Array<{ ideaId: string; threadId: string }>
  ) => Promise<void>
}) {
  const [targets, setTargets] = useState<Record<string, string>>({})
  const [suggestions, setSuggestions] = useState<SuggestionRow[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const ideaIdsKey = ideas.map((i) => i.id).join(',')

  useEffect(() => {
    if (!ideas.length) return
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch('/api/threads/suggest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ideaIds: ideas.map((i) => i.id) }),
        })
        const data = (await res.json()) as {
          suggestions?: SuggestionRow[]
          error?: string
        }
        if (cancelled) return
        if (!res.ok) {
          setLoadError(data.error ?? 'Could not load suggestions')
          return
        }
        const rows = data.suggestions ?? []
        setSuggestions(rows)
        const next: Record<string, string> = {}
        for (const row of rows) {
          if (row.proposedThreadId) next[row.ideaId] = row.proposedThreadId
        }
        setTargets(next)
      } catch {
        if (!cancelled) setLoadError('Could not load suggestions')
      }
    })()
    return () => {
      cancelled = true
    }
    // ideaIdsKey is the stable identity of the selected set.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ideaIdsKey])

  const assignable = ideas.filter((idea) => {
    const suggestion = suggestions?.find((s) => s.ideaId === idea.id)
    return suggestion?.hasEmbedding !== false
  })
  const ready =
    Boolean(suggestions) &&
    assignable.length > 0 &&
    assignable.every((idea) => Boolean(targets[idea.id]))

  return createPortal(
    <div
      role="dialog"
      aria-modal
      aria-label="Assign to thread"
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
          maxWidth: 640,
          maxHeight: 'min(84vh, 760px)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: radii.sheet,
          ...glass.modal,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ padding: '22px 24px 8px' }}>
          <h2
            style={{
              margin: 0,
              fontFamily: 'Inter, sans-serif',
              fontSize: 18,
              fontWeight: 600,
              color: colors.foreground,
            }}
          >
            Assign to thread
          </h2>
          <p
            style={{
              margin: '8px 0 0',
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              color: colors.foregroundSubtle,
              lineHeight: 1.45,
            }}
          >
            Suggested matches come from the existing classifier. Confirm or pick
            another thread. Membership is written with the same add action as a
            single-idea confirm.
          </p>
        </div>
        <div style={{ padding: '0 24px 8px', overflowY: 'auto', flex: 1 }}>
          {loadError && (
            <p style={{ color: '#fecaca', fontSize: 13 }}>{loadError}</p>
          )}
          {!suggestions && !loadError && (
            <p style={{ color: colors.slateMuted, fontSize: 13 }}>
              Looking up matches…
            </p>
          )}
          {ideas.map((idea) => {
            const suggestion = suggestions?.find((s) => s.ideaId === idea.id)
            return (
              <div key={idea.id} style={{ marginTop: 16 }}>
                <div
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                    color: colors.bodyAlt,
                    marginBottom: 8,
                    lineHeight: 1.4,
                  }}
                >
                  {truncate(idea.raw_content, 160)}
                </div>
                {!suggestion?.hasEmbedding && suggestion && (
                  <p style={{ color: '#fecaca', fontSize: 12, margin: '0 0 8px' }}>
                    No embedding yet — cannot assign this thought.
                  </p>
                )}
                <select
                  value={targets[idea.id] ?? ''}
                  disabled={!suggestion?.hasEmbedding}
                  onChange={(e) =>
                    setTargets((prev) => ({
                      ...prev,
                      [idea.id]: e.target.value,
                    }))
                  }
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: radii.md,
                    border: `1px solid ${colors.borderStrong}`,
                    background: 'rgba(0,0,0,0.25)',
                    color: colors.foreground,
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                  }}
                >
                  <option value="">Pick a thread…</option>
                  {threads.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                      {suggestion?.proposedThreadId === t.id ? ' (suggested)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )
          })}
        </div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            gap: 10,
            padding: '16px 24px 20px',
          }}
        >
          <GhostButton onClick={onClose}>Cancel</GhostButton>
          <AccentButton
            onClick={() => {
              if (!ready || busy) return
              const rows = ideas
                .filter((idea) => targets[idea.id])
                .map((idea) => ({
                  ideaId: idea.id,
                  threadId: targets[idea.id]!,
                }))
              void onAssign(rows)
            }}
          >
            {busy ? 'Assigning…' : 'Assign selected'}
          </AccentButton>
        </div>
      </div>
    </div>,
    document.body
  )
}

function CompletionNoteModal({
  action,
  busy,
  onClose,
  onSubmit,
}: {
  action: 'mark_delivered' | 'mark_archived'
  busy: boolean
  onClose: () => void
  onSubmit: (note: string) => void
}) {
  const [note, setNote] = useState('')
  return createPortal(
    <div
      role="dialog"
      aria-modal
      aria-label="Completion note"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 90,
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
          maxWidth: 440,
          borderRadius: radii.sheet,
          ...glass.modal,
          padding: '22px 24px 20px',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2
          style={{
            margin: 0,
            fontFamily: 'Inter, sans-serif',
            fontSize: 18,
            fontWeight: 600,
            color: colors.foreground,
          }}
        >
          {action === 'mark_delivered' ? 'What was delivered?' : 'Why archive this arc?'}
        </h2>
        <textarea
          value={note}
          rows={3}
          onChange={(e) => setNote(e.target.value)}
          placeholder="One sentence — required and saved"
          style={{
            width: '100%',
            marginTop: 14,
            padding: '10px 12px',
            borderRadius: 6,
            border: `1px solid ${colors.borderStrong}`,
            background: 'rgba(0,0,0,0.25)',
            color: colors.foreground,
            fontFamily: 'Inter, sans-serif',
            fontSize: 14,
            resize: 'vertical',
          }}
        />
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 16 }}>
          <GhostButton onClick={onClose}>Cancel</GhostButton>
          <AccentButton
            onClick={() => {
              if (note.trim() && !busy) onSubmit(note.trim())
            }}
          >
            {busy
              ? 'Saving…'
              : action === 'mark_delivered'
                ? 'Confirm delivered'
                : 'Confirm archive'}
          </AccentButton>
        </div>
      </div>
    </div>,
    document.body
  )
}
