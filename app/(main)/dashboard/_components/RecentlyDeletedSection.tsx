'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { restoreIdea } from '@/app/actions/idea-lifecycle'
import { PENDING_DELETE_GRACE_DAYS } from '@/lib/ideas/lifecycle'
import { FormattedDate } from '@/components/ClientTime'
import type { PendingDeleteIdea } from './types'

type Props = {
  ideas: PendingDeleteIdea[]
}

export default function RecentlyDeletedSection({ ideas }: Props) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  if (ideas.length === 0) return null

  return (
    <section style={{ marginBottom: 8 }}>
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
          Recently deleted
        </span>
        <span
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: 'rgba(232, 232, 242, 0.4)',
          }}
        >
          Restore within {PENDING_DELETE_GRACE_DAYS} days — then removal is permanent.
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
        {ideas.map(idea => (
          <div
            key={idea.id}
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
                {idea.raw_content}
              </p>
              <p
                style={{
                  margin: '6px 0 0',
                  fontFamily: 'JetBrains Mono, monospace',
                  fontSize: 11,
                  color: 'rgba(232,232,242,0.35)',
                }}
              >
                Purge after{' '}
                <FormattedDate date={idea.deletion_scheduled_at} preset="purge" />
              </p>
            </div>
            <button
              type="button"
              className="btn-press"
              disabled={pending}
              onClick={() => {
                startTransition(async () => {
                  const r = await restoreIdea(idea.id)
                  if (r.ok) router.refresh()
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
          </div>
        ))}
      </div>
    </section>
  )
}
