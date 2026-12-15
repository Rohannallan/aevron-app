'use client'

import { useMemo, useState, type CSSProperties } from 'react'
import { accentAlpha, colors } from '@/lib/design-tokens'
import { inferCaptureRoleHeuristic } from '@/lib/threads/evidence-labels'
import type {
  CaptureRole,
  ThreadArcEdges,
  ThreadClosedItemView,
  ThreadEntailedClaimView,
  ThreadSubproblemView,
  ThreadWorkingConjectureView,
} from '@/lib/threads/types'
import { captureRoleLabel, labelStyle } from './thread-home-shared'
import ThreadConnectionStrip from './ThreadConnectionStrip'
import ThreadEntailedCCard, {
  ThreadWorkingConjecturesSection,
} from './ThreadEntailedCCard'
import {
  CardMuted,
  InquiryGridCard,
  inquiryGridStyle3,
  SectionSubhead,
} from './thread-detail-shared'

type TimelineRef = {
  idea_id: string
  position: number
  content: string
  capture_role?: CaptureRole | null
  literature_source?: string | null
  evidence_status?: 'candidate' | 'in' | 'out'
  evidence_reason?: string | null
  question_stance?: 'supports' | 'tests' | 'contradicts' | 'mentions' | null
  quote?: string | null
  source_idea_id?: string | null
}

type ActionItem = {
  id: string
  content: string
  is_done: boolean
  created_at: string
  completed_at: string | null
}

type Props = {
  pendingEntailedClaims: ThreadEntailedClaimView[]
  workingConjectures: ThreadWorkingConjectureView[]
  pinnedConjectureId: string | null
  subproblems: ThreadSubproblemView[]
  closedItems: ThreadClosedItemView[]
  timeline: TimelineRef[]
  captureCount: number
  arcEdges: ThreadArcEdges
  onFocusIdea: (ideaId: string) => void
  declared: boolean
  declareTargetDate: string
  onDeclareTargetDateChange: (value: string) => void
  onDeclare: () => void
  oneShotTargetDate: string
  onOneShotTargetDateChange: (value: string) => void
  onSetTargetDate: () => void
  hasTargetDate: boolean
  actionItems: ActionItem[]
  newActionContent: string
  onNewActionContentChange: (value: string) => void
  onAddActionItem: () => void
  onToggleActionItem: (item: ActionItem) => void
  busy: boolean
  onEntailedVerdict: (
    entailedClaimId: string,
    verdict: 'keep' | 'kill'
  ) => Promise<void>
  onPinConjecture: (conjectureId: string) => Promise<void>
  onUnpinConjecture: () => Promise<void>
  onCloseSubproblem: (subproblemId: string) => Promise<void>
  threadId?: string | null
  workingQuestion?: string | null
  onEvidenceChanged?: () => void
}

const EVIDENCE_ROLES: CaptureRole[] = [
  'literature',
  'support',
  'test',
  'fragment',
  'restates',
]

function evidenceRows(timeline: TimelineRef[]) {
  const priorTexts: string[] = []
  const items: Array<{
    ideaId: string
    role: CaptureRole
    label: string
    text: string
    source: string
    status: 'candidate' | 'in' | 'out'
    stance: 'supports' | 'tests' | 'contradicts' | 'mentions' | null
    quote: string | null
  }> = []

  for (const row of timeline) {
    const role =
      row.capture_role ??
      inferCaptureRoleHeuristic({
        captureText: row.content,
        priorCaptureTexts: priorTexts,
      })
    priorTexts.push(row.content)
    items.push({
      ideaId: row.idea_id,
      role,
      label: `${captureRoleLabel(role)} · Capture ${row.position}`,
      text: row.content,
      source: row.literature_source?.trim() || '',
      status: row.evidence_status ?? 'in',
      stance: row.question_stance ?? null,
      quote: row.quote ?? null,
    })
  }

  return [...items].sort((a, b) => {
    const ai = EVIDENCE_ROLES.indexOf(a.role)
    const bi = EVIDENCE_ROLES.indexOf(b.role)
    if (ai !== bi) return ai - bi
    return 0
  })
}

