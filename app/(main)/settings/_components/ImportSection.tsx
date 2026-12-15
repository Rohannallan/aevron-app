'use client'

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { useRouter } from 'next/navigation'
import { accentAlpha, colors, radii } from '@/lib/design-tokens'
import type { EvidenceRef } from '@/lib/exploration/evidence-provenance'
import ThreadInquiryPicker, {
  type InquiryChoice,
} from '@/app/(main)/threads/_components/ThreadInquiryPicker'
import { sectionHelp, textareaBase } from './settings-styles'

type PotentialBucket = 'high' | 'worth_developing' | 'low'

type Candidate = {
  id: string
  raw_content: string
  suggested_agent_type: string
  potential_bucket: PotentialBucket
  scoring_rationale: string | null
  source_context?: string | null
  evidence_refs?: EvidenceRef[] | null
  status: 'pending' | 'approved' | 'skipped'
}

const AUTHOR_LABELS: Record<string, string> = {
  user: 'Your words',
  assistant: 'AI response',
  system: 'System message',
  tool: 'Tool output',
  external: 'External source',
  unknown: 'Unattributed',
}

/** Approving an idea files it; it never endorses whoever originally said it. */
function sourceAttribution(candidate: Candidate): string {
  const ref = candidate.evidence_refs?.find(
    (r) => typeof r?.quote === 'string' && r.quote.trim().length > 0
  )
  if (!ref) {
    return (
      candidate.source_context?.trim() ||
      'Source attribution unavailable for this earlier import.'
    )
  }
  const author = AUTHOR_LABELS[ref.authorRole] ?? AUTHOR_LABELS.unknown
  const stance = ref.stance && ref.stance !== 'asserted' ? ` · ${ref.stance}` : ''
  const quote = ref.quote.trim()
  return `${author}${stance}: “${quote.length > 160 ? `${quote.slice(0, 160)}…` : quote}”`
}

const BUCKET_ORDER: PotentialBucket[] = ['high', 'worth_developing', 'low']

const BUCKET_LABELS: Record<PotentialBucket, string> = {
  high: 'High potential',
  worth_developing: 'Worth developing',
  low: 'Low signal',
}

const PROCESSING_STEPS = [
  { key: 'parsing', label: 'Parsing your content' },
  { key: 'extracting', label: 'Extracting ideas' },
  { key: 'scoring', label: 'Scoring potential' },
] as const

const sectionLabel: React.CSSProperties = {
  fontFamily: 'Inter, sans-serif',
  fontSize: 11,
  fontWeight: 700,
  letterSpacing: '0.1em',
  textTransform: 'uppercase',
  color: '#64748b',
}

