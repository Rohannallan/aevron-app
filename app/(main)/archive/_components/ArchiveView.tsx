'use client'

import { RelativeTime } from '@/components/ClientTime'
import { glass } from '@/lib/design-tokens'

import { useCallback, useState } from 'react'

export type ArchivedIdea = {
  id: string
  raw_content: string
  themes: string[] | null
  status: string
  created_at: string
  updated_at: string
}

function truncateContent(text: string, maxLen = 120): string {
  if (text.length <= maxLen) return text
  return `${text.slice(0, maxLen)}…`
}

function DormantIdeaCard({
  idea,
  restoring,
  restoreError,
  onRestore,
}: {
  idea: ArchivedIdea
  restoring: boolean
  restoreError: string | null
  onRestore: (id: string) => void
}) {
  const tags = idea.themes ?? []
  const shownTags = tags.slice(0, 3)
  const extraTags = tags.length - 3

  return (
    <article
      style={{
        ...glass.subtle,
        borderRadius: 12,
        padding: 20,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
      }}
    >
      <p
        style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 14,
          fontWeight: 500,
          color: 'rgba(232, 232, 242, 0.82)',
          margin: 0,
          lineHeight: 1.5,
        }}
      >
        {truncateContent(idea.raw_content)}
      </p>

      {shownTags.length > 0 && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 6,
            marginTop: 10,
          }}
        >
          {shownTags.map(tag => (
            <span
              key={tag}
              style={{
                background: 'rgba(139, 92, 246, 0.07)',
                border: '1px solid rgba(139, 92, 246, 0.12)',
                borderRadius: 999,
                padding: '2px 8px',
                fontFamily: 'Inter, sans-serif',
                fontSize: 10,
                color: 'rgba(167, 139, 250, 0.65)',
              }}
            >
              {tag}
            </span>
          ))}
          {extraTags > 0 && (
            <span
              style={{
                background: 'rgba(139, 92, 246, 0.07)',
                border: '1px solid rgba(139, 92, 246, 0.12)',
                borderRadius: 999,
                padding: '2px 8px',
                fontFamily: 'Inter, sans-serif',
                fontSize: 10,
                color: 'rgba(167, 139, 250, 0.65)',
              }}
            >
              +{extraTags}
            </span>
          )}
        </div>
      )}

      <p
        style={{
          margin: '12px 0 0',
          fontFamily: 'Inter, sans-serif',
          fontSize: 12,
          lineHeight: 1.45,
          color: 'rgba(232, 232, 242, 0.38)',
        }}
      >
        Faded from your brain — no active links on the map
      </p>

      <div
        style={{
          display: 'flex',
          alignItems: 'flex-end',
          justifyContent: 'space-between',
          marginTop: 'auto',
          paddingTop: 16,
          gap: 12,
        }}
      >
        <span
          style={{
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 11,
            color: 'rgba(232, 232, 242, 0.42)',
          }}
        >
          <RelativeTime date={idea.created_at} />
        </span>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
          <button
            type="button"
            className="btn-press"
            disabled={restoring}
            onClick={() => onRestore(idea.id)}
            style={{
              height: 32,
              padding: '0 14px',
              borderRadius: 8,
              border: '1px solid rgba(255, 255, 255, 0.12)',
              background: 'rgba(255, 255, 255, 0.04)',
              color: restoring ? 'rgba(232, 232, 242, 0.35)' : 'rgba(232, 232, 242, 0.72)',
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
              fontWeight: 500,
              cursor: restoring ? 'not-allowed' : 'pointer',
              transition: 'background 150ms, color 150ms, border-color 150ms',
            }}
            onMouseEnter={e => {
              if (restoring) return
              e.currentTarget.style.background = 'rgba(255, 255, 255, 0.07)'
              e.currentTarget.style.color = 'rgba(232, 232, 242, 0.9)'
            }}
            onMouseLeave={e => {
              if (restoring) return
              e.currentTarget.style.background = 'rgba(255, 255, 255, 0.04)'
              e.currentTarget.style.color = 'rgba(232, 232, 242, 0.72)'
            }}
          >
            {restoring ? 'Restoring…' : 'Restore'}
          </button>
          {restoreError && (
            <span
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 11,
                color: '#f87171',
                maxWidth: 180,
                textAlign: 'right',
              }}
            >
              {restoreError}
            </span>
          )}
        </div>
      </div>
    </article>
  )
}

