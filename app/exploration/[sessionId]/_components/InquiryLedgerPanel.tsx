'use client'

import { useEffect, useState } from 'react'
import type { SessionTension } from '@/app/agents/explorer-types'
import { colors, mind } from '@/lib/design-tokens'
import type { EvidenceRef } from '@/lib/exploration/evidence-provenance'
import { type InquirySnapshot } from '@/lib/exploration/inquiry-snapshot'

const statusLabels: Record<SessionTension['status'], string> = {
  proposed: 'To check', active: 'Open', reopened: 'Reopened',
  resolved: 'Resolved', rejected: 'Rejected', superseded: 'Superseded',
}

const authorLabels: Record<EvidenceRef['authorRole'], string> = {
  user: 'You', assistant: 'Aevron', system: 'Session', tool: 'Tool',
  external: 'External source', unknown: 'Unattributed',
}

const stanceLabels: Record<EvidenceRef['stance'], string> = {
  asserted: 'asserted', quoted: 'quoted', hypothetical: 'hypothetical',
  rejected: 'rejected', unknown: 'stance unknown',
}

const provenanceLineStyle = {
  margin: '4px 0 0',
  fontSize: 11,
  color: mind.grey,
  overflowWrap: 'anywhere' as const,
}

function shortQuote(value: string): string {
  const normalized = value.trim().replace(/\s+/g, ' ')
  if (!normalized) return ''
  return normalized.length > 120 ? `${normalized.slice(0, 119)}…` : normalized
}

/** Provenance is reported, never inferred: absent refs stay absent. */
function IssueProvenance({ evidence }: { evidence: EvidenceRef[] | undefined }) {
  if (!evidence?.length) {
    return <p style={provenanceLineStyle}>Source attribution unavailable.</p>
  }
  return (
    <div style={{ marginTop: 6 }}>
      <p style={{ ...mind.label, fontSize: 9, color: mind.grey, margin: 0 }}>Sources</p>
      {evidence.map((ref, index) => {
        if (ref.sourceDeleted) {
          return <p key={`${ref.sourceId}-${index}`} style={provenanceLineStyle}>Source deleted.</p>
        }
        const quote = shortQuote(ref.quote ?? '')
        return (
          <p key={`${ref.sourceId}-${index}`} style={provenanceLineStyle}>
            {authorLabels[ref.authorRole] ?? authorLabels.unknown} ·{' '}
            {stanceLabels[ref.stance] ?? stanceLabels.unknown}
            {quote ? <> — &ldquo;{quote}&rdquo;</> : null}
          </p>
        )
      })}
    </div>
  )
}

function IssueGroup({ label, issues, onOpenTurn }: {
  label: string
  issues: SessionTension[]
  onOpenTurn?: (turn: number) => void
}) {
  if (!issues.length) return null
  return (
    <details style={{ marginTop: 12 }} open={label === 'Open issues'}>
      <summary style={{ cursor: 'pointer', color: colors.foreground, fontWeight: 500 }}>
        {label} ({issues.length})
      </summary>
      {issues.map((issue) => (
        <details key={issue.id} style={{ margin: '10px 0 0 8px', borderLeft: `1px solid ${mind.glow(0.25)}`, paddingLeft: 10 }}>
          <summary style={{ cursor: 'pointer', color: colors.foreground }}>{issue.summary}</summary>
          <p style={{ margin: '8px 0', color: colors.foregroundMuted }}>
            {statusLabels[issue.status]}{issue.updated_at_turn ? ` · Turn ${issue.updated_at_turn}` : ''}
            {onOpenTurn && issue.introduced_at_turn != null && (
              <button
                type="button"
                onClick={() => onOpenTurn(issue.introduced_at_turn as number)}
                style={{
                  marginLeft: 8,
                  padding: 0,
                  border: 'none',
                  background: 'none',
                  color: colors.foreground,
                  font: 'inherit',
                  cursor: 'pointer',
                  textDecoration: 'underline',
                }}
              >
                Show in chat
              </button>
            )}
          </p>
          {issue.premise_a && <p>Premise A: {issue.premise_a}</p>}
          {issue.premise_b && <p>Premise B: {issue.premise_b}</p>}
          {issue.shared_scope && <p>Shared assumptions: {issue.shared_scope}</p>}
          {issue.decision_relevance && <p>Why it matters: {issue.decision_relevance}</p>}
          {issue.resolution_note && <p>Resolution or change: {issue.resolution_note}</p>}
          <IssueProvenance evidence={issue.evidence} />
        </details>
      ))}
    </details>
  )
}

