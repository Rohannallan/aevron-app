'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { animations } from '@/lib/animations'
import { colors, glass } from '@/lib/design-tokens'
import type { ExtractionOutput } from '@/app/agents/explorer-types'
import {
  fetchPendingExtractionReviews,
  fetchSessionExtraction,
  type PendingExtractionReview,
  type ExtractionFetchResponse,
} from '@/lib/exploration/extraction-review'
import ExtractionReviewBody from './ExtractionReviewBody'

const PANEL_WIDTH = 520

function ReviewTriggerButton({
  open,
  badgeCount,
  processing,
  onClick,
  label,
}: {
  open: boolean
  badgeCount: number
  processing: boolean
  onClick: () => void
  label: string
}) {
  return (
    <button
      type="button"
      className="btn-icon-press"
      aria-label={label}
      aria-expanded={open}
      onClick={onClick}
      style={{
        position: 'relative',
        width: 32,
        height: 32,
        borderRadius: '50%',
        background: open ? 'rgba(139,92,246,0.15)' : 'none',
        border: '1px solid',
        borderColor: open ? 'rgba(139,92,246,0.4)' : 'rgba(255,255,255,0.06)',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: badgeCount > 0 || processing ? '#a78bfa' : 'rgba(232, 232, 242, 0.6)',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.borderColor = 'rgba(139,92,246,0.4)'
        e.currentTarget.style.color = '#a78bfa'
      }}
      onMouseLeave={(e) => {
        if (!open) {
          e.currentTarget.style.borderColor = 'rgba(255,255,255,0.06)'
          e.currentTarget.style.color =
            badgeCount > 0 || processing ? '#a78bfa' : 'rgba(232, 232, 242, 0.6)'
        }
      }}
    >
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
        <rect x="9" y="3" width="6" height="4" rx="1" />
        <path d="M9 12h6" />
        <path d="M9 16h4" />
      </svg>
      {badgeCount > 0 && (
        <div
          style={{
            position: 'absolute',
            top: -3,
            right: -3,
            width: 16,
            height: 16,
            borderRadius: '50%',
            background: '#8b5cf6',
            border: '2px solid #0d0d14',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontFamily: 'Inter, sans-serif',
            fontSize: 9,
            fontWeight: 700,
            color: '#fff',
          }}
        >
          {badgeCount > 9 ? '9+' : badgeCount}
        </div>
      )}
    </button>
  )
}

function ReviewDropdown({
  open,
  title,
  children,
}: {
  open: boolean
  title: string
  children: ReactNode
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="extraction-review-dropdown"
          {...animations.dropdown}
          style={{ transformOrigin: 'top right' }}
        >
          <div
            className="notif-scroll purple-scroll"
            style={{
              position: 'absolute',
              top: 40,
              right: 0,
              width: PANEL_WIDTH,
              maxWidth: 'min(520px, calc(100vw - 24px))',
              maxHeight: 'min(72vh, 640px)',
              overflowY: 'auto',
              ...glass.elevated,
              border: `1px solid rgba(${colors.accentRgb}, 0.15)`,
              borderRadius: 10,
              boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
              zIndex: 60,
            }}
          >
            <div
              style={{
                padding: '12px 16px',
                borderBottom: '1px solid rgba(255,255,255,0.05)',
              }}
            >
              <span
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  fontWeight: 600,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: 'rgba(232, 232, 242, 0.6)',
                }}
              >
                {title}
              </span>
            </div>
            <div style={{ padding: 16 }}>{children}</div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

function useDropdownChrome() {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && open) {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  return { open, setOpen, ref }
}

type SessionPanelProps = {
  sessionId: string
  ideaId: string | null
  inline?: boolean
  onReviewed?: () => void
}

export function ExtractionReviewPanel(props: SessionPanelProps) {
  return <SessionCompletionReview key={props.sessionId} {...props} />
}

