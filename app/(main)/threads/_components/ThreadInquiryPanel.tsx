'use client'

import { useMemo } from 'react'
import { colors } from '@/lib/design-tokens'
import type {
  ThreadEntailedClaimView,
  ThreadSubproblemView,
  ThreadWorkingConjectureView,
} from '@/lib/threads/types'
import { labelStyle } from './thread-home-shared'
import ThreadEntailedCCard, {
  ThreadWorkingConjecturesSection,
} from './ThreadEntailedCCard'
import ThreadWorkingQuestionEditor from './ThreadWorkingQuestionEditor'

type TimelineRef = {
  idea_id: string
  position: number
}

type Props = {
  workingQuestion: string | null
  workingQuestionSourceIdeaId: string | null
  workingQuestionEditedAt: string | null
  pendingEntailedClaims: ThreadEntailedClaimView[]
  workingConjectures: ThreadWorkingConjectureView[]
  pinnedConjectureId: string | null
  timeline: TimelineRef[]
  captureCount: number
  busy: boolean
  onSaveWorkingQuestion: (text: string) => Promise<void>
  onEntailedVerdict: (
    entailedClaimId: string,
    verdict: 'keep' | 'kill'
  ) => Promise<void>
  onPinConjecture: (conjectureId: string) => Promise<void>
  onUnpinConjecture: () => Promise<void>
  subproblems: ThreadSubproblemView[]
  onCloseSubproblem: (subproblemId: string) => Promise<void>
}

function SubproblemsSection({
  subproblems,
  capturePositionByIdeaId,
  busy,
  onCloseSubproblem,
}: {
  subproblems: ThreadSubproblemView[]
  capturePositionByIdeaId: Map<string, number>
  busy: boolean
  onCloseSubproblem: (subproblemId: string) => Promise<void>
}) {
  return (
    <section>
      <div style={{ ...labelStyle, marginBottom: 10 }}>Open subproblems</div>
      {subproblems.length === 0 ? (
        <p
          style={{
            margin: 0,
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            lineHeight: 1.5,
            color: colors.slateMuted,
          }}
        >
          Question-shaped captures and open gaps will surface here.
        </p>
      ) : (
        <ul
          style={{
            margin: 0,
            padding: 0,
            listStyle: 'none',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          {subproblems.map((item) => {
            const captureLabel = item.capture_ids
              .map((id) => capturePositionByIdeaId.get(id))
              .filter((pos): pos is number => pos != null)
              .map((pos) => `capture ${pos}`)
              .join(', ')
            return (
              <li
                key={item.id}
                style={{
                  padding: '12px 14px',
                  borderRadius: 8,
                  border: `1px solid ${colors.borderFaint}`,
                  background: 'rgba(255,255,255,0.02)',
                }}
              >
                <p
                  style={{
                    margin: 0,
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                    lineHeight: 1.5,
                    color: colors.bodyAlt,
                  }}
                >
                  {item.text}
                </p>
                {captureLabel && (
                  <p
                    style={{
                      margin: '8px 0 0',
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 11,
                      color: colors.slateMuted,
                    }}
                  >
                    Linked: {captureLabel}
                  </p>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onCloseSubproblem(item.id)}
                  style={{
                    marginTop: 10,
                    height: 28,
                    padding: '0 10px',
                    borderRadius: 6,
                    border: `1px solid ${colors.border}`,
                    background: 'transparent',
                    color: colors.slate,
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 11,
                    cursor: busy ? 'not-allowed' : 'pointer',
                    opacity: busy ? 0.5 : 1,
                  }}
                >
                  Mark closed
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

export default function ThreadInquiryPanel({
  workingQuestion,
  workingQuestionSourceIdeaId,
  workingQuestionEditedAt,
  pendingEntailedClaims,
  workingConjectures,
  pinnedConjectureId,
  timeline,
  captureCount,
  busy,
  onSaveWorkingQuestion,
  onEntailedVerdict,
  onPinConjecture,
  onUnpinConjecture,
  subproblems,
  onCloseSubproblem,
}: Props) {
  const capturePositionByIdeaId = useMemo(
    () => new Map(timeline.map((item) => [item.idea_id, item.position])),
    [timeline]
  )

  const pendingEmptyCopy =
    captureCount < 2
      ? 'Add another capture to this arc before proposed thoughts can appear.'
      : 'No proposed thoughts yet — add another capture or wait for a typed connection between evidence.'

  return (
    <div
      style={{
        marginTop: 22,
        paddingTop: 22,
        borderTop: `1px solid ${colors.border}`,
        display: 'flex',
        flexDirection: 'column',
        gap: 22,
      }}
    >
      <ThreadWorkingQuestionEditor
        workingQuestion={workingQuestion}
        sourceIdeaId={workingQuestionSourceIdeaId}
        editedAt={workingQuestionEditedAt}
        capturePositionByIdeaId={capturePositionByIdeaId}
        busy={busy}
        onSave={onSaveWorkingQuestion}
      />

      <ThreadWorkingConjecturesSection
        conjectures={workingConjectures}
        pinnedConjectureId={pinnedConjectureId}
        capturePositionByIdeaId={capturePositionByIdeaId}
        busy={busy}
        onPin={onPinConjecture}
        onUnpin={onUnpinConjecture}
      />

      <section>
        <div style={{ ...labelStyle, marginBottom: 10 }}>Might follow</div>
        {pendingEntailedClaims.length === 0 ? (
          <p
            style={{
              margin: 0,
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              lineHeight: 1.5,
              color: colors.slateMuted,
            }}
          >
            {pendingEmptyCopy}
          </p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {pendingEntailedClaims.map((claim) => (
              <ThreadEntailedCCard
                key={claim.id}
                claim={claim}
                capturePositionByIdeaId={capturePositionByIdeaId}
                busy={busy}
                onVerdict={onEntailedVerdict}
              />
            ))}
          </div>
        )}
      </section>

      <SubproblemsSection
        subproblems={subproblems}
        capturePositionByIdeaId={capturePositionByIdeaId}
        busy={busy}
        onCloseSubproblem={onCloseSubproblem}
      />
    </div>
  )
}
