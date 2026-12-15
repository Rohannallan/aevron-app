'use client'

import { useState, useTransition } from 'react'
import { glass } from '@/lib/design-tokens'

type Props = {
  sessionIds: string[]
  onClose: () => void
  onDeleted: (ids: string[]) => void
}

export default function DeleteSessionsDialog({ sessionIds, onClose, onDeleted }: Props) {
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const count = sessionIds.length

  if (count === 0) return null

  const handleConfirm = () => {
    setError(null)
    startTransition(async () => {
      const res = await fetch('/api/exploration/sessions/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_ids: sessionIds }),
      })
      const json = (await res.json().catch(() => null)) as
        | { ok?: boolean; error?: string; deleted_count?: number }
        | null
      if (!res.ok || !json?.ok) {
        setError(json?.error ?? 'Could not delete sessions.')
        return
      }
      onDeleted(sessionIds)
      onClose()
    })
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-sessions-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        ...glass.overlay,
        background: 'rgba(0,0,0,0.65)',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(440px, 100%)',
          borderRadius: 16,
          padding: 28,
          ...glass.modal,
          boxShadow: '0 24px 80px rgba(0,0,0,0.5)',
        }}
      >
        <h2
          id="delete-sessions-title"
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 18,
            fontWeight: 600,
            color: '#f4f4f8',
            margin: '0 0 12px',
          }}
        >
          Delete {count === 1 ? 'this session' : `${count} sessions`}?
        </h2>
        <p
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 14,
            lineHeight: 1.6,
            color: 'rgba(232,232,242,0.75)',
            margin: '0 0 12px',
          }}
        >
          Sessions move to Deleted and can be restored from there. Transcripts stay recoverable.
        </p>
        <p
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            lineHeight: 1.55,
            color: 'rgba(232,232,242,0.5)',
            margin: '0 0 20px',
          }}
        >
          Graph captures and thread memberships created from these sessions are not removed.
        </p>
        {error && (
          <p
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              color: 'rgba(248,113,113,0.9)',
              margin: '0 0 16px',
            }}
          >
            {error}
          </p>
        )}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn-press"
            onClick={onClose}
            disabled={pending}
            style={{
              padding: '10px 18px',
              borderRadius: 10,
              border: '1px solid rgba(255,255,255,0.12)',
              background: 'transparent',
              color: 'rgba(232,232,242,0.85)',
              cursor: pending ? 'wait' : 'pointer',
              fontFamily: 'Inter, sans-serif',
              fontSize: 14,
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn-press"
            onClick={handleConfirm}
            disabled={pending}
            style={{
              padding: '10px 18px',
              borderRadius: 10,
              border: 'none',
              background: 'rgba(248,113,113,0.18)',
              color: '#fecaca',
              cursor: pending ? 'wait' : 'pointer',
              fontFamily: 'Inter, sans-serif',
              fontSize: 14,
            }}
          >
            {pending ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  )
}