function SessionCompletionReview({ sessionId, ideaId, inline = false, onReviewed }: SessionPanelProps) {
  const { open, setOpen, ref } = useDropdownChrome()
  const [extraction, setExtraction] = useState<ExtractionOutput | null>(null)
  const [reviewedAt, setReviewedAt] = useState<string | null>(null)
  const [completionJob, setCompletionJob] = useState<ExtractionFetchResponse['completion_job']>(null)
  const [statusError, setStatusError] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [retryError, setRetryError] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    const refresh = () => setRefreshKey((value) => value + 1)
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const tick = async () => {
      let keepPolling = true
      try {
        const data = await fetchSessionExtraction(sessionId)
        if (cancelled) return
        setStatusError(Boolean(data.load_error))
        if (!data.load_error) {
          setExtraction(data.extraction)
          setReviewedAt(data.reviewed_at)
          setCompletionJob(data.completion_job)
          keepPolling = !data.extraction && data.completion_job?.status !== 'failed' && data.completion_job?.status !== 'completed'
        }
      } catch {
        if (cancelled) return
        setStatusError(true)
      }
      if (keepPolling) {
        timer = setTimeout(() => {
          void tick()
        }, 2000)
      }
    }

    void tick()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [sessionId, refreshKey])

  const retryCompletion = async () => {
    setRetrying(true)
    setRetryError(false)
    try {
      const response = await fetch(`/api/exploration/sessions/${sessionId}/extraction/retry`, { method: 'POST' })
      if (!response.ok) throw new Error('Retry unavailable')
      setCompletionJob({ status: 'queued', attempts: 0, next_attempt_at: null })
      setStatusError(false)
      setRefreshKey((value) => value + 1)
    } catch {
      setRetryError(true)
      setRefreshKey((value) => value + 1)
    } finally {
      setRetrying(false)
    }
  }

  const failed = completionJob?.status === 'failed'
  const processing = extraction === null && !failed && completionJob?.status !== 'completed'
  const badgeCount = extraction && !reviewedAt ? 1 : 0
  const completionLabel = statusError
    ? 'Completion status unavailable'
    : failed
      ? 'Completion failed'
      : completionJob?.status === 'retry_wait'
        ? 'Retrying completion'
        : extraction === null && completionJob?.status !== 'completed'
          ? 'Processing session'
          : null

  const body = extraction ? (
    <ExtractionReviewBody
      sessionId={sessionId}
      ideaId={ideaId}
      extraction={extraction}
      alreadyReviewed={Boolean(reviewedAt)}
      onReviewed={() => {
        setReviewedAt(new Date().toISOString())
        onReviewed?.()
      }}
    />
  ) : (
    <div style={{ fontSize: 13, color: 'rgba(232,232,242,0.7)', lineHeight: 1.6 }}>
      <p role="status" style={{ margin: 0 }}>
        {statusError ? 'Unable to check completion right now. We will check again shortly.'
          : failed ? 'We could not finish capturing this session. Your conversation is saved.'
            : completionJob?.status === 'retry_wait' ? 'Completion was interrupted. Aevron will retry automatically.'
              : completionJob?.status === 'completed' ? 'This session is complete. There is nothing to review.'
                : 'Aevron is processing this session. You can leave this page while it finishes.'}
      </p>
      {failed && <button type="button" disabled={retrying} onClick={() => void retryCompletion()} style={{ marginTop: 12, padding: '8px 12px', borderRadius: 8, border: '1px solid rgba(139,92,246,0.4)', background: 'rgba(139,92,246,0.12)', color: '#c4b5fd', cursor: retrying ? 'default' : 'pointer' }}>{retrying ? 'Retrying…' : 'Retry completion'}</button>}
      {retryError && <p role="alert" style={{ marginBottom: 0 }}>Could not start the retry. Please try again.</p>}
    </div>
  )

  if (inline) return body

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        {completionLabel && <span role="status" style={{ fontSize: 11, color: failed ? '#f87171' : 'rgba(232,232,242,0.6)' }}>{completionLabel}</span>}
        <ReviewTriggerButton open={open} badgeCount={badgeCount} processing={processing}
          label="Session review" onClick={() => {
            setOpen((v) => !v)
            setRefreshKey((value) => value + 1)
          }} />
      </div>
      <ReviewDropdown open={open} title="Session review">{body}</ReviewDropdown>
    </div>
  )
}

