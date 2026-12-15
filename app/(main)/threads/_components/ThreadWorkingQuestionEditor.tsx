'use client'

import { useEffect, useState, type CSSProperties } from 'react'
import { colors } from '@/lib/design-tokens'
import { labelStyle } from './thread-home-shared'

type Props = {
  workingQuestion: string | null
  sourceIdeaId: string | null
  editedAt: string | null
  capturePositionByIdeaId: Map<string, number>
  busy: boolean
  variant?: 'default' | 'card' | 'hero'
  onSave: (text: string) => Promise<void>
}

function provenanceCopy(
  editedAt: string | null,
  sourceIdeaId: string | null,
  capturePositionByIdeaId: Map<string, number>
): string {
  if (editedAt) return 'Edited by you'
  if (sourceIdeaId) {
    const pos = capturePositionByIdeaId.get(sourceIdeaId)
    if (pos != null) return `From capture ${pos} · user-owned`
  }
  return 'From your captures · user-owned'
}

export default function ThreadWorkingQuestionEditor({
  workingQuestion,
  sourceIdeaId,
  editedAt,
  capturePositionByIdeaId,
  busy,
  variant = 'default',
  onSave,
}: Props) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(workingQuestion ?? '')

  useEffect(() => {
    if (!editing) setDraft(workingQuestion ?? '')
  }, [workingQuestion, editing])

  async function handleSave() {
    const trimmed = draft.trim()
    if (!trimmed || busy) return
    await onSave(trimmed)
    setEditing(false)
  }

  const inCard = variant === 'card'
  const inHero = variant === 'hero'

  return (
    <section>
      {!inCard && !inHero && !editing ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 10,
          }}
        >
          <div style={labelStyle}>Working question</div>
          <button
            type="button"
            disabled={busy}
            onClick={() => setEditing(true)}
            style={editLinkStyle(busy)}
          >
            Edit
          </button>
        </div>
      ) : null}

      {editing ? (
        <div>
          <textarea
            value={draft}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
            rows={4}
            maxLength={500}
            placeholder="State the question you are pursuing in your own words…"
            style={{
              width: '100%',
              padding: '12px 14px',
              borderRadius: 8,
              border: `1px solid ${colors.borderStrong}`,
              background: 'rgba(255,255,255,0.03)',
              color: colors.foreground,
              fontFamily: 'Inter, sans-serif',
              fontSize: 14,
              lineHeight: 1.5,
              resize: 'vertical',
              minHeight: 96,
            }}
          />
          <div
            style={{
              marginTop: 10,
              display: 'flex',
              gap: 8,
              justifyContent: 'flex-end',
            }}
          >
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setDraft(workingQuestion ?? '')
                setEditing(false)
              }}
              style={{
                height: 32,
                padding: '0 12px',
                borderRadius: 6,
                border: `1px solid ${colors.border}`,
                background: 'transparent',
                color: colors.slate,
                fontFamily: 'Inter, sans-serif',
                fontSize: 12,
                cursor: busy ? 'not-allowed' : 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || !draft.trim()}
              onClick={() => void handleSave()}
              style={{
                height: 32,
                padding: '0 12px',
                borderRadius: 6,
                border: `1px solid rgba(${colors.accentRgb}, 0.35)`,
                background: `rgba(${colors.accentRgb}, 0.12)`,
                color: colors.accentMuted,
                fontFamily: 'Inter, sans-serif',
                fontSize: 12,
                cursor: busy || !draft.trim() ? 'not-allowed' : 'pointer',
                opacity: busy || !draft.trim() ? 0.5 : 1,
              }}
            >
              Save
            </button>
          </div>
        </div>
      ) : (
        <>
          <p
            style={{
              margin: 0,
              fontFamily: 'Inter, sans-serif',
              fontSize: inHero ? 26 : inCard ? 17 : 15,
              lineHeight: inHero ? 1.25 : inCard ? 1.45 : 1.55,
              fontWeight: inHero ? 600 : inCard ? 500 : 400,
              color: workingQuestion
                ? inHero
                  ? colors.hero
                  : colors.foreground
                : colors.slateMuted,
              letterSpacing: inHero ? '-0.03em' : inCard ? '-0.01em' : undefined,
            }}
          >
            {workingQuestion ??
              (inHero
                ? 'State the question you are pursuing — or confirm captures to seed one.'
                : 'Confirm captures to seed a working question — or edit to state it yourself.')}
          </p>
          <p
            style={{
              margin: inHero ? '12px 0 0' : '10px 0 0',
              fontFamily: 'Inter, sans-serif',
              fontSize: 11,
              color: colors.slateMuted,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <span>{provenanceCopy(editedAt, sourceIdeaId, capturePositionByIdeaId)}</span>
            {(inCard || inHero) && !editing ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setEditing(true)}
                style={editLinkStyle(busy)}
              >
                Edit
              </button>
            ) : null}
          </p>
        </>
      )}
    </section>
  )
}

function editLinkStyle(busy: boolean): React.CSSProperties {
  return {
    background: 'none',
    border: 'none',
    padding: 0,
    fontFamily: 'Inter, sans-serif',
    fontSize: 11,
    color: colors.slate,
    cursor: busy ? 'not-allowed' : 'pointer',
    opacity: busy ? 0.5 : 1,
    textDecoration: 'underline',
    textUnderlineOffset: 2,
  }
}