export function InquiryLedgerView({ snapshot, refreshing = false, refreshFailed = false, onOpenTurn }: {
  snapshot: InquirySnapshot; refreshing?: boolean; refreshFailed?: boolean
  onOpenTurn?: (turn: number) => void
}) {
  return (
    <section aria-label="Inquiry state" style={{ fontFamily: 'Inter, sans-serif', fontSize: 12,
      lineHeight: 1.65, color: colors.foregroundMuted, userSelect: 'text', marginBottom: 24,
      paddingBottom: 18, borderBottom: `1px solid ${mind.glow(0.15)}`, overflowWrap: 'anywhere' }}>
      <h3 style={{ ...mind.label, color: colors.foreground, margin: '0 0 10px' }}>Inquiry state</h3>
      <p style={{ margin: '0 0 8px' }}>{snapshot.focus || 'No focus recorded yet.'}</p>
      <p style={{ margin: '0 0 10px', fontSize: 11 }}>
        Working notes, not independently verified facts. Expand an item to inspect it; your chat stays open.
      </p>
      {refreshing && <p role="status">Showing the last saved state while the response is in progress.</p>}
      {refreshFailed && <p role="status">Could not refresh inquiry state. Showing the last loaded version.</p>}
      {snapshot.conclusions.length > 0 && (
        <details>
          <summary style={{ cursor: 'pointer', color: colors.foreground }}>Working conclusions</summary>
          <ul style={{ paddingLeft: 18 }}>{snapshot.conclusions.map((text, index) => <li key={`${index}-${text}`}>{text}</li>)}</ul>
        </details>
      )}
      {!snapshot.active.length && <p style={{ marginBottom: 0 }}>No open issues recorded.</p>}
      <IssueGroup label="Open issues" issues={snapshot.active} onOpenTurn={onOpenTurn} />
      <IssueGroup label="To check" issues={snapshot.proposed} onOpenTurn={onOpenTurn} />
      <IssueGroup label="Resolved / no longer pursued" issues={snapshot.closed} onOpenTurn={onOpenTurn} />
    </section>
  )
}

export default function InquiryLedgerPanel({ sessionId, initialSnapshot, isSending, currentTurn, onOpenTurn }: {
  sessionId: string; initialSnapshot: InquirySnapshot; isSending: boolean; currentTurn: number
  onOpenTurn?: (turn: number) => void
}) {
  const [snapshot, setSnapshot] = useState(initialSnapshot)
  const [refreshFailed, setRefreshFailed] = useState(false)

  useEffect(() => {
    if (isSending) return
    const controller = new AbortController()
    void (async () => {
      try {
        const response = await fetch(`/api/exploration/sessions/${encodeURIComponent(sessionId)}/inquiry`, {
          signal: controller.signal, cache: 'no-store',
        })
        if (!response.ok) throw new Error('Inquiry refresh failed')
        const data = await response.json() as { snapshot: InquirySnapshot }
        if (controller.signal.aborted) return
        setSnapshot(data.snapshot)
        setRefreshFailed(false)
      } catch {
        if (!controller.signal.aborted) setRefreshFailed(true)
      }
    })()
    return () => controller.abort()
  }, [sessionId, isSending, currentTurn])

  return <InquiryLedgerView snapshot={snapshot} refreshing={isSending} refreshFailed={refreshFailed} onOpenTurn={onOpenTurn} />
}
