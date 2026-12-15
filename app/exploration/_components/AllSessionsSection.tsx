'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { colors, exploration, mind, radii } from '@/lib/design-tokens'
import type { RecentExplorationSession } from '@/lib/data/fetch-recent-exploration-sessions'
import { isMetaSessionPrompt } from '@/lib/exploration/work-items'
import DeleteSessionsDialog from './DeleteSessionsDialog'

function timeAgo(date: string): string {
  const diff = Date.now() - new Date(date).getTime()
  const hours = Math.floor(diff / 3600000)
  const days = Math.floor(diff / 86400000)
  if (days > 0) return `${days}d ago`
  if (hours > 0) return `${hours}h ago`
  return 'Just now'
}

function sessionLabel(session: RecentExplorationSession): string {
  const preview = session.last_message_preview?.trim()
  if (preview && !isMetaSessionPrompt(preview)) return preview
  const angle = session.entry_angle.trim()
  if (angle && !isMetaSessionPrompt(angle)) return angle
  if (preview) return preview
  return angle || 'Exploration'
}

function statusLabel(status: string, turnCount: number): string {
  if (status === 'active') {
    return turnCount === 0 ? 'Started' : 'In progress'
  }
  if (status === 'completed') return 'Completed'
  if (status === 'ending') return 'Ending'
  if (status === 'abandoned') return 'Abandoned'
  return status
}

type Props = {
  sessions: RecentExplorationSession[]
}

/** Secondary archive of every session — collapsed by default under work-object cards. */
export default function AllSessionsSection({ sessions: initialSessions }: Props) {
  const router = useRouter()
  const [expanded, setExpanded] = useState(false)
  const [sessions, setSessions] = useState(initialSessions)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [confirmOpen, setConfirmOpen] = useState(false)

  useEffect(() => {
    setSessions(initialSessions)
  }, [initialSessions])

  const allVisibleSelected = useMemo(
    () => sessions.length > 0 && sessions.every((s) => selected.has(s.id)),
    [sessions, selected]
  )

  if (!sessions.length) return null

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAll = () => {
    if (allVisibleSelected) {
      setSelected(new Set())
      return
    }
    setSelected(new Set(sessions.map((s) => s.id)))
  }

  return (
    <div style={{ marginBottom: 56 }}>
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        style={{
          display: 'flex',
          alignItems: 'center',
          width: '100%',
          marginBottom: expanded ? 20 : 0,
          padding: 0,
          border: 'none',
          background: 'transparent',
          cursor: 'pointer',
          textAlign: 'left',
        }}
      >
        <p
          style={{
            ...mind.label,
            margin: 0,
            fontSize: 11,
            letterSpacing: '0.12em',
          }}
        >
          All sessions
        </p>
        <span
          style={{
            marginLeft: 10,
            fontSize: 11,
            color: colors.foregroundSubtle,
            fontFamily: exploration.fontFamily,
          }}
        >
          {sessions.length} · {expanded ? 'Hide' : 'Show'}
        </span>
        <div
          style={{
            height: 0.5,
            background: 'rgba(255,255,255,0.06)',
            flex: 1,
            marginLeft: 16,
          }}
        />
      </button>

      {expanded && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              marginBottom: 4,
              flexWrap: 'wrap',
            }}
          >
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 12,
                color: colors.foregroundMuted,
                fontFamily: exploration.fontFamily,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleAll}
                style={{ accentColor: colors.accentLight }}
              />
              Select all
            </label>
            {selected.size > 0 && (
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                style={{
                  padding: '6px 14px',
                  borderRadius: radii.full,
                  border: '1px solid rgba(248,113,113,0.35)',
                  background: 'rgba(248,113,113,0.12)',
                  color: '#fecaca',
                  fontSize: 12,
                  fontFamily: exploration.fontFamily,
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                Delete selected ({selected.size})
              </button>
            )}
          </div>

          {sessions.map((session) => {
            const isSelected = selected.has(session.id)
            return (
              <div
                key={session.id}
                style={{
                  ...mind.floatGlass,
                  borderRadius: radii.lg,
                  padding: '14px 18px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  border: isSelected
                    ? `1px solid ${mind.glow(0.35)}`
                    : (mind.floatGlass.border as string),
                }}
              >
                <input
                  type="checkbox"
                  checked={isSelected}
                  onChange={() => toggleOne(session.id)}
                  aria-label={`Select session ${sessionLabel(session)}`}
                  style={{ accentColor: colors.accentLight, flexShrink: 0 }}
                  onClick={(e) => e.stopPropagation()}
                />
                <button
                  type="button"
                  onClick={() => router.push(`/exploration/${session.id}`)}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 16,
                    textAlign: 'left',
                    cursor: 'pointer',
                    border: 'none',
                    background: 'transparent',
                    padding: 0,
                  }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <p
                      style={{
                        fontSize: 14,
                        fontWeight: 500,
                        color: colors.foreground,
                        margin: 0,
                        lineHeight: 1.45,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {sessionLabel(session)}
                    </p>
                    {session.turn_count > 0 && (
                      <p
                        style={{
                          fontSize: 12,
                          color: colors.foregroundMuted,
                          margin: '4px 0 0',
                        }}
                      >
                        {session.turn_count} exchange
                        {session.turn_count === 1 ? '' : 's'}
                      </p>
                    )}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-end',
                      gap: 4,
                      flexShrink: 0,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 11,
                        color: colors.foregroundSubtle,
                        fontFamily: exploration.fontFamily,
                      }}
                    >
                      {timeAgo(session.updated_at)}
                    </span>
                    <span
                      style={{
                        fontSize: 10,
                        letterSpacing: '0.06em',
                        textTransform: 'uppercase',
                        color: colors.accentMuted,
                      }}
                    >
                      {statusLabel(session.status, session.turn_count)}
                    </span>
                  </div>
                </button>
              </div>
            )
          })}
        </div>
      )}

      {confirmOpen && (
        <DeleteSessionsDialog
          sessionIds={[...selected]}
          onClose={() => setConfirmOpen(false)}
          onDeleted={(ids) => {
            const gone = new Set(ids)
            setSessions((prev) => prev.filter((s) => !gone.has(s.id)))
            setSelected(new Set())
            router.refresh()
          }}
        />
      )}
    </div>
  )
}
