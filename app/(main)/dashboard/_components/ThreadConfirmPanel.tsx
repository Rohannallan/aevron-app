'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { THREAD_CONFIRM_HOLD_MS } from '@/lib/threads/constants'
import type { ThreadCandidate } from '@/lib/threads/types'
import type { ThreadProposalRow } from '@/lib/threads/proposals'

type Props = {
  ideaId: string
  onResolved?: () => void
}

export function ThreadConfirmPanel({ ideaId, onResolved }: Props) {
  const [proposal, setProposal] = useState<ThreadProposalRow | null>(null)
  const [waiting, setWaiting] = useState(true)
  const [showOverride, setShowOverride] = useState(false)
  const [busy, setBusy] = useState(false)
  const [editTitle, setEditTitle] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [doneLabel, setDoneLabel] = useState<string | null>(null)
  const [defaultAcceptEnabled, setDefaultAcceptEnabled] = useState(false)
  const onResolvedRef = useRef(onResolved)
  onResolvedRef.current = onResolved
  /** Once the thinker edits the title, polls must not clobber it. */
  const titleEditedRef = useRef(false)

  useEffect(() => {
    titleEditedRef.current = false
    setEditTitle('')
  }, [ideaId])

  const refresh = useCallback(async (): Promise<'pending' | 'resolved' | 'waiting'> => {
    try {
      const res = await fetch(`/api/ideas/${ideaId}/thread`)
      if (!res.ok) return 'waiting'
      const data = (await res.json()) as {
        proposal: ThreadProposalRow | null
        defaultAccept?: { enabled: boolean }
      }
      setDefaultAcceptEnabled(data.defaultAccept?.enabled === true)

      if (!data.proposal) return 'waiting'

      setProposal(data.proposal)
      setWaiting(false)
      if (data.proposal.proposed_title && !titleEditedRef.current) {
        setEditTitle(data.proposal.proposed_title)
      }
      if (data.proposal.status === 'confirmed') {
        setDoneLabel((prev) => {
          if (prev) return prev
          if (data.proposal!.outcome === 'timeout_accept') return 'Thread accepted'
          if (data.proposal!.outcome === 'link') return 'Linked · new thread started'
          return 'Thread confirmed'
        })
        onResolvedRef.current?.()
        return 'resolved'
      }
      if (data.proposal.status !== 'pending') {
        if (data.proposal.status === 'expired') {
          setDoneLabel((prev) => prev ?? 'Continued without a thread')
        }
        onResolvedRef.current?.()
        return 'resolved'
      }
      return 'pending'
    } catch {
      return 'waiting'
    }
  }, [ideaId])

  useEffect(() => {
    let cancelled = false
    let attempts = 0
    // Allow time for embed + classify to land the proposal after submit
    const maxAttempts = Math.ceil(THREAD_CONFIRM_HOLD_MS / 400) + 40

    async function tick() {
      if (cancelled) return
      attempts += 1
      const status = await refresh()
      if (cancelled) return
      if (status === 'resolved') return
      if (attempts < maxAttempts) {
        window.setTimeout(tick, 400)
        return
      }
      if (status === 'waiting') {
        setWaiting(false)
        setDoneLabel('No thread proposal')
        onResolvedRef.current?.()
      }
    }

    tick()
    return () => {
      cancelled = true
    }
  }, [refresh])

  async function resolve(
    action: 'accept' | 'override' | 'new_thread' | 'link' | 'dismiss',
    threadId?: string
  ) {
    setBusy(true)
    setError(null)
    try {
      const res = await fetch(`/api/ideas/${ideaId}/thread`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          threadId: threadId ?? null,
          title: editTitle || null,
        }),
      })
      const data = (await res.json()) as {
        ok?: boolean
        error?: string
        assignment?: 'newly_confirmed' | 'reassigned' | 'noop'
        threadTitle?: string | null
      }
      if (!res.ok || !data.ok) {
        setError(data.error ?? 'Could not confirm thread')
        return
      }

      if (action === 'dismiss') {
        setDoneLabel('Continuing without a thread')
      } else if (action === 'link') {
        setDoneLabel('Linked · new thread started')
      } else if (data.assignment === 'reassigned') {
        setDoneLabel(`Moved to ${data.threadTitle?.trim() || 'thread'}`)
      } else if (data.assignment === 'noop') {
        // Reachable from double-click / timeout+click race — not a real move
        setDoneLabel(
          data.threadTitle?.trim()
            ? `Already on “${data.threadTitle.trim()}”`
            : 'Already on this thread'
        )
      } else if (action === 'new_thread') {
        setDoneLabel(
          data.threadTitle?.trim()
            ? `New thread started: ${data.threadTitle.trim()}`
            : 'New thread started'
        )
      } else {
        setDoneLabel(
          data.threadTitle?.trim()
            ? `Thread confirmed: ${data.threadTitle.trim()}`
            : 'Thread confirmed'
        )
      }
      setShowOverride(false)
      onResolvedRef.current?.()
    } catch {
      setError('Could not confirm thread')
    } finally {
      setBusy(false)
    }
  }

  if (doneLabel) {
    return (
      <div
        style={{
          marginTop: 10,
          padding: '10px 14px',
          background: 'rgba(255,255,255,0.02)',
          border: '1px solid rgba(255,255,255,0.07)',
          borderRadius: 12,
          fontFamily: 'Inter, sans-serif',
          fontSize: 12,
          color: '#94a3b8',
        }}
      >
        {doneLabel}
      </div>
    )
  }

  // Stay visible while embed/classify runs — do not blank out between polls
  if (waiting && !proposal) {
    return (
      <div
        style={{
          marginTop: 10,
          padding: '10px 14px',
          background: 'rgba(255,255,255,0.02)',
          border: '1px solid rgba(255,255,255,0.07)',
          borderRadius: 12,
          fontFamily: 'Inter, sans-serif',
          fontSize: 12,
          color: '#94a3b8',
        }}
      >
        Finding thread…
      </div>
    )
  }

  if (!proposal || proposal.status !== 'pending') return null

  // Once the thinker edits the title input, show editTitle — same value the
  // confirm POST sends — not the stale classifier proposed_title.
  const newThreadLabelTitle = titleEditedRef.current
    ? editTitle.trim() || 'Untitled'
    : (proposal.proposed_title ?? 'Untitled')

  const label =
    proposal.state === 'new_thread'
      ? `New thread: ${newThreadLabelTitle}`
      : proposal.state === 'cross_thread_link'
        ? `Possible link — not forced into “${proposal.proposed_title ?? 'thread'}”`
        : proposal.state === 'ambiguous'
          ? `Maybe: ${proposal.proposed_title ?? 'thread'}`
          : `Thread: ${proposal.proposed_title ?? 'Untitled'}`

  const candidates = (proposal.candidates ?? []) as ThreadCandidate[]
  const overrideList = candidates.filter((c) => c.matched_terms.length > 0 || c.layer2_score > 0)
  const list = (overrideList.length ? overrideList : candidates).slice(0, 5)
  const preselectId =
    proposal.second_best_thread_id ??
    list.find((c) => c.thread_id !== proposal.proposed_thread_id)?.thread_id ??
    list[0]?.thread_id

  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      style={{
        position: 'relative',
        marginTop: 10,
        padding: '10px 14px',
        background: 'rgba(255,255,255,0.02)',
        border: '1px solid rgba(255,255,255,0.07)',
        borderRadius: 12,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <span
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: '#cbd5e1',
            flex: 1,
            minWidth: 160,
          }}
        >
          {label}
          <span
            style={{
              display: 'block',
              marginTop: 2,
              fontSize: 10,
              color: '#64748b',
            }}
          >
            {defaultAcceptEnabled
              ? proposal.state === 'cross_thread_link'
                ? 'Timeout skips auto-route for cross-links — confirm or override'
                : 'No action → accepted automatically'
              : 'Confirm to thread — timeout continues without a thread until accuracy ≥ 85%'}
          </span>
        </span>

        {proposal.state === 'new_thread' ? (
          <>
            <input
              value={editTitle}
              onChange={(e) => {
                titleEditedRef.current = true
                setEditTitle(e.target.value)
              }}
              disabled={busy}
              style={{
                height: 28,
                minWidth: 140,
                padding: '0 10px',
                borderRadius: 8,
                border: '1px solid rgba(255,255,255,0.1)',
                background: 'rgba(0,0,0,0.25)',
                color: '#e2e8f0',
                fontSize: 12,
                fontFamily: 'Inter, sans-serif',
              }}
            />
            <ChipButton disabled={busy} onClick={() => resolve('new_thread')}>
              Start thread
            </ChipButton>
          </>
        ) : (
          <ChipButton disabled={busy} onClick={() => resolve('accept')} primary>
            Confirm
          </ChipButton>
        )}

        <ChipButton disabled={busy} onClick={() => setShowOverride((v) => !v)}>
          Override
        </ChipButton>
        <ChipButton disabled={busy} onClick={() => resolve('dismiss')}>
          Skip
        </ChipButton>
      </div>

      {showOverride && (
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
          {list.map((c) => (
            <button
              key={c.thread_id}
              type="button"
              disabled={busy}
              onClick={() =>
                resolve(
                  proposal.state === 'cross_thread_link' ? 'link' : 'override',
                  c.thread_id
                )
              }
              style={{
                textAlign: 'left',
                padding: '8px 10px',
                borderRadius: 8,
                border:
                  c.thread_id === preselectId
                    ? '1px solid rgba(139,92,246,0.45)'
                    : '1px solid rgba(255,255,255,0.08)',
                background:
                  c.thread_id === preselectId
                    ? 'rgba(139,92,246,0.12)'
                    : 'rgba(255,255,255,0.03)',
                cursor: 'pointer',
                color: '#e2e8f0',
                fontFamily: 'Inter, sans-serif',
                fontSize: 12,
              }}
            >
              <div style={{ fontWeight: 600 }}>{c.title}</div>
              {c.matched_terms.length > 0 && (
                <div style={{ color: '#94a3b8', marginTop: 2 }}>
                  {c.matched_terms.slice(0, 6).join(' · ')}
                </div>
              )}
            </button>
          ))}
          <ChipButton
            disabled={busy}
            onClick={() => {
              titleEditedRef.current = true
              setEditTitle(proposal.proposed_title ?? 'New thread')
              void resolve('new_thread')
            }}
          >
            Start a new thread instead
          </ChipButton>
        </div>
      )}

      {error && (
        <div style={{ marginTop: 8, fontSize: 11, color: '#f87171', fontFamily: 'Inter, sans-serif' }}>
          {error}
        </div>
      )}

      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: 1,
          background: 'rgba(139,92,246,0.15)',
          borderRadius: '0 0 12px 12px',
          overflow: 'hidden',
        }}
      >
        <motion.div
          initial={{ scaleX: 1 }}
          animate={{ scaleX: 0 }}
          transition={{ duration: THREAD_CONFIRM_HOLD_MS / 1000, ease: 'linear' }}
          style={{
            height: '100%',
            width: '100%',
            transformOrigin: 'left',
            background: 'rgba(139,92,246,0.55)',
          }}
        />
      </div>
    </motion.div>
  )
}

function ChipButton({
  children,
  onClick,
  disabled,
  primary,
}: {
  children: React.ReactNode
  onClick: () => void
  disabled?: boolean
  primary?: boolean
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      style={{
        height: 28,
        padding: '0 12px',
        background: primary ? 'rgba(139,92,246,0.2)' : 'rgba(255,255,255,0.04)',
        border: primary
          ? '1px solid rgba(139,92,246,0.4)'
          : '1px solid rgba(255,255,255,0.08)',
        borderRadius: 20,
        cursor: disabled ? 'not-allowed' : 'pointer',
        fontFamily: 'Inter, sans-serif',
        fontSize: 12,
        color: primary ? '#c4b5fd' : '#94a3b8',
        opacity: disabled ? 0.5 : 1,
        whiteSpace: 'nowrap',
      }}
    >
      {children}
    </button>
  )
}