export function ExtractionReviewInbox() {
  const { open, setOpen, ref } = useDropdownChrome()
  const [pending, setPending] = useState<PendingExtractionReview[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)

  const refreshPending = useCallback(async () => {
    try {
      const sessions = await fetchPendingExtractionReviews()
      setPending(sessions)
      return sessions
    } catch {
      return null
    }
  }, [])

  useEffect(() => {
    const initial = window.setTimeout(() => { void refreshPending() }, 0)
    const id = window.setInterval(() => {
      void refreshPending()
    }, 15000)
    const onFocus = () => { void refreshPending() }
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearTimeout(initial)
      window.clearInterval(id)
      window.removeEventListener('focus', onFocus)
    }
  }, [refreshPending])

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => { void refreshPending() }, 0)
    return () => window.clearTimeout(timer)
  }, [open, refreshPending])

  const selectedId = pending.some((session) => session.id === activeId)
    ? activeId
    : pending.length === 1 ? pending[0].id : null
  const active = pending.find((s) => s.id === selectedId) ?? null
  const showList = pending.length > 1 && !selectedId

  const title =
    showList || pending.length > 1
      ? pending.length > 0
        ? `Session review (${pending.length})`
        : 'Session review'
      : 'Session review'

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <ReviewTriggerButton
        open={open}
        badgeCount={pending.length}
        processing={pending.some((s) => !s.ready)}
        label="Session review"
        onClick={() => {
          const opening = !open
          setOpen(opening)
          if (!opening) setActiveId(null)
          if (opening) void refreshPending()
        }}
      />
      <ReviewDropdown open={open} title={title}>
        {pending.length === 0 ? (
          <p
            style={{
              margin: 0,
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              color: 'rgba(232, 232, 242, 0.6)',
            }}
          >
            No sessions waiting for review
          </p>
        ) : showList ? (
          <div>
            {pending.map((session, i) => (
              <div key={session.id}>
                {i > 0 && (
                  <div
                    style={{
                      height: 1,
                      background: 'rgba(255,255,255,0.04)',
                      margin: '0 0',
                    }}
                  />
                )}
                <button
                  type="button"
                  onClick={() => setActiveId(session.id)}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '12px 0',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                  }}
                >
                  <p
                    style={{
                      margin: 0,
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 13,
                      color: '#e8e8f2',
                      lineHeight: 1.5,
                    }}
                  >
                    {session.entry_angle.trim() || 'Exploration'}
                  </p>
                  <p
                    style={{
                      margin: '4px 0 0',
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 11,
                      color: 'rgba(232, 232, 242, 0.5)',
                    }}
                  >
                    {session.ready ? 'Ready to review' : 'View completion status'}
                  </p>
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div>
            {pending.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setActiveId(null)
                }}
                style={{
                  marginBottom: 12,
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  color: 'rgba(232, 232, 242, 0.5)',
                  cursor: 'pointer',
                }}
              >
                ← All sessions
              </button>
            )}
            {open && selectedId && (
              <ExtractionReviewPanel
                key={selectedId}
                inline
                sessionId={selectedId}
                ideaId={active?.idea_id ?? null}
                onReviewed={() => {
                  void refreshPending().then((sessions) => {
                    if (!sessions) return
                    if (sessions.length === 0) setActiveId(null)
                    else if (!sessions.some((s) => s.id === selectedId)) {
                      setActiveId(sessions.length === 1 ? sessions[0].id : null)
                    }
                  })
                }}
              />
            )}
          </div>
        )}
      </ReviewDropdown>
    </div>
  )
}
