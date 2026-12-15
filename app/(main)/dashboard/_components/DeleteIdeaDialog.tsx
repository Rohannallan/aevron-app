'use client'

import { glass } from '@/lib/design-tokens'

import { useState, useTransition, useEffect } from 'react'
import { PENDING_DELETE_GRACE_DAYS } from '@/lib/ideas/lifecycle'
import { scheduleIdeaDeletion, type DeletionImpact } from '@/app/actions/idea-lifecycle'
import type { IdeaData } from './types'

type Props = {
  idea: IdeaData | null
  impact: DeletionImpact | null
  onClose: () => void
  onScheduled: (ideaId: string) => void
}

export default function DeleteIdeaDialog({ idea, impact, onClose, onScheduled }: Props) {
  const [step, setStep] = useState<1 | 2>(1)
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  useEffect(() => {
    setStep(1)
    setConfirmed(false)
    setError(null)
  }, [idea?.id])

  if (!idea) return null

  const resetAndClose = () => {
    setStep(1)
    setConfirmed(false)
    setError(null)
    onClose()
  }

  const graphImpactSection =
    impact && impact.connectionStrength !== 'none' ? (
      <div
        style={{
          marginBottom: 16,
          padding: 14,
          borderRadius: 10,
          background: 'rgba(255,255,255,0.04)',
          border: '1px solid rgba(255,255,255,0.06)',
        }}
      >
        <p
          style={{
            fontFamily: 'JetBrains Mono, monospace',
            fontSize: 11,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: 'rgba(232,232,242,0.45)',
            margin: '0 0 8px',
          }}
        >
          Impact on your graph
        </p>
        <ul
          style={{
            margin: 0,
            paddingLeft: 18,
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            color: 'rgba(232,232,242,0.85)',
            lineHeight: 1.6,
          }}
        >
          <li>
            {impact.edgeCount} connection{impact.edgeCount === 1 ? '' : 's'} will disappear from your
            live graph until you restore.
          </li>
          <li>
            {impact.neighborCount} other thought{impact.neighborCount === 1 ? '' : 's'} will lose this
            link (their data stays).
          </li>
        </ul>
        {impact.neighborPreview.length > 0 && (
          <ul
            style={{
              margin: '10px 0 0',
              paddingLeft: 18,
              fontSize: 12,
              color: 'rgba(232,232,242,0.55)',
            }}
          >
            {impact.neighborPreview.map(n => (
              <li key={n.id} style={{ marginBottom: 4 }}>
                {n.raw_content}
              </li>
            ))}
          </ul>
        )}
      </div>
    ) : null

  const step1Actions = (
    <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
      <button
        type="button"
        className="btn-press"
        onClick={resetAndClose}
        style={{
          padding: '10px 18px',
          borderRadius: 10,
          border: '1px solid rgba(255,255,255,0.12)',
          background: 'transparent',
          color: 'rgba(232,232,242,0.85)',
          cursor: 'pointer',
          fontFamily: 'Inter, sans-serif',
          fontSize: 14,
        }}
      >
        Cancel
      </button>
      <button
        type="button"
        className="btn-press"
        onClick={() => setStep(2)}
        disabled={!impact}
        style={{
          padding: '10px 18px',
          borderRadius: 10,
          border: 'none',
          background: impact ? 'rgba(232,232,242,0.12)' : 'rgba(232,232,242,0.06)',
          color: '#f4f4f8',
          cursor: impact ? 'pointer' : 'not-allowed',
          fontFamily: 'Inter, sans-serif',
          fontSize: 14,
        }}
      >
        Continue to delete
      </button>
    </div>
  )

  const handleDelete = () => {
    setError(null)
    startTransition(async () => {
      const res = await scheduleIdeaDeletion(idea.id)
      if (!res.ok) {
        setError(res.error)
        return
      }
      onScheduled(idea.id)
      resetAndClose()
    })
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-idea-title"
      onClick={e => {
        if (e.target === e.currentTarget) resetAndClose()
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
        className="purple-scroll"
        onClick={e => e.stopPropagation()}
        style={{
          width: 'min(440px, 100%)',
          maxHeight: 'min(90vh, 640px)',
          overflow: 'auto',
          borderRadius: 16,
          padding: 28,
          ...glass.modal,
          boxShadow: '0 24px 80px rgba(0,0,0,0.5)',
        }}
      >
        {step === 1 ? (
          <>
            {!impact ? (
              <>
                <h2
                  id="delete-idea-title"
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 18,
                    fontWeight: 600,
                    color: '#f4f4f8',
                    margin: '0 0 12px',
                  }}
                >
                  Delete this thought?
                </h2>
                <p
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 14,
                    lineHeight: 1.6,
                    color: 'rgba(232,232,242,0.55)',
                    margin: '0 0 20px',
                  }}
                >
                  Checking how this thought connects in your brain…
                </p>
                {step1Actions}
              </>
            ) : impact.connectionStrength === 'none' ? (
              <>
                <h2
                  id="delete-idea-title"
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 18,
                    fontWeight: 600,
                    color: '#f4f4f8',
                    margin: '0 0 12px',
                  }}
                >
                  Delete this thought?
                </h2>
                <p
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 14,
                    lineHeight: 1.6,
                    color: 'rgba(232,232,242,0.75)',
                    margin: '0 0 20px',
                  }}
                >
                  This thought hasn&apos;t connected with anything in your brain yet. Deleting it
                  removes it permanently after 7 days. You can restore it from Recently Deleted until
                  then.
                </p>
                {step1Actions}
              </>
            ) : impact.connectionStrength === 'weak' ? (
              <>
                <h2
                  id="delete-idea-title"
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 18,
                    fontWeight: 600,
                    color: '#f4f4f8',
                    margin: '0 0 12px',
                  }}
                >
                  Delete this thought?
                </h2>
                <p
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 14,
                    lineHeight: 1.6,
                    color: 'rgba(232,232,242,0.75)',
                    margin: '0 0 16px',
                  }}
                >
                  This thought has weak connections in your brain. Thoughts like this naturally fade
                  from your graph over time — AEVRON will handle it automatically. You may not need to
                  delete this.
                </p>
                {graphImpactSection}
                {step1Actions}
              </>
            ) : (
              <>
                <h2
                  id="delete-idea-title"
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 18,
                    fontWeight: 600,
                    color: '#f4f4f8',
                    margin: '0 0 12px',
                  }}
                >
                  Are you sure?
                </h2>
                <p
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 14,
                    lineHeight: 1.6,
                    color: 'rgba(232,232,242,0.75)',
                    margin: '0 0 16px',
                  }}
                >
                  This thought has strong connections and is actively shaping how your other thoughts
                  relate to each other. Deleting it will remove those relationships permanently after
                  7 days. AEVRON cannot recover the connection intelligence once it is purged.
                </p>
                {graphImpactSection}
                {step1Actions}
              </>
            )}
          </>
        ) : (
          <>
            <h2
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 18,
                fontWeight: 600,
                color: '#fca5a5',
                margin: '0 0 12px',
              }}
            >
              Last step — confirm delete
            </h2>
            <p
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 14,
                lineHeight: 1.6,
                color: 'rgba(232,232,242,0.75)',
                margin: '0 0 16px',
              }}
            >
              After {PENDING_DELETE_GRACE_DAYS} days this thought and its graph edges are removed for
              good. Until then you can restore it from &ldquo;Recently deleted&rdquo; on the
              dashboard.
            </p>
            <label
              style={{
                display: 'flex',
                gap: 10,
                alignItems: 'flex-start',
                marginBottom: 20,
                cursor: 'pointer',
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
                color: 'rgba(232,232,242,0.9)',
              }}
            >
              <input
                type="checkbox"
                checked={confirmed}
                onChange={e => setConfirmed(e.target.checked)}
                style={{ marginTop: 3 }}
              />
              <span>
                {impact?.connectionStrength === 'strong'
                  ? 'I understand I am removing a thought that is actively connected to my brain. This cannot be undone after 7 days.'
                  : 'I understand this thought will leave my active brain, and agents will ignore it until I restore or until it is purged.'}
              </span>
            </label>
            {error && (
              <p style={{ color: '#fca5a5', fontSize: 13, margin: '0 0 12px' }}>{error}</p>
            )}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-press"
                onClick={() => {
                  setStep(1)
                  setError(null)
                }}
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
                Back
              </button>
              <button
                type="button"
                className="btn-press"
                onClick={handleDelete}
                disabled={!confirmed || pending}
                style={{
                  padding: '10px 18px',
                  borderRadius: 10,
                  border: 'none',
                  background: confirmed && !pending ? '#b91c1c' : 'rgba(185,28,28,0.35)',
                  color: '#fff',
                  cursor: confirmed && !pending ? 'pointer' : 'not-allowed',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 14,
                }}
              >
                {pending ? 'Deleting…' : 'Confirm delete'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