type ArchiveViewProps = {
  ideas: ArchivedIdea[]
  listError: string | null
  onDataStale?: () => void
}

export default function ArchiveView({ ideas, listError, onDataStale }: ArchiveViewProps) {
  const [restoringId, setRestoringId] = useState<string | null>(null)
  const [restoreErrors, setRestoreErrors] = useState<Record<string, string>>({})

  const handleRestore = useCallback(
    async (id: string) => {
      setRestoringId(id)
      setRestoreErrors(prev => {
        const next = { ...prev }
        delete next[id]
        return next
      })

      try {
        const res = await fetch(`/api/ideas/${id}/restore`, { method: 'POST' })
        const body = await res.json().catch(() => ({}))

        if (!res.ok || body.ok !== true) {
          setRestoreErrors(prev => ({
            ...prev,
            [id]:
              typeof body.error === 'string'
                ? body.error
                : 'Could not restore this thought.',
          }))
          return
        }

        onDataStale?.()
      } catch {
        setRestoreErrors(prev => ({
          ...prev,
          [id]: 'Could not restore this thought.',
        }))
      } finally {
        setRestoringId(null)
      }
    },
    [onDataStale]
  )

  return (
    <>
      <header style={{ marginBottom: 28 }}>
        <h1
          style={{
            margin: 0,
            fontFamily: 'Inter, sans-serif',
            fontSize: 24,
            fontWeight: 600,
            color: '#e8e8f2',
            display: 'flex',
            alignItems: 'baseline',
            gap: 8,
          }}
        >
          Dormant Thoughts
          {!listError && (
            <span
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 16,
                fontWeight: 500,
                color: 'rgba(232, 232, 242, 0.45)',
              }}
            >
              ({ideas.length})
            </span>
          )}
        </h1>
        <p
          style={{
            margin: '10px 0 0',
            maxWidth: 560,
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            lineHeight: 1.5,
            color: 'rgba(232, 232, 242, 0.45)',
          }}
        >
          Restoring returns a thought to All Thoughts. Aevron reconnects it on the next scheduled
          sweep, not immediately.
        </p>
      </header>

      {listError && (
        <p
          style={{
            margin: 0,
            fontFamily: 'Inter, sans-serif',
            fontSize: 14,
            color: '#f87171',
          }}
        >
          {listError}
        </p>
      )}

      {!listError && ideas.length === 0 && (
        <div
          style={{
            minHeight: 'calc(100vh - 220px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '48px 24px',
          }}
        >
          <p
            style={{
              margin: 0,
              fontFamily: 'Inter, sans-serif',
              fontSize: 15,
              lineHeight: 1.6,
              color: 'rgba(232, 232, 242, 0.55)',
              textAlign: 'center',
            }}
          >
            All your thoughts are active. Nothing has faded yet.
          </p>
        </div>
      )}

      {!listError && ideas.length > 0 && (
        <div className="ideas-grid" style={{ display: 'grid', gap: 16 }}>
          {ideas.map(idea => (
            <DormantIdeaCard
              key={idea.id}
              idea={idea}
              restoring={restoringId === idea.id}
              restoreError={restoreErrors[idea.id] ?? null}
              onRestore={handleRestore}
            />
          ))}
        </div>
      )}

      <style>{`
        .ideas-grid { grid-template-columns: repeat(3, 1fr); }
        @media (max-width: 1200px) {
          .ideas-grid { grid-template-columns: repeat(2, 1fr); }
        }
        @media (max-width: 767px) {
          .ideas-grid { grid-template-columns: 1fr; }
        }
      `}</style>
    </>
  )
}
