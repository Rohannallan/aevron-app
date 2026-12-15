'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { FormattedDate } from '@/components/ClientTime'

export type DeletedExplorationSession = {
  id: string
  entry_angle: string
  last_message_preview: string | null
  turn_count: number
  deleted_at: string
}

type Props = {
  sessions: DeletedExplorationSession[]
}

function label(session: DeletedExplorationSession): string {
  const preview = session.last_message_preview?.trim()
  if (preview) return preview
  return session.entry_angle.trim() || 'Exploration'
}

export default function DeletedSessionsSection({ sessions }: Props) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  if (sessions.length === 0) return null

  return (
    <section style={{ marginTop: 40, marginBottom: 8 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 12,
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <span
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            color: 'rgba(232, 232, 242, 0.5)',
          }}
        >
          Sessions
        </span>
        <span
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: 'rgba(232, 232, 242, 0.4)',
          }}
        >
          Restore to return them to Explorer.
        </span>
      </div>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          borderRadius: 14,
          border: '1px solid rgba(255,255,255,0.08)',
          background: 'rgba(255,255,255,0.02)',
          padding: 16,
        }}
      >
        {sessions.map((session) => (
          <div
            key={session.id}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ flex: '1 1 200px', minWidth: 0 }}>
              <p
                style={{
                  margin: 0,
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 14,
                  color: 'rgba(232,232,242,0.85)',
                  lineHeight: 1.4,
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                }}
              >
                {label(session)}
              </p>
              <p
                style={{
                  margin: '6px 0 0',
                  fontFamily: 'JetBrains Mono, monospace',
                  fontSize: 11,
                  color: 'rgba(232,232,242,0.35)',
                }}
              >
                Deleted{' '}
                <FormattedDate date={session.deleted_at} preset="session" />
                {session.turn_count > 0
                  ? ` · ${session.turn_count} exchange${session.turn_count === 1 ? '' : 's'}`
                  : ''}
              </p>
            </div>
            <button
              type="button"
              className="btn-press"
              disabled={pending}
              onClick={() => {
                startTransition(async () => {
                  const res = await fetch('/api/exploration/sessions/restore', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ session_ids: [session.id] }),
                  })
                  if (res.ok) router.refresh()
                })
              }}
              style={{
                flexShrink: 0,
                padding: '8px 16px',
                borderRadius: 10,
                border: '1px solid rgba(139,92,246,0.45)',
                background: 'rgba(139,92,246,0.12)',
                color: '#c4b5fd',
                cursor: pending ? 'wait' : 'pointer',
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
              }}
            >
              Restore
            </button>
            <button type="button" disabled={pending} onClick={() => {
              if (!window.confirm('Permanently delete this transcript and its history? This cannot be undone. Saved ideas and resolved graph links remain, with source quotes removed.')) return
              startTransition(async () => {
                const res = await fetch('/api/exploration/sessions/permanent-delete', {
                  method: 'POST', headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ session_ids: [session.id], confirmation: 'DELETE PERMANENTLY' }),
                })
                if (res.ok) router.refresh()
                else window.alert('Permanent deletion failed. Please try again.')
              })
            }}>Delete permanently</button>
          </div>
        ))}
      </div>
    </section>
  )
}