function downloadEvidenceCsv(title: string, rows: ReturnType<typeof evidenceRows>) {
  const header = ['role', 'source', 'text']
  const lines = [
    header.join(','),
    ...rows.map((row) =>
      [captureRoleLabel(row.role), row.source, row.text]
        .map((cell) => `"${cell.replace(/"/g, '""')}"`)
        .join(',')
    ),
  ]
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${title.slice(0, 40) || 'evidence'}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

export default function ThreadInquiryGrid(props: Props) {
  const [readingId, setReadingId] = useState<string | null>(null)
  const [passage, setPassage] = useState('')
  const [clipStance, setClipStance] = useState<'supports' | 'tests' | 'contradicts' | 'mentions'>('supports')
  const [sheetFilter, setSheetFilter] = useState<'all' | 'in' | 'out' | 'contradicts'>('all')
  const [showBrief, setShowBrief] = useState(false)
  const [rowBusy, setRowBusy] = useState(false)
  const capturePositionByIdeaId = useMemo(
    () => new Map(props.timeline.map((item) => [item.idea_id, item.position])),
    [props.timeline]
  )

  const evidenceItems = evidenceRows(props.timeline)
  const visibleEvidence = evidenceItems.filter((item) => {
    if (sheetFilter === 'in') return item.status === 'in'
    if (sheetFilter === 'out') return item.status === 'out'
    if (sheetFilter === 'contradicts') return item.stance === 'contradicts'
    return true
  })
  const reading = evidenceItems.find((item) => item.ideaId === readingId) ?? null

  async function patchEvidence(body: Record<string, unknown>) {
    if (!props.threadId || rowBusy) return
    setRowBusy(true)
    try {
      const res = await fetch(`/api/threads/${props.threadId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) return
      setPassage('')
      props.onEvidenceChanged?.()
    } finally {
      setRowBusy(false)
    }
  }
  const pendingEmptyCopy =
    props.captureCount < 2
      ? 'Add another capture before proposed thoughts can appear.'
      : 'No proposed thoughts yet — add captures or wait for typed connections.'

  const hasConnections =
    props.arcEdges.connections.length > 0 ||
    props.arcEdges.contradictions.length > 0

  return (
    <div className="threads-inquiry-grid" style={inquiryGridStyle3}>
      <InquiryGridCard
        title="What we know"
        headerAction={
          evidenceItems.length ? (
            <span style={{ display: 'flex', gap: 12 }}>
              <select
                value={sheetFilter}
                onChange={(event) => setSheetFilter(event.target.value as typeof sheetFilter)}
                style={{ background: 'transparent', color: colors.hero, border: 'none', fontSize: 12 }}
              >
                <option value="all">All rows</option>
                <option value="in">In</option>
                <option value="out">Out</option>
                <option value="contradicts">Contradicts the question</option>
              </select>
              <button
                type="button"
                onClick={() => downloadEvidenceCsv('what-we-know', evidenceItems)}
                style={{ border: 'none', background: 'transparent', color: colors.hero, fontFamily: 'Inter, sans-serif', fontSize: 12, cursor: 'pointer', padding: 0 }}
              >
                Export CSV
              </button>
            </span>
          ) : null
        }
      >
        {visibleEvidence.length ? (
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 14 }}>
            {visibleEvidence.map((item) => (
              <li key={item.ideaId} data-evidence-idea={item.ideaId}>
                <div style={{ ...labelStyle, marginBottom: 6 }}>
                  {item.label}
                  {item.status !== 'in' ? ` · ${item.status}` : ''}
                  {item.stance ? ` · ${item.stance}` : ''}
                </div>
                {item.source ? (
                  <p style={{ margin: '0 0 6px', fontSize: 12, color: colors.slateMuted }}>{item.source}</p>
                ) : null}
                <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55, color: colors.foreground, whiteSpace: 'pre-wrap' }}>
                  {item.role === 'literature' ? item.text.slice(0, 280) : item.text}
                </p>
                {props.threadId && item.role === 'literature' && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                    <button type="button" style={quietButton} onClick={() => setReadingId(readingId === item.ideaId ? null : item.ideaId)}>
                      {readingId === item.ideaId ? 'Close' : 'Read'}
                    </button>
                    <button type="button" style={quietButton} disabled={rowBusy} onClick={() => void patchEvidence({ action: 'set_evidence_status', ideaId: item.ideaId, evidenceStatus: 'in' })}>In</button>
                    <button type="button" style={quietButton} disabled={rowBusy} onClick={() => void patchEvidence({ action: 'set_evidence_status', ideaId: item.ideaId, evidenceStatus: 'out', evidenceReason: 'Not evidence for this question' })}>Out</button>
                  </div>
                )}
                {props.threadId && item.role !== 'literature' && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                    {(['supports', 'tests', 'contradicts', 'mentions'] as const).map((stance) => (
                      <button key={stance} type="button" style={quietButton} disabled={rowBusy} onClick={() => void patchEvidence({ action: 'set_question_stance', ideaId: item.ideaId, stance })}>
                        {stance}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <CardMuted>
            Support, literature, and test captures will summarize here as you add
            evidence.
          </CardMuted>
        )}
      </InquiryGridCard>
      {reading && props.threadId && (
        <section style={{ gridColumn: '1 / -1' }}>
          <p style={{ ...labelStyle, marginBottom: 8 }}>Read · {reading.source || 'Document'}</p>
          <div
            onMouseUp={() => {
              const selected = window.getSelection()?.toString().trim() ?? ''
              if (selected.length >= 8) setPassage(selected)
            }}
            style={{ maxHeight: 280, overflow: 'auto', whiteSpace: 'pre-wrap', fontSize: 14, lineHeight: 1.55, color: colors.foreground, padding: 12, border: `1px solid ${colors.border}`, borderRadius: 8 }}
          >
            {reading.text}
          </div>
          {passage && (
            <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: colors.slateMuted, flex: '1 1 200px' }}>{passage.slice(0, 180)}</span>
              <select value={clipStance} onChange={(event) => setClipStance(event.target.value as typeof clipStance)} style={{ background: 'transparent', color: colors.foreground }}>
                <option value="supports">Supports</option>
                <option value="tests">Tests</option>
                <option value="contradicts">Contradicts</option>
                <option value="mentions">Mentions</option>
              </select>
              <button
                type="button"
                style={quietButton}
                disabled={rowBusy}
                onClick={() => void patchEvidence({ action: 'clip_passage', ideaId: reading.ideaId, quote: passage, stance: clipStance })}
              >
                Add this passage
              </button>
            </div>
          )}
        </section>
      )}

      <section style={{ gridColumn: '1 / -1' }}>
        <button type="button" style={quietButton} onClick={() => setShowBrief((open) => !open)}>
          {showBrief ? 'Hide brief' : 'Brief'}
        </button>
        {showBrief && (
          <div style={{ marginTop: 12 }}>
            <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'Inter, sans-serif', fontSize: 13, lineHeight: 1.55, color: colors.foreground }}>
              {buildThreadBrief(props)}
            </pre>
            <button type="button" style={quietButton} onClick={() => downloadText('thread-brief.md', buildThreadBrief(props))}>
              Download brief
            </button>
          </div>
        )}
      </section>

      <InquiryGridCard title="Key insights">
        <ThreadWorkingConjecturesSection
          compact
          conjectures={props.workingConjectures}
          pinnedConjectureId={props.pinnedConjectureId}
          capturePositionByIdeaId={capturePositionByIdeaId}
          busy={props.busy}
          onPin={props.onPinConjecture}
          onUnpin={props.onUnpinConjecture}
        />
        {props.pendingEntailedClaims.length > 0 ? (
          <div
            style={{
              marginTop: props.workingConjectures.length ? 14 : 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <SectionSubhead>Might follow</SectionSubhead>
            {props.pendingEntailedClaims.map((claim) => (
              <ThreadEntailedCCard
                key={claim.id}
                compact
                claim={claim}
                capturePositionByIdeaId={capturePositionByIdeaId}
                busy={props.busy}
                onVerdict={props.onEntailedVerdict}
              />
            ))}
          </div>
        ) : props.workingConjectures.length === 0 && !hasConnections ? (
          <CardMuted>{pendingEmptyCopy}</CardMuted>
        ) : null}
        {hasConnections ? (
          <ThreadConnectionStrip
            connections={props.arcEdges.connections}
            contradictions={props.arcEdges.contradictions}
            onFocusIdea={props.onFocusIdea}
          />
        ) : null}
      </InquiryGridCard>

      <InquiryGridCard title="Next actions" spanFull>
        <NextActionsBody {...props} capturePositionByIdeaId={capturePositionByIdeaId} />
      </InquiryGridCard>

      {props.closedItems.length > 0 ? (
        <section style={{ gridColumn: '1 / -1', marginTop: 4 }}>
          <div style={{ ...labelStyle, marginBottom: 12 }}>
            Closed · {props.closedItems.length}
          </div>
          <ul
            style={{
              margin: 0,
              padding: 0,
              listStyle: 'none',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {props.closedItems.map((item) => {
              const captureLabel = item.closed_by_capture_id
                ? capturePositionByIdeaId.get(item.closed_by_capture_id)
                : undefined
              return (
                <li
                  key={item.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: `1px solid ${colors.borderFaint}`,
                    background: 'rgba(255,255,255,0.015)',
                    opacity: 0.85,
                  }}
                >
                  <p
                    style={{
                      margin: 0,
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 13,
                      lineHeight: 1.45,
                      color: colors.slate,
                      textDecoration: 'line-through',
                      textDecorationColor: colors.borderStrong,
                    }}
                  >
                    {item.text}
                  </p>
                  {captureLabel != null ? (
                    <p
                      style={{
                        margin: '6px 0 0',
                        fontSize: 11,
                        color: colors.slateMuted,
                      }}
                    >
                      Closed by capture {captureLabel}
                    </p>
                  ) : null}
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}

      <style>{`
        @media (max-width: 880px) {
          .threads-inquiry-grid { grid-template-columns: 1fr !important; }
        }
      `}</style>
    </div>
  )
}

function NextActionsBody({
  declared,
  declareTargetDate,
  onDeclareTargetDateChange,
  onDeclare,
  oneShotTargetDate,
  onOneShotTargetDateChange,
  onSetTargetDate,
  hasTargetDate,
  subproblems,
  actionItems,
  newActionContent,
  onNewActionContentChange,
  onAddActionItem,
  onToggleActionItem,
  busy,
  onCloseSubproblem,
  capturePositionByIdeaId,
}: Props & { capturePositionByIdeaId: Map<string, number> }) {
  const openCount = subproblems.length
  const pendingActions = actionItems.filter((i) => !i.is_done).length

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div>
        <SectionSubhead>
          Open subproblems{openCount > 0 ? ` · ${openCount}` : ''}
        </SectionSubhead>
        {subproblems.length > 0 ? (
          <ul
            style={{
              margin: 0,
              padding: 0,
              listStyle: 'none',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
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
                    padding: '10px 12px',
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
                      lineHeight: 1.45,
                      color: colors.bodyAlt,
                    }}
                  >
                    {item.text}
                  </p>
                  {captureLabel ? (
                    <p
                      style={{
                        margin: '6px 0 0',
                        fontSize: 11,
                        color: colors.slateMuted,
                      }}
                    >
                      {captureLabel}
                    </p>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onCloseSubproblem(item.id)}
                    style={{
                      marginTop: 8,
                      height: 26,
                      padding: '0 8px',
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
        ) : (
          <CardMuted>Open subproblems from question-shaped captures appear here.</CardMuted>
        )}
      </div>

      <div
        style={{
          paddingTop: 16,
          borderTop: `1px solid ${colors.borderFaint}`,
        }}
      >
        <SectionSubhead>
          {declared
            ? `Project execution${pendingActions > 0 ? ` · ${pendingActions} open` : ''}`
            : 'Declare as project'}
        </SectionSubhead>

        <div id="thread-execution-panel">
          {!declared ? (
            <div
              style={{
                padding: '14px 16px',
                borderRadius: 8,
                border: `1px solid ${accentAlpha(0.22)}`,
                background: accentAlpha(0.05),
              }}
            >
              <CardMuted>
                Turn this arc into a tracked project with action items and an optional
                target date.
              </CardMuted>
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 8,
                  alignItems: 'center',
                  marginTop: 12,
                }}
              >
                <input
                  type="date"
                  aria-label="Optional target date at declare"
                  value={declareTargetDate}
                  disabled={busy}
                  onChange={(e) => onDeclareTargetDateChange(e.target.value)}
                  style={dateInputStyle}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onDeclare()}
                  style={accentBtnStyle(busy)}
                >
                  Declare as project
                </button>
              </div>
            </div>
          ) : (
            <div>
              {actionItems.length > 0 ? (
                <ul
                  style={{
                    margin: '0 0 10px',
                    padding: 0,
                    listStyle: 'none',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  {actionItems.map((item) => (
                    <li
                      key={item.id}
                      style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}
                    >
                      <input
                        type="checkbox"
                        checked={item.is_done}
                        disabled={busy}
                        onChange={() => void onToggleActionItem(item)}
                        style={{ marginTop: 3 }}
                      />
                      <span
                        style={{
                          fontFamily: 'Inter, sans-serif',
                          fontSize: 13,
                          lineHeight: 1.45,
                          color: item.is_done ? colors.slateMuted : colors.bodyAlt,
                          textDecoration: item.is_done ? 'line-through' : 'none',
                        }}
                      >
                        {item.content}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <CardMuted>No action items yet.</CardMuted>
              )}
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                <input
                  type="text"
                  value={newActionContent}
                  onChange={(e) => onNewActionContentChange(e.target.value)}
                  placeholder="Add an action item…"
                  disabled={busy}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void onAddActionItem()
                    }
                  }}
                  style={{ ...dateInputStyle, flex: 1, height: 34 }}
                />
                <button
                  type="button"
                  disabled={busy || !newActionContent.trim()}
                  onClick={() => void onAddActionItem()}
                  style={ghostBtnStyle(busy || !newActionContent.trim())}
                >
                  Add
                </button>
              </div>
              {!hasTargetDate ? (
                <div
                  style={{
                    display: 'flex',
                    gap: 8,
                    marginTop: 10,
                    alignItems: 'center',
                  }}
                >
                  <input
                    type="date"
                    aria-label="Set target date once"
                    value={oneShotTargetDate}
                    disabled={busy}
                    onChange={(e) => onOneShotTargetDateChange(e.target.value)}
                    style={dateInputStyle}
                  />
                  <button
                    type="button"
                    disabled={busy || !oneShotTargetDate}
                    onClick={() => void onSetTargetDate()}
                    style={ghostBtnStyle(busy || !oneShotTargetDate)}
                  >
                    Set target
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

const quietButton: CSSProperties = {
  border: `1px solid ${colors.border}`,
  background: 'transparent',
  color: colors.foreground,
  borderRadius: 6,
  padding: '4px 8px',
  fontFamily: 'Inter, sans-serif',
  fontSize: 12,
  cursor: 'pointer',
}

function buildThreadBrief(props: Props): string {
  const rows = evidenceRows(props.timeline)
  const inn = rows.filter((row) => row.status === 'in')
  const out = rows.filter((row) => row.status === 'out')
  const lines = [
    `# ${props.workingQuestion?.trim() || 'Thread brief'}`,
    '',
    '## Working question',
    props.workingQuestion?.trim() || 'None yet.',
    '',
    '## In',
    ...inn.map((row) => `- ${row.stance ? `${row.stance}: ` : ''}${row.quote || row.text.slice(0, 400)}`),
    '',
    '## Out',
    ...out.map((row) => `- ${row.source || row.text.slice(0, 120)}`),
    '',
    '## Working conjectures',
    ...props.workingConjectures.map((item) => `- ${item.claim_text}${item.falsifier ? ` (would be wrong if ${item.falsifier})` : ''}`),
  ]
  return lines.join('\n')
}

function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

const dateInputStyle: CSSProperties = {
  height: 34,
  padding: '0 10px',
  borderRadius: 6,
  border: `1px solid ${colors.borderStrong}`,
  background: 'rgba(255,255,255,0.03)',
  color: colors.foreground,
  fontFamily: 'Inter, sans-serif',
  fontSize: 13,
}

function accentBtnStyle(disabled: boolean): CSSProperties {
  return {
    height: 34,
    padding: '0 12px',
    borderRadius: 6,
    border: `1px solid rgba(${colors.accentRgb}, 0.35)`,
    background: `rgba(${colors.accentRgb}, 0.12)`,
    color: colors.accentMuted,
    fontFamily: 'Inter, sans-serif',
    fontSize: 12,
    fontWeight: 600,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.5 : 1,
  }
}

function ghostBtnStyle(disabled: boolean): CSSProperties {
  return {
    height: 34,
    padding: '0 12px',
    borderRadius: 6,
    border: `1px solid ${colors.border}`,
    background: 'transparent',
    color: colors.slate,
    fontFamily: 'Inter, sans-serif',
    fontSize: 12,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.5 : 1,
  }
}