function ChevronIcon({ expanded }: { expanded: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      style={{
        transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)',
        transition: 'transform 200ms',
        flexShrink: 0,
      }}
    >
      <path
        d="M4 6l4 4 4-4"
        stroke="#64748b"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

type ImportSectionProps = {
  defaultExpanded?: boolean
  embedded?: boolean
  onComplete?: () => void
}

export default function ImportSection({
  defaultExpanded = false,
  embedded = false,
  onComplete,
}: ImportSectionProps) {
  const router = useRouter()
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [phase, setPhase] = useState<'upload' | 'processing' | 'review' | 'success'>('upload')
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [candidates, setCandidates] = useState<Candidate[]>([])
  const [ideasExtracted, setIdeasExtracted] = useState(0)
  const [approvedCount, setApprovedCount] = useState(0)
  const [processingStatus, setProcessingStatus] = useState('parsing')
  const [error, setError] = useState<string | null>(null)
  const [importTruncated, setImportTruncated] = useState(false)
  const [pastedText, setPastedText] = useState('')
  const [uploading, setUploading] = useState(false)
  const [groupExpanded, setGroupExpanded] = useState<Record<PotentialBucket, boolean>>({
    high: true,
    worth_developing: false,
    low: false,
  })
  const [actionLoading, setActionLoading] = useState<string | null>(null)
  const [pendingFileIds, setPendingFileIds] = useState<string[] | null>(null)
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false)
  const [keptAsSource, setKeptAsSource] = useState(false)
  const [filedThreadId, setFiledThreadId] = useState<string | null>(null)
  const [stagedFile, setStagedFile] = useState<File | null>(null)
  const researchOffRef = useRef(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const stopPolling = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current)
      pollRef.current = null
    }
  }, [])

  useEffect(() => () => stopPolling(), [stopPolling])

  const clearStagedImport = useCallback(() => {
    setStagedFile(null)
    setSourcePickerOpen(false)
    setError(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }, [])

  useEffect(() => {
    if (phase !== 'upload' || (!stagedFile && !sourcePickerOpen)) return
    function onKey(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      clearStagedImport()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [phase, stagedFile, sourcePickerOpen, clearStagedImport])

  const pollOnce = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`/api/import/status?session_id=${encodeURIComponent(id)}`, {
          cache: 'no-store',
        })
        let data: {
          status?: string
          error?: string
          candidates?: Candidate[]
          ideas_extracted?: number
          contentTruncated?: boolean
        }
        try {
          data = await res.json()
        } catch {
          stopPolling()
          setError('Status check failed unexpectedly')
          setPhase('upload')
          setUploading(false)
          return
        }

        if (res.status === 404) {
          stopPolling()
          setError(
            data.error ??
              'Import session not found. If you just deployed, refresh the page and try again.'
          )
          setPhase('upload')
          setUploading(false)
          return
        }

        if (!res.ok) {
          stopPolling()
          setError(data.error ?? `Status check failed (${res.status})`)
          setPhase('upload')
          setUploading(false)
          return
        }

        if (data.contentTruncated) {
          setImportTruncated(true)
        }

        if (data.status === 'failed') {
          stopPolling()
          setError(data.error ?? 'Import failed')
          setPhase('upload')
          setUploading(false)
          return
        }

        if (data.status && data.status !== 'complete') {
          setProcessingStatus(data.status)
          return
        }

        if (data.status === 'complete') {
          stopPolling()
          setCandidates(data.candidates ?? [])
          setIdeasExtracted(data.ideas_extracted ?? 0)
          setPhase('review')
          setUploading(false)
        }
      } catch (err) {
        stopPolling()
        setError(err instanceof Error ? err.message : 'Status check failed')
        setPhase('upload')
        setUploading(false)
      }
    },
    [stopPolling]
  )

  const pollStatus = useCallback(
    (id: string) => {
      stopPolling()
      void pollOnce(id)
      pollRef.current = setInterval(() => {
        void pollOnce(id)
      }, 3000)
    },
    [pollOnce, stopPolling]
  )

  async function handleImport(
    mode: 'source' | 'history' = 'history',
    filing?: InquiryChoice | null
  ) {
    const file = stagedFile
    if (mode === 'source' && filing === undefined && !researchOffRef.current) {
      setSourcePickerOpen(true)
      return
    }
    setError(null)
    setUploading(true)
    setPhase('processing')
    setProcessingStatus('parsing')
    setKeptAsSource(mode === 'source')

    const formData = new FormData()
    if (file) {
      formData.set('file', file)
    } else if (pastedText.trim()) {
      formData.set('text', pastedText.trim())
    } else {
      setError('Add a file or paste text to import')
      setPhase('upload')
      setUploading(false)
      return
    }
    formData.set('mode', mode)
    if (filing?.threadId) formData.set('thread_id', filing.threadId)
    if (filing?.newTitle) formData.set('new_thread_title', filing.newTitle)

    try {
      const res = await fetch('/api/import', { method: 'POST', body: formData })
      let data: {
        error?: string
        session_id?: string
        mode?: string
        thread_id?: string | null
        idea_id?: string
        truncated?: boolean
      }
      try {
        data = await res.json()
      } catch {
        throw new Error('Import failed unexpectedly')
      }
      if (!res.ok) {
        throw new Error(data.error ?? 'Import failed')
      }
      if (data.mode === 'source') {
        setUploading(false)
        setStagedFile(null)
        if (data.thread_id && data.idea_id) {
          router.push(`/threads?thread=${encodeURIComponent(data.thread_id)}&idea=${encodeURIComponent(data.idea_id)}`)
          return
        }
        if (data.thread_id) {
          router.push(`/threads?thread=${encodeURIComponent(data.thread_id)}`)
          return
        }
        setKeptAsSource(true)
        setImportTruncated(data.truncated === true)
        setApprovedCount(1)
        setPhase('success')
        return
      }
      if (!data.session_id) {
        throw new Error('Import failed unexpectedly')
      }
      setSessionId(data.session_id)
      pollStatus(data.session_id)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed')
      setPhase('upload')
      setUploading(false)
    }
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    const file = e.dataTransfer.files[0]
    if (file) setStagedFile(file)
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (file) setStagedFile(file)
  }

  async function approveCandidates(ids: string[], filing?: InquiryChoice | null) {
    if (!sessionId || ids.length === 0) return
    if (filing === undefined && !researchOffRef.current) {
      setPendingFileIds(ids)
      return
    }
    setActionLoading(ids.join(','))
    try {
      const res = await fetch('/api/import/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          candidate_ids: ids,
          session_id: sessionId,
          thread_id: filing?.threadId ?? null,
          new_thread_title: filing?.newTitle ?? null,
        }),
      })
      let data: { error?: string; approved?: number; candidate_ids?: string[]; thread_id?: string | null }
      try {
        data = await res.json()
      } catch {
        throw new Error('Capture failed unexpectedly')
      }
      const captured = data.candidate_ids?.length ? data.candidate_ids : res.ok ? ids : []
      if (captured.length > 0) {
        setCandidates((prev) =>
          prev.map((c) => (captured.includes(c.id) ? { ...c, status: 'approved' } : c))
        )
        setApprovedCount((n) => n + (data.approved ?? captured.length))
        if (data.thread_id) setFiledThreadId(data.thread_id)
        setError(null)
      }
      if (!res.ok) throw new Error(data.error ?? 'Capture failed')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Capture failed')
    } finally {
      setActionLoading(null)
    }
  }

  async function skipCandidates(ids: string[]) {
    if (!sessionId || ids.length === 0) return
    setActionLoading(`skip-${ids.join(',')}`)
    try {
      const res = await fetch('/api/import/skip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ candidate_ids: ids, session_id: sessionId }),
      })
      if (!res.ok) {
        let data: { error?: string }
        try {
          data = await res.json()
        } catch {
          throw new Error('Skip failed unexpectedly')
        }
        throw new Error(data.error ?? 'Skip failed')
      }
      setCandidates((prev) =>
        prev.map((c) => (ids.includes(c.id) ? { ...c, status: 'skipped' } : c))
      )
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Skip failed')
    } finally {
      setActionLoading(null)
    }
  }

  function handleDone() {
    const count = candidates.filter((c) => c.status === 'approved').length
    if (filedThreadId && count > 0) {
      router.push(`/threads?thread=${encodeURIComponent(filedThreadId)}`)
      onComplete?.()
      return
    }
    setApprovedCount(count)
    setPhase('success')
    onComplete?.()
  }

  function resetImport() {
    stopPolling()
    setPhase('upload')
    setSessionId(null)
    setCandidates([])
    setPastedText('')
    setError(null)
    setImportTruncated(false)
    setApprovedCount(0)
    setUploading(false)
    setStagedFile(null)
    setKeptAsSource(false)
    setFiledThreadId(null)
    setSourcePickerOpen(false)
  }

  const processingStepIndex = PROCESSING_STEPS.findIndex((s) => s.key === processingStatus)
  const progressPercent =
    processingStatus === 'complete'
      ? 100
      : Math.max(8, ((processingStepIndex + 1) / PROCESSING_STEPS.length) * 100)

  const grouped = BUCKET_ORDER.map((bucket) => ({
    bucket,
    items: candidates.filter((c) => c.potential_bucket === bucket),
  }))

  const pendingCandidates = candidates.filter((c) => c.status === 'pending')

  const content = (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {!embedded && (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            width: '100%',
            background: 'none',
            border: 'none',
            padding: 0,
            cursor: 'pointer',
            textAlign: 'left',
          }}
        >
          <span style={sectionLabel}>Import your thinking</span>
          <ChevronIcon expanded={expanded} />
        </button>
      )}

      {(expanded || embedded) && (
        <>
          {importTruncated && (
            <div
              style={{
                borderRadius: 10,
                border: '1px solid rgba(245,158,11,0.25)',
                background: 'rgba(245,158,11,0.08)',
                padding: '12px 14px',
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
                lineHeight: 1.6,
                color: '#fbbf24',
              }}
            >
              Your file was large. Aevron imported the first section. Split the remainder into
              separate imports to capture everything.
            </div>
          )}
          {phase === 'upload' && !stagedFile && (
            <>
              <p style={sectionHelp}>
                Upload a document or a chat export.
              </p>

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()}
                style={dropZoneStyle}
                onMouseEnter={(e) => {
                  e.currentTarget.style.borderColor = accentAlpha(0.45)
                  e.currentTarget.style.background = accentAlpha(0.04)
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.borderColor = accentAlpha(0.28)
                  e.currentTarget.style.background = 'rgba(255,255,255,0.02)'
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.md,.json,.pdf,.docx"
                  onChange={handleFileSelect}
                  style={{ display: 'none' }}
                />
                <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 13, color: colors.slate, margin: '0 0 6px' }}>
                  Drop a file here or click to upload
                </p>
                <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: colors.slateDim, margin: 0 }}>
                  Accepts .txt, .md, .json, .pdf, .docx
                </p>
              </div>

              <div style={orDividerStyle}>
                <div style={{ flex: 1, height: 1, background: colors.borderGhost }} />
                or
                <div style={{ flex: 1, height: 1, background: colors.borderGhost }} />
              </div>

              <textarea
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder="Paste text directly"
                rows={6}
                style={textareaBase}
              />

              {error && (
                <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 13, color: colors.danger, margin: 0 }}>
                  {error}
                </p>
              )}

              {pastedText.trim() && !sourcePickerOpen && (
                <ChoiceButtons uploading={uploading} onSource={() => void handleImport('source')} onHistory={() => void handleImport('history')} />
              )}
              <ThreadInquiryPicker
                open={sourcePickerOpen && !stagedFile}
                title="Add this document to a thread"
                createLabel="Create thread and add the document"
                allowSkip={false}
                busy={uploading}
                onCancel={() => setSourcePickerOpen(false)}
                onUnavailable={() => {
                  researchOffRef.current = true
                  setSourcePickerOpen(false)
                  void handleImport('source', null)
                }}
                onChoose={(choice) => {
                  setSourcePickerOpen(false)
                  if (!choice?.threadId && !choice?.newTitle) return
                  void handleImport('source', choice)
                }}
              />
            </>
          )}

          {phase === 'upload' && stagedFile && (
            <>
              <p style={{ margin: 0, fontFamily: 'Inter, sans-serif', fontSize: 14, fontWeight: 600, color: colors.foreground }}>
                {stagedFile.name}
              </p>
              <p style={{ margin: '-12px 0 0', fontFamily: 'Inter, sans-serif', fontSize: 12, color: colors.slateMuted }}>
                Esc to cancel
              </p>
              {error && (
                <p style={{ fontFamily: 'Inter, sans-serif', fontSize: 13, color: colors.danger, margin: 0 }}>
                  {error}
                </p>
              )}
              {!sourcePickerOpen && (
                <ChoiceButtons uploading={uploading} onSource={() => void handleImport('source')} onHistory={() => void handleImport('history')} />
              )}
              <ThreadInquiryPicker
                open={sourcePickerOpen}
                title="Add this document to a thread"
                createLabel="Create thread and add the document"
                allowSkip={false}
                busy={uploading}
                onCancel={clearStagedImport}
                onUnavailable={() => {
                  researchOffRef.current = true
                  setSourcePickerOpen(false)
                  void handleImport('source', null)
                }}
                onChoose={(choice) => {
                  setSourcePickerOpen(false)
                  if (!choice?.threadId && !choice?.newTitle) return
                  void handleImport('source', choice)
                }}
              />
            </>
          )}

          {phase === 'processing' && (
            <div>
              <p
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 14,
                  color: '#94a3b8',
                  margin: '0 0 20px',
                }}
              >
                {keptAsSource ? 'Saving the document…' : 'Pulling out thoughts…'}
              </p>

              <div
                style={{
                  height: 4,
                  borderRadius: 2,
                  background: 'rgba(139,92,246,0.15)',
                  overflow: 'hidden',
                  marginBottom: 24,
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${progressPercent}%`,
                    background: '#8b5cf6',
                    borderRadius: 2,
                    transition: 'width 600ms ease',
                  }}
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {PROCESSING_STEPS.map((step, i) => {
                  const active = processingStepIndex >= i
                  return (
                    <div
                      key={step.key}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        fontFamily: 'Inter, sans-serif',
                        fontSize: 13,
                        color: active ? '#a78bfa' : '#475569',
                        transition: 'color 300ms',
                      }}
                    >
                      <div
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: active ? '#8b5cf6' : 'rgba(139,92,246,0.2)',
                          transition: 'background 300ms',
                        }}
                      />
                      {step.label}
                    </div>
                  )
                })}
              </div>

              <p
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  color: '#334155',
                  marginTop: 20,
                  marginBottom: 0,
                }}
              >
                This takes 30–60 seconds for large files.
              </p>
            </div>
          )}

          {phase === 'review' && (
            <div>
              <ThreadInquiryPicker
                open={pendingFileIds !== null}
                title="Add these thoughts to a thread"
                createLabel="Create thread and add"
                skipLabel="Don't add to a thread"
                busy={actionLoading !== null}
                onCancel={() => setPendingFileIds(null)}
                onUnavailable={() => {
                  researchOffRef.current = true
                  const ids = pendingFileIds
                  setPendingFileIds(null)
                  if (ids) void approveCandidates(ids, null)
                }}
                onChoose={(choice) => {
                  const ids = pendingFileIds
                  setPendingFileIds(null)
                  if (ids) void approveCandidates(ids, choice)
                }}
              />
              <p
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 15,
                  fontWeight: 600,
                  color: '#e8e6f0',
                  margin: '0 0 8px',
                }}
              >
                Thoughts from this file
              </p>
              <p
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 13,
                  color: '#94a3b8',
                  margin: '0 0 20px',
                  lineHeight: 1.6,
                }}
              >
                These are separate thoughts from the file, not a summary of the whole document. Add the ones you want. Skip the rest.
              </p>

              {error && (
                <p
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                    color: '#ef4444',
                    margin: '0 0 16px',
                  }}
                >
                  {error}
                </p>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {grouped.map(({ bucket, items }) => {
                  if (items.length === 0) return null
                  const isGroupOpen = groupExpanded[bucket]
                  return (
                    <div
                      key={bucket}
                      style={{
                        border: '1px solid rgba(255,255,255,0.06)',
                        borderRadius: 10,
                        overflow: 'hidden',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setGroupExpanded((g) => ({ ...g, [bucket]: !g[bucket] }))
                        }
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          width: '100%',
                          padding: '12px 16px',
                          background: 'rgba(255,255,255,0.02)',
                          border: 'none',
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        <span
                          style={{
                            fontFamily: 'Inter, sans-serif',
                            fontSize: 11,
                            fontWeight: 700,
                            letterSpacing: '0.08em',
                            textTransform: 'uppercase',
                            color: bucket === 'high' ? '#a78bfa' : '#64748b',
                          }}
                        >
                          {BUCKET_LABELS[bucket]} — {items.length} idea
                          {items.length === 1 ? '' : 's'}
                        </span>
                        <ChevronIcon expanded={isGroupOpen} />
                      </button>

                      {isGroupOpen && (
                        <div style={{ padding: '0 16px 16px' }}>
                          {items.map((candidate) => {
                            const isDone = candidate.status !== 'pending'
                            return (
                              <div
                                key={candidate.id}
                                style={{
                                  padding: '14px 0',
                                  borderTop: '1px solid rgba(255,255,255,0.04)',
                                  opacity: isDone ? 0.45 : 1,
                                }}
                              >
                                <p
                                  style={{
                                    fontFamily: 'Inter, sans-serif',
                                    fontSize: 13,
                                    color: '#e8e6f0',
                                    margin: '0 0 8px',
                                    lineHeight: 1.6,
                                  }}
                                >
                                  {candidate.raw_content}
                                </p>
                                {candidate.status !== 'pending' && (
                                  <div
                                    style={{
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: 8,
                                      marginBottom: 8,
                                    }}
                                  >
                                    {candidate.status === 'approved' && (
                                      <span style={{ fontSize: 11, color: '#34d399' }}>Captured</span>
                                    )}
                                    {candidate.status === 'skipped' && (
                                      <span style={{ fontSize: 11, color: '#64748b' }}>Skipped</span>
                                    )}
                                  </div>
                                )}
                                <p style={{ fontSize: 12, color: '#94a3b8', margin: '0 0 10px', lineHeight: 1.5 }}>
                                  {sourceAttribution(candidate)}
                                  {' '}Review authorship and stance before treating this as your own position.
                                </p>
                                {candidate.scoring_rationale && (
                                  <p
                                    style={{
                                      fontFamily: 'Inter, sans-serif',
                                      fontSize: 12,
                                      color: '#475569',
                                      margin: '0 0 10px',
                                      lineHeight: 1.5,
                                    }}
                                  >
                                    {candidate.scoring_rationale}
                                  </p>
                                )}
                                {candidate.status === 'pending' && (
                                  <div style={{ display: 'flex', gap: 8 }}>
                                    <button
                                      type="button"
                                      disabled={actionLoading !== null}
                                      onClick={() => void approveCandidates([candidate.id])}
                                      style={{
                                        height: 30,
                                        padding: '0 12px',
                                        background: 'rgba(139,92,246,0.12)',
                                        border: '1px solid rgba(139,92,246,0.25)',
                                        borderRadius: 6,
                                        fontFamily: 'Inter, sans-serif',
                                        fontSize: 12,
                                        color: '#a78bfa',
                                        cursor: 'pointer',
                                      }}
                                    >
                                      Add to thread
                                    </button>
                                    <button
                                      type="button"
                                      disabled={actionLoading !== null}
                                      onClick={() => void skipCandidates([candidate.id])}
                                      style={{
                                        height: 30,
                                        padding: '0 12px',
                                        background: 'none',
                                        border: '1px solid rgba(255,255,255,0.08)',
                                        borderRadius: 6,
                                        fontFamily: 'Inter, sans-serif',
                                        fontSize: 12,
                                        color: '#64748b',
                                        cursor: 'pointer',
                                      }}
                                    >
                                      Skip
                                    </button>
                                  </div>
                                )}
                              </div>
                            )
                          })}

                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              <div style={{ display: 'flex', gap: 12, marginTop: 20, flexWrap: 'wrap' }}>
                {pendingCandidates.length > 0 && (
                  <button
                    type="button"
                    disabled={actionLoading !== null}
                    onClick={() => void approveCandidates(pendingCandidates.map((c) => c.id))}
                    style={{
                      height: 36,
                      padding: '0 20px',
                      background: 'rgba(139,92,246,0.15)',
                      border: '1px solid rgba(139,92,246,0.35)',
                      borderRadius: 8,
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 13,
                      fontWeight: 600,
                      color: '#a78bfa',
                      cursor: 'pointer',
                    }}
                  >
                    Add all to a thread
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleDone}
                  style={{
                    height: 36,
                    padding: '0 20px',
                    background: 'rgba(139,92,246,0.12)',
                    border: '1px solid rgba(139,92,246,0.25)',
                    borderRadius: 8,
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                    fontWeight: 500,
                    color: '#a78bfa',
                    cursor: 'pointer',
                  }}
                >
                  Done
                </button>
                <button
                  type="button"
                  onClick={resetImport}
                  style={{
                    height: 36,
                    padding: '0 16px',
                    background: 'none',
                    border: 'none',
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                    color: '#475569',
                    cursor: 'pointer',
                  }}
                >
                  Import another file
                </button>
              </div>
            </div>
          )}

          {phase === 'success' && (
            <div>
              <p
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 15,
                  fontWeight: 600,
                  color: '#a78bfa',
                  margin: '0 0 8px',
                }}
              >
                {keptAsSource
                  ? 'Kept as one source.'
                  : `${approvedCount} idea${approvedCount === 1 ? '' : 's'} added.`}
              </p>
              <p
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 13,
                  color: '#64748b',
                  margin: 0,
                  lineHeight: 1.6,
                }}
              >
                {keptAsSource
                  ? 'It is one document. It was not split, and nothing was developed.'
                  : 'Nothing was developed. Add a thought to a thread, or leave it for later.'}
              </p>
            </div>
          )}
        </>
      )}
    </div>
  )

  if (embedded) return content

  return (
    <section>
      {content}
    </section>
  )
}

function ChoiceButtons({
  uploading,
  onSource,
  onHistory,
}: {
  uploading: boolean
  onSource: () => void
  onHistory: () => void
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <button type="button" disabled={uploading} onClick={onSource} style={importPrimaryStyle}>
        <span style={{ display: 'block', fontWeight: 600, color: colors.foreground }}>Keep this document whole</span>
        <span style={{ display: 'block', marginTop: 4, fontWeight: 400, color: colors.slate, fontSize: 12, lineHeight: 1.45 }}>
          One row on a thread. You read it and pull out passages later.
        </span>
      </button>
      <button type="button" disabled={uploading} onClick={onHistory} style={importChoiceStyle}>
        <span style={{ display: 'block', fontWeight: 600, color: colors.foreground }}>Pull out separate thoughts</span>
        <span style={{ display: 'block', marginTop: 4, fontWeight: 400, color: colors.slateMuted, fontSize: 12, lineHeight: 1.45 }}>
          A list you can add or skip. Nothing is developed until you choose a thought.
        </span>
      </button>
    </div>
  )
}

const dropZoneStyle: CSSProperties = {
  border: `1px dashed ${accentAlpha(0.28)}`,
  borderRadius: radii.lg,
  padding: '32px 24px',
  textAlign: 'center',
  cursor: 'pointer',
  background: 'rgba(255,255,255,0.02)',
  transition: 'border-color 150ms, background 150ms',
}

const orDividerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  color: colors.slateGhost,
  fontSize: 12,
  fontFamily: 'Inter, sans-serif',
}

const importChoiceStyle: CSSProperties = {
  textAlign: 'left',
  padding: '14px 16px',
  background: 'rgba(255,255,255,0.03)',
  border: `1px solid ${colors.border}`,
  borderRadius: radii.lg,
  fontFamily: 'Inter, sans-serif',
  fontSize: 14,
  color: colors.foreground,
  cursor: 'pointer',
}

const importPrimaryStyle: CSSProperties = {
  ...importChoiceStyle,
  background: accentAlpha(0.08),
  border: `1px solid ${accentAlpha(0.22)}`,
}
