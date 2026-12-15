'use client'

import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  accentAlpha,
  colors,
  glass,
  radii,
} from '@/lib/design-tokens'
import type { ThreadListItem } from '@/lib/threads/types'
import {
  type AvailableIdea,
  labelStyle,
  truncate,
} from './thread-home-shared'

export function CreateThreadModal({
  availableIdeas,
  onClose,
  onCreated,
}: {
  availableIdeas: AvailableIdea[]
  onClose: () => void
  onCreated: (thread: ThreadListItem, usedIdeaIds: string[]) => void
}) {
  const [title, setTitle] = useState('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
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

  async function submit() {
    const trimmed = title.trim()
    if (!trimmed) {
      setError('Give the thread a title')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/threads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: trimmed, ideaIds: selected }),
      })
      const data = (await res.json()) as {
        thread?: ThreadListItem
        error?: string
      }
      if (!res.ok || !data.thread) {
        setError(data.error ?? 'Could not create thread')
        return
      }
      onCreated(data.thread, selected)
    } catch {
      setError('Could not create thread')
    } finally {
      setBusy(false)
    }
  }

  if (!mounted) return null

  return createPortal(
    <ModalShell title="New thread" onClose={onClose} ariaLabel="Create thread">
      <p style={modalHint}>
        Name the arc, then attach thoughts. Selecting a parent includes its
        children.
      </p>
      <FieldLabel>Title</FieldLabel>
      <TextInput
        value={title}
        onChange={setTitle}
        placeholder="e.g. Training sessions"
        autoFocus
      />
      <FieldLabel>
        Attach thoughts
        {selected.length > 0 ? ` · ${selected.length} selected` : ''}
      </FieldLabel>
      <TextInput
        value={query}
        onChange={setQuery}
        placeholder="Search your thoughts…"
      />
      <IdeaPicker
        ideas={filtered}
        empty={availableIdeas.length === 0}
        selected={selected}
        onToggle={toggle}
      />
      {error && <ErrorText text={error} />}
      <ModalActions
        onCancel={onClose}
        busy={busy}
        primaryLabel={busy ? 'Creating…' : 'Create thread'}
        onPrimary={() => void submit()}
      />
    </ModalShell>,
    document.body
  )
}

export function MergeThreadModal({
  current,
  others,
  busy,
  onClose,
  onMerge,
}: {
  current: ThreadListItem
  others: ThreadListItem[]
  busy: boolean
  onClose: () => void
  onMerge: (sourceId: string, targetId: string) => void
}) {
  const [targetId, setTargetId] = useState(others[0]?.id ?? '')
  const [direction, setDirection] = useState<'into-other' | 'into-current'>(
    'into-other'
  )
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  if (!mounted) return null

  const sourceId = direction === 'into-other' ? current.id : targetId
  const finalTargetId = direction === 'into-other' ? targetId : current.id

  return createPortal(
    <div
      role="dialog"
      aria-modal
      aria-label="Merge threads"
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
          maxWidth: 480,
          borderRadius: radii.sheet,
          ...glass.modal,
          padding: '22px 24px 20px',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <h2 style={modalTitle}>Merge threads</h2>
        <p style={modalHint}>
          All thoughts move into the target. The other thread is archived.
        </p>
        <FieldLabel>Other thread</FieldLabel>
        <select
          value={targetId}
          onChange={(e) => setTargetId(e.target.value)}
          style={selectStyle}
        >
          {others.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
            </option>
          ))}
        </select>
        <FieldLabel>Direction</FieldLabel>
        <label style={radioLabel}>
          <input
            type="radio"
            checked={direction === 'into-other'}
            onChange={() => setDirection('into-other')}
          />
          Merge “{truncate(current.title, 36)}” into the other
        </label>
        <label style={{ ...radioLabel, marginTop: 8 }}>
          <input
            type="radio"
            checked={direction === 'into-current'}
            onChange={() => setDirection('into-current')}
          />
          Merge the other into “{truncate(current.title, 36)}”
        </label>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 24 }}>
          <GhostButton onClick={onClose}>Cancel</GhostButton>
          <AccentButton
            onClick={() => {
              if (!busy && targetId) onMerge(sourceId, finalTargetId)
            }}
          >
            {busy ? 'Merging…' : 'Merge'}
          </AccentButton>
        </div>
      </div>
    </div>,
    document.body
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

const selectStyle: React.CSSProperties = {
  width: '100%',
  padding: '11px 14px',
  borderRadius: radii.md,
  border: `1px solid ${colors.borderStrong}`,
  background: 'rgba(0,0,0,0.25)',
  color: colors.foreground,
  fontFamily: 'Inter, sans-serif',
  fontSize: 13,
  marginBottom: 8,
}

const radioLabel: React.CSSProperties = {
  display: 'flex',
  gap: 8,
  alignItems: 'flex-start',
  fontFamily: 'Inter, sans-serif',
  fontSize: 13,
  color: colors.bodyAlt,
  cursor: 'pointer',
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ ...labelStyle, marginTop: 16, marginBottom: 8 }}>{children}</div>
  )
}

function ErrorText({ text }: { text: string }) {
  return (
    <p
      style={{
        margin: '12px 0 0',
        fontSize: 13,
        color: '#fecaca',
        fontFamily: 'Inter, sans-serif',
      }}
    >
      {text}
    </p>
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
        <p
          style={{
            margin: 0,
            fontFamily: 'Inter, sans-serif',
            fontSize: 14,
            color: colors.slateMuted,
          }}
        >
          {empty ? 'No unthreaded thoughts yet.' : 'No matches.'}
        </p>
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
