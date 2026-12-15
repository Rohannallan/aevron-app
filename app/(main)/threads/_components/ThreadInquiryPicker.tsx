'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { accentAlpha, colors, radii } from '@/lib/design-tokens'

export type InquiryChoice = {
  threadId: string | null
  newTitle: string | null
}

type ThreadOption = {
  id: string
  title: string
  working_question: string | null
}

type Props = {
  open: boolean
  busy?: boolean
  allowSkip?: boolean
  title?: string
  createLabel?: string
  skipLabel?: string
  onCancel: () => void
  onChoose: (choice: InquiryChoice | null) => void
  /** Research threads are off; caller should continue without a picker. */
  onUnavailable?: () => void
}

export default function ThreadInquiryPicker({
  open,
  busy = false,
  allowSkip = true,
  title = 'Add this to a thread',
  createLabel = 'Create thread and add',
  skipLabel = "Don't add to a thread",
  onCancel,
  onChoose,
  onUnavailable,
}: Props) {
  const [threads, setThreads] = useState<ThreadOption[]>([])
  const [enabled, setEnabled] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [error, setError] = useState<string | null>(null)
  const notifiedUnavailable = useRef(false)

  useEffect(() => {
    if (!open) {
      notifiedUnavailable.current = false
      return
    }
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch('/api/threads', { cache: 'no-store' })
        const data = (await res.json()) as {
          enabled?: boolean
          threads?: ThreadOption[]
          error?: string
        }
        if (cancelled) return
        if (!res.ok) {
          setError(data.error ?? 'Could not load threads')
          setLoaded(true)
          return
        }
        setEnabled(data.enabled === true)
        setThreads(data.threads ?? [])
        setLoaded(true)
      } catch {
        if (!cancelled) {
          setError('Could not load threads')
          setLoaded(true)
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [open])

  useEffect(() => {
    if (!open || !loaded || enabled || notifiedUnavailable.current) return
    notifiedUnavailable.current = true
    onUnavailable?.()
  }, [open, loaded, enabled, onUnavailable])

  if (!open || (loaded && !enabled)) return null

  return (
    <div
      role="dialog"
      aria-label={title}
      style={{
        marginTop: 4,
        padding: 16,
        borderRadius: radii.lg,
        border: `1px solid ${colors.border}`,
        background: 'rgba(255,255,255,0.02)',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <p style={{ margin: 0, fontFamily: 'Inter, sans-serif', fontSize: 15, fontWeight: 600, color: colors.foreground }}>
        {title}
      </p>
      {error && <p style={{ margin: 0, color: '#fca5a5', fontSize: 12 }}>{error}</p>}
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12, color: colors.slate, fontFamily: 'Inter, sans-serif' }}>
        New thread
        <input
          value={newTitle}
          onChange={(event) => setNewTitle(event.target.value)}
          placeholder="Short name, for example Lecture prep"
          style={{
            padding: '8px 10px',
            borderRadius: 8,
            border: `1px solid ${colors.borderStrong}`,
            background: 'rgba(255,255,255,0.03)',
            color: colors.foreground,
            fontFamily: 'inherit',
            fontSize: 13,
          }}
        />
      </label>
      <button
        type="button"
        disabled={busy || !newTitle.trim()}
        onClick={() => onChoose({ threadId: null, newTitle: newTitle.trim() })}
        style={{
          ...choiceStyle,
          background: newTitle.trim() ? accentAlpha(0.12) : 'rgba(255,255,255,0.03)',
          borderColor: newTitle.trim() ? accentAlpha(0.35) : colors.border,
          color: newTitle.trim() ? colors.accentLight : colors.slateMuted,
          fontWeight: 600,
        }}
      >
        {createLabel}
      </button>
      <p style={{ margin: '6px 0 0', fontFamily: 'Inter, sans-serif', fontSize: 12, color: colors.slateMuted }}>
        Existing threads
      </p>
      {!loaded && <p style={{ margin: 0, color: '#94a3b8', fontSize: 12 }}>Loading threads…</p>}
      {loaded && threads.length === 0 && (
        <p style={{ margin: 0, color: '#64748b', fontSize: 12 }}>No threads yet.</p>
      )}
      {threads.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 220, overflowY: 'auto' }}>
          {threads.map((thread) => (
            <button
              key={thread.id}
              type="button"
              disabled={busy}
              onClick={() => onChoose({ threadId: thread.id, newTitle: null })}
              style={choiceStyle}
            >
              {thread.title}
            </button>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {allowSkip && (
          <button type="button" disabled={busy} onClick={() => onChoose(null)} style={choiceStyle}>
            {skipLabel}
          </button>
        )}
        <button type="button" disabled={busy} onClick={onCancel} style={choiceStyle}>
          Cancel
        </button>
      </div>
    </div>
  )
}

const choiceStyle: CSSProperties = {
  textAlign: 'left',
  padding: '10px 12px',
  borderRadius: radii.md,
  border: `1px solid ${colors.border}`,
  background: 'rgba(255,255,255,0.03)',
  color: colors.foreground,
  fontFamily: 'Inter, sans-serif',
  fontSize: 13,
  cursor: 'pointer',
}
