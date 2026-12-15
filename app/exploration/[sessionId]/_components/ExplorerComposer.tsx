'use client'

import { memo, useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { colors, mind, radii } from '@/lib/design-tokens'
import { springs } from '@/lib/animation-config'
import VoiceInputButton from '@/components/exploration/VoiceInputButton'
import { LinkIcon, PaperclipIcon } from '@/app/(main)/dashboard/_components/Icons'
import { useMindWorkspace } from '@/lib/mind-workspace-context'
import type { QuotedSelection } from '@/lib/exploration/session-chat-types'
import {
  loadComposerDraft,
  saveComposerDraft,
} from '@/lib/exploration/session-chat-storage'
import {
  extractUploadedDocumentText,
  MAX_UPLOADED_DOCUMENT_COUNT,
  UPLOADED_DOCUMENT_ACCEPT,
} from '@/lib/uploaded-document'
import { detectEntityMentionAtCursor } from '@/app/(main)/dashboard/_components/EntityMentionPopover'
import {
  attachmentKindFromFileName,
  MAX_TURN_ATTACHMENTS,
  previewUrlForFile,
  type SessionAttachment,
  type SessionMention,
} from '@/lib/exploration/session-attachments'
import { encodeImageForVision } from '@/lib/exploration/encode-image-for-vision'
import {
  SessionMentionPopover,
  type SessionMentionOption,
} from './SessionMentionPopover'
import MessageAttachmentChips from '@/app/exploration/_components/MessageAttachmentChips'

/**
 * Imperative surface for the parent. The draft lives here so keystrokes never
 * re-render the transcript, the graph panel, or the header.
 */
export type ExplorerComposerHandle = {
  focus: () => void
  setValue: (text: string) => void
  appendText: (text: string) => void
}

export type ComposerSendExtras = {
  attachments: SessionAttachment[]
  mentions: SessionMention[]
}

type Props = {
  sessionId: string
  /** Receives the trimmed draft. Return true if the turn actually started. */
  onSend: (text: string, extras: ComposerSendExtras) => boolean | void
  onStop?: () => void
  sending: boolean
  sendError?: string | null
  sessionClosed?: boolean
  isStreaming?: boolean
  isMobile: boolean
  quotedSelection: QuotedSelection | null
  onClearQuote: () => void
  onVoice: () => void
  isRecording: boolean
  /** Whisper is running on the last recording — the mic is busy, not idle. */
  isTranscribing?: boolean
  voiceError?: string | null
  placeholder?: string
  handleRef?: React.RefObject<ExplorerComposerHandle | null>
  /** True while a turn owns the workspace glow — the composer stays quiet. */
  glowSuspended?: boolean
}

const DRAFT_DEBOUNCE_MS = 250

function ExplorerComposer({
  sessionId,
  onSend,
  onStop,
  sending,
  sendError = null,
  sessionClosed = false,
  isStreaming = false,
  isMobile,
  quotedSelection,
  onClearQuote,
  onVoice,
  isRecording,
  isTranscribing = false,
  voiceError = null,
  placeholder = 'Think out loud, make a claim, ask a question...',
  handleRef,
  glowSuspended = false,
}: Props) {
  const [value, setValue] = useState(() => loadComposerDraft(sessionId))
  const [attachments, setAttachments] = useState<SessionAttachment[]>([])
  const [mentions, setMentions] = useState<SessionMention[]>([])
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkUrl, setLinkUrl] = useState('')
  const [attachError, setAttachError] = useState<string | null>(null)
  const [isExtracting, setIsExtracting] = useState(false)
  const [mentionOpen, setMentionOpen] = useState(false)
  const [mentionQuery, setMentionQuery] = useState('')
  const [mentionStart, setMentionStart] = useState(0)
  const [mentionOptions, setMentionOptions] = useState<SessionMentionOption[]>([])
  const [mentionLoading, setMentionLoading] = useState(false)
  const [mentionActive, setMentionActive] = useState(0)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const draftRef = useRef({ sessionId, text: value })
  const { setGlow } = useMindWorkspace()

  useEffect(() => {
    draftRef.current = { sessionId, text: value }
  }, [sessionId, value])

  useEffect(() => {
    const timer = window.setTimeout(() => saveComposerDraft(sessionId, value), DRAFT_DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [sessionId, value])

  useEffect(() => {
    const flush = () => saveComposerDraft(draftRef.current.sessionId, draftRef.current.text)
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [])

  useEffect(() => {
    if (glowSuspended) return
    setGlow(
      value.trim() || attachments.length
        ? { thoughtLight: 0.46, glowOriginY: 0.06 }
        : { thoughtLight: 0, glowOriginY: 0 }
    )
  }, [value, attachments.length, glowSuspended, setGlow])

  useEffect(() => {
    if (!handleRef) return
    handleRef.current = {
      focus: () => textareaRef.current?.focus(),
      setValue: (text: string) => setValue(text),
      appendText: (text: string) =>
        setValue((previous) => (previous ? `${previous} ${text}` : text)),
    }
    return () => {
      handleRef.current = null
    }
  }, [handleRef])

  useEffect(() => {
    if (!mentionOpen) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setMentionLoading(true)
      try {
        const params = new URLSearchParams({ q: mentionQuery, draft: value })
        const res = await fetch(`/api/exploration/mentions?${params}`, {
          signal: controller.signal,
        })
        const data = (await res.json().catch(() => ({}))) as {
          entities?: Array<{ id: string; name: string }>
          entitySuggested?: Array<{ id: string; name: string }>
          ideas?: Array<{ id: string; content: string }>
          sessions?: Array<{ id: string; entry_angle: string }>
          threads?: Array<{ id: string; title: string }>
        }
        const next: SessionMentionOption[] = []
        for (const entity of [...(data.entitySuggested ?? []), ...(data.entities ?? [])]) {
          if (!entity?.id || !entity.name) continue
          next.push({ kind: 'entity', id: entity.id, label: entity.name, detail: 'entity' })
        }
        for (const idea of data.ideas ?? []) {
          if (!idea?.id || !idea.content) continue
          next.push({
            kind: 'idea',
            id: idea.id,
            label: idea.content.slice(0, 72),
            detail: 'idea',
          })
        }
        for (const thread of data.threads ?? []) {
          if (!thread?.id || !thread.title) continue
          next.push({ kind: 'thread', id: thread.id, label: thread.title })
        }
        for (const session of data.sessions ?? []) {
          if (!session?.id) continue
          next.push({
            kind: 'session',
            id: session.id,
            label: session.entry_angle?.slice(0, 72) || 'Session',
          })
        }
        const seen = new Set<string>()
        setMentionOptions(
          next.filter((item) => {
            const key = `${item.kind}:${item.id}`
            if (seen.has(key)) return false
            seen.add(key)
            return true
          }).slice(0, 12)
        )
        setMentionActive(0)
      } catch {
        if (!controller.signal.aborted) setMentionOptions([])
      } finally {
        if (!controller.signal.aborted) setMentionLoading(false)
      }
    }, 160)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [mentionOpen, mentionQuery, value])

  const syncMention = (text: string, cursor: number) => {
    const detected = detectEntityMentionAtCursor(text, cursor)
    if (!detected) {
      setMentionOpen(false)
      return
    }
    setMentionOpen(true)
    setMentionStart(detected.start)
    setMentionQuery(detected.query)
  }

  const insertMention = (option: SessionMentionOption) => {
    const before = value.slice(0, mentionStart)
    const after = value.slice(textareaRef.current?.selectionStart ?? value.length)
    const inserted = `@${option.label.replace(/\s+/g, ' ').trim()}`
    const next = `${before}${inserted} ${after.replace(/^\s*/, '')}`
    setValue(next)
    setMentions((prev) => {
      if (prev.some((item) => item.kind === option.kind && item.id === option.id)) return prev
      return [...prev, { kind: option.kind, id: option.id, name: option.label }]
    })
    setMentionOpen(false)
    queueMicrotask(() => {
      const el = textareaRef.current
      if (!el) return
      const pos = before.length + inserted.length + 1
      el.focus()
      el.setSelectionRange(pos, pos)
    })
  }

  const addFiles = async (files: FileList | File[]) => {
    const list = Array.from(files)
    if (!list.length) return
    if (attachments.length + list.length > Math.min(MAX_TURN_ATTACHMENTS, MAX_UPLOADED_DOCUMENT_COUNT)) {
      setAttachError('You can attach up to 5 files')
      return
    }
    setIsExtracting(true)
    setAttachError(null)
    try {
      for (const file of list) {
        const [extracted, vision] = await Promise.all([
          extractUploadedDocumentText(file),
          encodeImageForVision(file),
        ])
        if (!extracted.ok) {
          setAttachError(`${file.name}: ${extracted.error}`)
          return
        }
        setAttachments((prev) => [
          ...prev,
          {
            kind: attachmentKindFromFileName(file.name),
            name: file.name,
            text: extracted.text,
            mime_type: vision?.mime_type || file.type || undefined,
            previewUrl: previewUrlForFile(file),
            ...(vision ? { image_base64: vision.image_base64 } : {}),
          },
        ])
      }
    } finally {
      setIsExtracting(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const addLink = async () => {
    const url = linkUrl.trim()
    if (!url || isExtracting) return
    setIsExtracting(true)
    setAttachError(null)
    try {
      const res = await fetch('/api/exploration/attach-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      })
      const data = (await res.json().catch(() => ({}))) as { title?: string; text?: string; error?: string }
      const text = data.text?.trim()
      if (!res.ok || !text) {
        setAttachError(data.error ?? 'Could not attach that link')
        return
      }
      const title = data.title || url
      setAttachments((prev) => [
        ...prev,
        { kind: 'url', name: title, text, mime_type: 'text/html' },
      ])
      setLinkUrl('')
      setLinkOpen(false)
    } finally {
      setIsExtracting(false)
    }
  }

  const submit = () => {
    const text = value.trim()
    if (sessionClosed || sending || isExtracting || (!text && attachments.length === 0)) return
    const extras = { attachments, mentions }
    const started = onSend(text, extras)
    if (started === false) return
    setValue('')
    setAttachments([])
    setMentions([])
    setLinkOpen(false)
    setAttachError(null)
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionOpen && mentionOptions.length) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setMentionActive((i) => (i + 1) % mentionOptions.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setMentionActive((i) => (i - 1 + mentionOptions.length) % mentionOptions.length)
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        insertMention(mentionOptions[mentionActive] ?? mentionOptions[0])
        return
      }
    }
    if (e.key === 'Escape') {
      if (mentionOpen) {
        e.preventDefault()
        setMentionOpen(false)
        return
      }
      if (quotedSelection) {
        e.preventDefault()
        onClearQuote()
      }
      return
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault()
      submit()
      return
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit()
    }
  }

  const sendDisabled =
    sessionClosed || sending || isExtracting || (!value.trim() && attachments.length === 0)
  const showStop = sending && isStreaming && onStop
  const toolBusy = sessionClosed || sending || isExtracting || isTranscribing

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <AnimatePresence>
        {quotedSelection && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            style={{
              overflow: 'hidden',
              borderRadius: radii.sheet,
              border: `1px solid rgba(${colors.accentRgb}, 0.2)`,
              background: `rgba(${colors.accentRgb}, 0.06)`,
              padding: '10px 14px',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
              <span style={{ ...mind.label, fontSize: 9, color: mind.glow(0.7) }}>
                Replying to selection
              </span>
              <button
                type="button"
                onClick={onClearQuote}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: mind.grey,
                  fontSize: 10,
                  cursor: 'pointer',
                  fontFamily: 'Inter, sans-serif',
                }}
              >
                Clear
              </button>
            </div>
            <p
              style={{
                margin: 0,
                fontFamily: 'Inter, sans-serif',
                fontSize: 12,
                lineHeight: 1.55,
                color: colors.foregroundMuted,
                borderLeft: `2px solid rgba(${colors.accentRgb}, 0.35)`,
                paddingLeft: 10,
                maxHeight: 72,
                overflow: 'hidden',
              }}
            >
              {quotedSelection.text.slice(0, 220)}
              {quotedSelection.text.length > 220 ? '…' : ''}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {attachments.length > 0 && (
        <MessageAttachmentChips
          items={attachments}
          onRemove={(index) =>
            setAttachments((prev) => {
              const next = prev.filter((_, i) => i !== index)
              const removed = prev[index]
              if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl)
              return next
            })
          }
        />
      )}

      <div
        style={{
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: radii.sheet,
          background: 'rgba(14, 10, 28, 0.72)',
          border: '1px solid rgba(255,255,255,0.08)',
          overflow: 'hidden',
        }}
      >
        <SessionMentionPopover
          open={mentionOpen}
          query={mentionQuery}
          options={mentionOptions}
          loading={mentionLoading}
          activeIndex={mentionActive}
          anchorRef={textareaRef}
          onSelect={insertMention}
          onHoverIndex={setMentionActive}
        />
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(e) => {
            const next = e.target.value
            setValue(next)
            syncMention(next, e.target.selectionStart ?? next.length)
          }}
          onSelect={(e) => {
            const el = e.currentTarget
            syncMention(el.value, el.selectionStart ?? el.value.length)
          }}
          onKeyDown={handleKeyDown}
          disabled={sessionClosed || (sending && !showStop)}
          placeholder={sessionClosed ? 'This session has ended' : placeholder}
          rows={2}
          style={{
            width: '100%',
            minHeight: 'clamp(44px, 6vh, 64px)',
            maxHeight: 'clamp(80px, 18vh, 160px)',
            resize: 'none',
            background: 'transparent',
            border: 'none',
            outline: 'none',
            padding: '12px 18px 10px',
            color: colors.foreground,
            fontSize: 'clamp(13px, 3.5vw, 15px)',
            lineHeight: 1.7,
            fontFamily: 'Inter, sans-serif',
            boxSizing: 'border-box',
          }}
        />

        {linkOpen && (
          <div style={{ display: 'flex', gap: 6, padding: '0 12px 8px' }}>
            <input
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void addLink()
                }
                if (e.key === 'Escape') setLinkOpen(false)
              }}
              placeholder="https://"
              aria-label="Attach URL"
              style={{
                flex: 1,
                minWidth: 0,
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.1)',
                borderRadius: 8,
                color: colors.foreground,
                fontFamily: 'Inter, sans-serif',
                fontSize: 12,
                padding: '6px 8px',
                outline: 'none',
              }}
            />
            <button
              type="button"
              onClick={() => void addLink()}
              disabled={!linkUrl.trim() || isExtracting}
              style={{
                border: 'none',
                borderRadius: 8,
                padding: '6px 10px',
                background: 'rgba(139,92,246,0.2)',
                color: colors.accentLight,
                fontSize: 11,
                fontFamily: 'Inter, sans-serif',
                cursor: linkUrl.trim() ? 'pointer' : 'default',
              }}
            >
              Add
            </button>
          </div>
        )}

        {(attachError || sendError || isExtracting || sessionClosed) && (
          <p
            role="status"
            style={{
              margin: '0 12px 8px',
              fontSize: 10,
              fontFamily: 'Inter, sans-serif',
              color: attachError || sendError || sessionClosed ? 'rgba(239, 68, 68, 0.9)' : mind.grey,
            }}
          >
            {attachError ??
              sendError ??
              (sessionClosed
                ? 'This session has already ended. Start a new session to continue.'
                : 'Reading attachment…')}
          </p>
        )}

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 12px 10px',
            borderTop: '0.5px solid rgba(255,255,255,0.06)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <VoiceInputButton
              isRecording={isRecording}
              onClick={onVoice}
              disabled={sessionClosed || isTranscribing}
            />
            <button
              type="button"
              title="Attach link"
              aria-label="Attach link"
              disabled={toolBusy}
              onClick={() => setLinkOpen((open) => !open)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 32,
                height: 32,
                borderRadius: 8,
                border: linkOpen ? '1px solid rgba(139,92,246,0.4)' : '1px solid rgba(255,255,255,0.08)',
                background: linkOpen ? 'rgba(139,92,246,0.12)' : 'rgba(255,255,255,0.04)',
                cursor: toolBusy ? 'not-allowed' : 'pointer',
                opacity: toolBusy ? 0.45 : 1,
              }}
            >
              <LinkIcon size={15} color={linkOpen ? '#8b5cf6' : '#6b7a8d'} />
            </button>
            <button
              type="button"
              title="Attach file"
              aria-label="Attach file"
              disabled={toolBusy}
              onClick={() => fileRef.current?.click()}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 32,
                height: 32,
                borderRadius: 8,
                border: '1px solid rgba(255,255,255,0.08)',
                background: 'rgba(255,255,255,0.04)',
                cursor: toolBusy ? 'not-allowed' : 'pointer',
                opacity: toolBusy ? 0.45 : 1,
              }}
            >
              <PaperclipIcon size={15} color="#6b7a8d" />
            </button>
            <input
              ref={fileRef}
              type="file"
              hidden
              multiple
              accept={UPLOADED_DOCUMENT_ACCEPT}
              onChange={(e) => {
                if (e.target.files) void addFiles(e.target.files)
              }}
            />
            {(isRecording || isTranscribing || voiceError) && (
              <span
                role="status"
                style={{
                  fontSize: 10,
                  fontFamily: 'Inter, sans-serif',
                  color: voiceError || isRecording ? 'rgba(239, 68, 68, 0.9)' : mind.grey,
                  marginLeft: 4,
                }}
              >
                {voiceError ?? (isRecording ? 'Recording — tap to stop' : 'Transcribing…')}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {!isMobile && (
              <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.18)', fontFamily: 'Inter, sans-serif' }}>
                Enter send · @ pin · Esc clear
              </span>
            )}

            {showStop ? (
              <motion.button
                type="button"
                onClick={onStop}
                whileTap={{ scale: 0.95 }}
                style={{
                  padding: '6px 14px',
                  borderRadius: 999,
                  border: '1px solid rgba(239, 68, 68, 0.4)',
                  background: 'rgba(239, 68, 68, 0.12)',
                  color: 'rgba(239, 68, 68, 0.95)',
                  fontSize: 11,
                  fontFamily: 'Inter, sans-serif',
                  cursor: 'pointer',
                }}
              >
                Stop
              </motion.button>
            ) : (
              <motion.button
                type="button"
                onClick={submit}
                disabled={sendDisabled}
                whileHover={sendDisabled ? undefined : { scale: 1.05 }}
                whileTap={sendDisabled ? undefined : { scale: 0.95 }}
                animate={{ opacity: sendDisabled ? 0.35 : 1 }}
                transition={springs.snappy}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  border: `1px solid rgba(${colors.accentRgb}, ${sendDisabled ? '0.12' : '0.35'})`,
                  background: sendDisabled ? 'rgba(255,255,255,0.03)' : `rgba(${colors.accentRgb}, 0.14)`,
                  color: sendDisabled ? 'rgba(255,255,255,0.2)' : colors.accentLight,
                  cursor: sendDisabled ? 'default' : 'pointer',
                }}
              >
                {sending ? '···' : '→'}
              </motion.button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default memo(ExplorerComposer)
