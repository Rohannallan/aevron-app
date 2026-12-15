'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { colors, mind, radii } from '@/lib/design-tokens'

/**
 * Per-response disclosure. Deliberately narrow: model, whether auxiliary
 * passes ran, how many sources were consulted, and processing time. Never
 * prompts, claim text, quotes, tool payloads, or raw diagnostics JSON.
 */
type TurnSummary = {
  model: string
  notes: string
  web: string
  check: string
  totalMs: number
}

const verificationLabels: Record<string, string> = {
  not_run: "Didn't need a live check",
  passed: 'Sources checked',
  flagged: "Omitted a fact that wasn't confirmed",
  unavailable: "Couldn't finish the check",
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function summarize(metadata: unknown): TurnSummary | null {
  const raw = asRecord(metadata)
  if (!raw) return null

  const model = typeof raw.model === 'string' ? raw.model.trim() : ''
  if (!model) return null

  const verification = asRecord(raw.verification)
  const status = typeof verification?.status === 'string' ? verification.status : 'unavailable'
  const retrieval = asRecord(raw.retrieval)
  const sourceIds = retrieval?.sourceIds
  const timing = asRecord(raw.timing)
  const totalMs = typeof timing?.totalMs === 'number' && Number.isFinite(timing.totalMs)
    ? Math.max(0, Math.round(timing.totalMs))
    : 0

  const graphCount = Array.isArray(sourceIds) ? sourceIds.length : 0
  const webCount = Array.isArray(raw.webSources) ? raw.webSources.length : 0

  return {
    model,
    notes: graphCount > 0 ? `Checked ${graphCount} of your notes` : "Didn't use your notes",
    web: webCount > 0 ? 'Looked up the web' : "Didn't search",
    check: verificationLabels[status] ?? verificationLabels.unavailable!,
    totalMs,
  }
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', gap: 10, justifyContent: 'space-between', alignItems: 'baseline' }}>
      <span style={{ ...mind.label, fontSize: 9, color: mind.grey, flexShrink: 0 }}>{label}</span>
      <span
        style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 11,
          color: colors.foregroundMuted,
          textAlign: 'right',
          overflowWrap: 'anywhere',
        }}
      >
        {value}
      </span>
    </div>
  )
}

export default function TurnDetails({
  sessionId,
  messageId,
}: {
  sessionId: string
  messageId: string
}) {
  const [open, setOpen] = useState(false)
  const [summary, setSummary] = useState<TurnSummary | null>(null)
  const [loading, setLoading] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const requestedRef = useRef(false)
  const abortRef = useRef<AbortController | null>(null)
  const regionId = useId()

  useEffect(() => () => abortRef.current?.abort(), [])

  const load = useCallback(async () => {
    requestedRef.current = true
    const controller = new AbortController()
    abortRef.current = controller
    setLoading(true)
    try {
      const response = await fetch(
        `/api/exploration/sessions/${encodeURIComponent(sessionId)}/diagnostics?messageId=${encodeURIComponent(messageId)}`,
        { cache: 'no-store', signal: controller.signal }
      )
      if (!response.ok) throw new Error('Diagnostics unavailable')
      const data = (await response.json()) as { diagnostics?: Array<{ metadata?: unknown }> }
      const next = summarize(data.diagnostics?.[0]?.metadata)
      if (controller.signal.aborted) return
      if (!next) {
        setUnavailable(true)
        return
      }
      setUnavailable(false)
      setSummary(next)
    } catch {
      // No backend error text ever reaches the transcript.
      if (!controller.signal.aborted) setUnavailable(true)
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [sessionId, messageId])

  const toggle = () => {
    const next = !open
    setOpen(next)
    if (next && !requestedRef.current) void load()
  }

  const buttonLabel = summary ? `${summary.model} · details` : 'Response details'

  return (
    <div style={{ margin: '0 0 14px', position: 'relative', zIndex: 1, userSelect: 'none' }}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={regionId}
        style={{
          ...mind.label,
          fontSize: 9,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 5,
          padding: '4px 10px',
          borderRadius: radii.full,
          border: '0.5px solid rgba(255,255,255,0.1)',
          background: 'rgba(255,255,255,0.03)',
          color: mind.grey,
          cursor: 'pointer',
        }}
      >
        <span aria-hidden style={{ fontSize: 8, lineHeight: 1 }}>{open ? '▾' : '▸'}</span>
        {buttonLabel}
      </button>
      <div
        id={regionId}
        hidden={!open}
        style={
          open
            ? {
                marginTop: 8,
                padding: '10px 12px',
                borderRadius: radii.md,
                border: `1px solid ${mind.glow(0.14)}`,
                background: 'rgba(255,255,255,0.02)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                maxWidth: 340,
              }
            : undefined
        }
      >
        {summary ? (
          <>
            <DetailRow label="Model" value={summary.model} />
            <DetailRow label="Notes" value={summary.notes} />
            <DetailRow label="Web" value={summary.web} />
            <DetailRow label="Check" value={summary.check} />
            <DetailRow label="Time" value={formatDuration(summary.totalMs)} />
          </>
        ) : unavailable ? (
          <p role="status" style={{ margin: 0, fontFamily: 'Inter, sans-serif', fontSize: 11, color: mind.grey }}>
            Details unavailable
          </p>
        ) : (
          loading && (
            <p role="status" style={{ margin: 0, fontFamily: 'Inter, sans-serif', fontSize: 11, color: mind.grey }}>
              Loading details…
            </p>
          )
        )}
      </div>
    </div>
  )
}
