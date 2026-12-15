'use client'

import { useState, useRef, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useAppStore } from '@/lib/stores/app-store'
import {
  accentAlpha,
  colors,
  exploration,
  explorationSurface,
  mind,
  radii,
} from '@/lib/design-tokens'
import { useMindWorkspace } from '@/lib/mind-workspace-context'
import type { ExplorerWelcome } from '@/lib/exploration/explorer-welcome'
import type { ExplorationWorkSections, ExplorationWorkItem } from '@/lib/exploration/work-items'
import type { ExplorationProjectCard } from '@/lib/exploration/projects'
import { humanizeThinkerReference } from '@/lib/exploration/projects'
import type { RecentExplorationSession } from '@/lib/data/fetch-recent-exploration-sessions'
import ProjectsHome from './ProjectsHome'
import WorkItemsHome from './WorkItemsHome'
import AllSessionsSection from './AllSessionsSection'
import ThreadInquiryPicker, { type InquiryChoice } from '@/app/(main)/threads/_components/ThreadInquiryPicker'
import VoiceInputButton from '@/components/exploration/VoiceInputButton'
import { LinkIcon, PaperclipIcon } from '@/app/(main)/dashboard/_components/Icons'
import {
  startVoiceRecording,
  transcribeRecording,
  type VoiceRecorderHandle,
} from '@/lib/speech/browser-record'
import {
  extractUploadedDocumentText,
  MAX_UPLOADED_DOCUMENT_COUNT,
  UPLOADED_DOCUMENT_ACCEPT,
} from '@/lib/uploaded-document'
import { detectEntityMentionAtCursor } from '@/app/(main)/dashboard/_components/EntityMentionPopover'
import {
  ATTACHED_SOURCE_WORKING_LINE,
  attachmentKindFromFileName,
  MAX_TURN_ATTACHMENTS,
  previewUrlForFile,
  type SessionAttachment,
  type SessionMention,
} from '@/lib/exploration/session-attachments'
import { encodeImageForVision } from '@/lib/exploration/encode-image-for-vision'
import { stashHomeTurnExtras } from '@/lib/exploration/session-chat-storage'
import {
  SessionMentionPopover,
  type SessionMentionOption,
} from '../[sessionId]/_components/SessionMentionPopover'
import MessageAttachmentChips from './MessageAttachmentChips'

type TopIdea = {
  id: string
  raw_content: string
  themes: string[] | null
  status: string | null
}

type PendingNotification = {
  id: string
  trigger_type: string
  trigger_context: Record<string, unknown>
  message: string
} | null

type Props = {
  userId: string
  displayName?: string | null
  projects: ExplorationProjectCard[]
  workSections: ExplorationWorkSections
  allSessions: RecentExplorationSession[]
  topIdeas: TopIdea[]
  pendingNotification: PendingNotification
  welcome: ExplorerWelcome
  ambientDigestSummary?: string | null
}

const compactAccentButton: React.CSSProperties = {
  padding: '6px 14px',
  borderRadius: radii.full,
  border: `1px solid rgba(${colors.accentRgb}, 0.3)`,
  background: `rgba(${colors.accentRgb}, 0.1)`,
  color: colors.accentLight,
  fontSize: 12,
  fontFamily: exploration.fontFamily,
  fontWeight: 500,
  cursor: 'pointer',
  transition: 'all 0.2s ease',
  letterSpacing: '0.01em',
}

const floatCard: React.CSSProperties = {
  ...mind.floatGlass,
}

const sectionLabelRow: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  marginBottom: 20,
}

const sectionLabelText: React.CSSProperties = {
  ...mind.label,
  margin: 0,
}

export default function ExplorerHome({
  userId,
  displayName,
  projects,
  workSections,
  allSessions,
  topIdeas,
  pendingNotification,
  welcome,
  ambientDigestSummary = null,
}: Props) {
  void userId
  const router = useRouter()
  const [thought, setThought] = useState('')
  const [loading, setLoading] = useState(false)
  const [threadLoading, setThreadLoading] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notifDismissed, setNotifDismissed] = useState(false)
  const [captureFocused, setCaptureFocused] = useState(false)
  const [isRecording, setIsRecording] = useState(false)
  const [isTranscribing, setIsTranscribing] = useState(false)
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
  const [askInquiry, setAskInquiry] = useState(false)
  const researchOffRef = useRef(false)
  const pendingStartRef = useRef<{
    entryAngle?: string
    ideaId?: string | null
    previousSessionId?: string
    projectId?: string | null
  } | null>(null)
  const { setGlow } = useMindWorkspace()
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const voiceRecorderRef = useRef<VoiceRecorderHandle | null>(null)

  useEffect(() => {
    const typing = Boolean(thought.trim()) || attachments.length > 0
    const active = typing || captureFocused
    if (!active) {
      setGlow({ thoughtLight: 0, glowOriginY: 0 })
      return
    }
    setGlow({
      thoughtLight: typing ? 0.42 : 0.24,
      glowOriginY: 0.06,
    })
  }, [thought, attachments.length, captureFocused, setGlow])

  useEffect(() => {
    return () => {
      voiceRecorderRef.current?.stop()
      voiceRecorderRef.current = null
    }
  }, [])

  const edges = useAppStore(s => s.edges)
  const connectionCounts = new Map<string, number>()
  for (const edge of edges) {
    connectionCounts.set(edge.source_idea_id, (connectionCounts.get(edge.source_idea_id) ?? 0) + 1)
    connectionCounts.set(edge.target_idea_id, (connectionCounts.get(edge.target_idea_id) ?? 0) + 1)
  }

  const handleStartSession = async (
    entryAngle?: string,
    ideaId?: string | null,
    previousSessionId?: string,
    projectId?: string | null,
    filing?: InquiryChoice | null
  ) => {
    const fromHomeComposer = entryAngle === undefined
    if (fromHomeComposer && (isExtracting || isTranscribing)) return
    const angle =
      (entryAngle ?? thought.trim()) ||
      (fromHomeComposer && attachments.length ? ATTACHED_SOURCE_WORKING_LINE : '')
    if (!angle || loading) return
    const unbound = !ideaId && !previousSessionId
    if (unbound && filing === undefined && !researchOffRef.current) {
      pendingStartRef.current = { entryAngle, ideaId, previousSessionId, projectId }
      setAskInquiry(true)
      return
    }
    setAskInquiry(false)
    setLoading(true)
    setError(null)
    try {
      let boundIdeaId = ideaId ?? null
      let boundAngle = angle
      let boundType: 'free' | 'question' = 'free'
      if (filing?.newTitle) {
        const created = await fetch('/api/threads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ title: filing.newTitle }),
        })
        const createdBody = (await created.json()) as { thread?: { id?: string }; error?: string }
        if (!created.ok || !createdBody.thread?.id) {
          throw new Error(createdBody.error ?? 'Could not start an inquiry')
        }
        await fetch(`/api/threads/${createdBody.thread.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'set_working_question', workingQuestion: angle }),
        })
        boundType = 'question'
      } else if (filing?.threadId) {
        const detail = await fetch(`/api/threads/${filing.threadId}`, { cache: 'no-store' })
        const detailBody = (await detail.json()) as {
          thread?: { working_question?: string | null }
          timeline?: Array<{ idea_id: string }>
        }
        const timeline = detailBody.timeline ?? []
        boundIdeaId = timeline.length ? timeline[timeline.length - 1]!.idea_id : null
        if (detailBody.thread?.working_question?.trim()) boundType = 'question'
      }
      const response = await fetch('/api/exploration/sessions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entry_angle: boundAngle,
          entry_type: boundType,
          idea_id: boundIdeaId,
          previous_session_id: previousSessionId ?? null,
          project_id: projectId ?? null,
        }),
      })
      if (!response.ok) throw new Error('Failed to start session')
      const data = await response.json()
      if (fromHomeComposer) {
        stashHomeTurnExtras(data.session_id, { attachments, mentions })
      }
      router.push(`/exploration/${data.session_id}`)
    } catch (err) {
      console.error('[ExplorerHome] failed to start session:', err)
      setError('Something went wrong. Try again.')
      setLoading(false)
    }
  }

  const handleDismissNotification = async () => {
    setNotifDismissed(true)
    if (pendingNotification) {
      await fetch(`/api/exploration/notifications/${pendingNotification.id}/dismiss`, { method: 'POST' }).catch(() => {})
    }
  }

  // Transcribed speech only fills the field — starting the session stays manual.
  const handleVoice = () => {
    if (isTranscribing) return
    if (isRecording) {
      voiceRecorderRef.current?.stop()
      return
    }
    setError(null)
    void (async () => {
      const handle = await startVoiceRecording({
        onRecorded: async (recording) => {
          voiceRecorderRef.current = null
          setIsRecording(false)
          setIsTranscribing(true)
          const result = await transcribeRecording(recording)
          setIsTranscribing(false)
          if (result.ok) {
            setThought((prev) => (prev ? prev + ' ' + result.text : result.text))
          } else {
            setError(result.error)
          }
        },
        onError: (message) => {
          voiceRecorderRef.current = null
          setIsRecording(false)
          setError(message)
        },
      })
      if (!handle) return
      voiceRecorderRef.current = handle
      setIsRecording(true)
    })()
  }

  const handleOpenProject = async (project: ExplorationProjectCard) => {
    if (project.activeSessionId) {
      router.push(`/exploration/${project.activeSessionId}`)
      return
    }

    if (threadLoading) return
    setThreadLoading(project.id)
    try {
      const angle =
        humanizeThinkerReference(project.thesis?.trim() || '', displayName) ||
        humanizeThinkerReference(project.open_questions[0]?.trim() || '', displayName) ||
        `Continue: ${humanizeThinkerReference(project.title, displayName)}`
      await handleStartSession(angle, null, undefined, project.id)
    } catch {
      setThreadLoading(null)
    }
  }

  const handleOpenWorkItem = async (item: ExplorationWorkItem) => {
    if (item.status === 'ready') {
      if (threadLoading) return
      setThreadLoading(item.id)
      try {
        await handleStartSession(item.entryAngle, item.ideaId, item.sessionId)
      } catch {
        setThreadLoading(null)
      }
      return
    }
    router.push(`/exploration/${item.sessionId}`)
  }

  useEffect(() => {
    if (!mentionOpen) return
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setMentionLoading(true)
      try {
        const params = new URLSearchParams({ q: mentionQuery, draft: thought })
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
  }, [mentionOpen, mentionQuery, thought])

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
    const before = thought.slice(0, mentionStart)
    const after = thought.slice(textareaRef.current?.selectionStart ?? thought.length)
    const inserted = `@${option.label.replace(/\s+/g, ' ').trim()}`
    const next = `${before}${inserted} ${after.replace(/^\s*/, '')}`
    setThought(next)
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
    setError(null)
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
    setError(null)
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

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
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
      if (linkOpen) {
        e.preventDefault()
        setLinkOpen(false)
      }
      return
    }
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void handleStartSession()
    }
  }

  const toolBusy = loading || isExtracting || isTranscribing
  const canSubmit = (Boolean(thought.trim()) || attachments.length > 0) && !loading && !isExtracting

  return (
    <div style={{ ...exploration.content, margin: '0 auto', paddingTop: 40 }}>
      {pendingNotification && !notifDismissed && !welcome.suppressNotificationBanner && (
        <div
          style={{
            marginBottom: 40,
            padding: '16px 20px',
            borderRadius: radii.lg,
            background: explorationSurface(0.8),
            border: `1px solid ${accentAlpha(0.2)}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1 }}>
            <div
              style={{
                width: 6,
                height: 6,
                borderRadius: '50%',
                background: colors.accent,
                flexShrink: 0,
                boxShadow: `0 0 8px ${accentAlpha(0.6)}`,
              }}
            />
            <p style={{ fontSize: 14, color: colors.accentMuted, margin: 0, lineHeight: 1.5 }}>
              {pendingNotification.message}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => {
                const ctx = pendingNotification.trigger_context
                const angle = (ctx.idea_a as string) ?? (ctx.top_insight as string) ?? pendingNotification.message
                void handleStartSession(angle)
              }}
              style={{
                padding: '6px 14px',
                borderRadius: radii.sm,
                border: `1px solid ${accentAlpha(0.4)}`,
                background: accentAlpha(0.15),
                color: colors.accentLight,
                fontSize: 12,
                fontFamily: exploration.fontFamily,
                cursor: 'pointer',
              }}
            >
              Explore this
            </button>
            <button
              type="button"
              onClick={handleDismissNotification}
              style={{
                padding: '6px 10px',
                borderRadius: radii.sm,
                border: `1px solid ${colors.borderGhost}`,
                background: 'none',
                color: colors.slateGhost,
                fontSize: 12,
                fontFamily: exploration.fontFamily,
                cursor: 'pointer',
              }}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div style={{ marginBottom: 64, width: '100%' }}>
        <p style={exploration.heroEyebrow}>Explorer</p>
        <h1 style={exploration.heroTitle}>{welcome.lead}</h1>
        {welcome.detail && (
          <p
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: welcome.hasMemory ? 15 : 13,
              fontWeight: 400,
              color: welcome.hasMemory ? colors.bodyAlt : colors.foregroundMuted,
              lineHeight: 1.75,
              maxWidth: 680,
              margin: '0 0 28px',
            }}
          >
            {welcome.detail}
          </p>
        )}
        {ambientDigestSummary && (
          <p
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
              fontWeight: 400,
              color: colors.foregroundSubtle,
              lineHeight: 1.6,
              maxWidth: 680,
              margin: welcome.detail ? '0 0 28px' : '0 0 28px',
            }}
          >
            Since you were last here — {ambientDigestSummary}
          </p>
        )}

        {/* Capture input — primary light source */}
        <div style={{ position: 'relative' }}>
          <div
            className="mind-input-glow"
            aria-hidden
            style={{
              background: `radial-gradient(ellipse at 50% 80%, ${mind.glow(0.14 + (thought.trim() || attachments.length ? 0.2 : captureFocused ? 0.1 : 0))} 0%, transparent 62%)`,
              opacity: thought.trim() || attachments.length || captureFocused ? 1 : 0.4,
            }}
          />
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
          data-walkthrough="explorer-capture"
          style={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            ...mind.inputGlass(captureFocused || Boolean(thought.trim()) || attachments.length > 0),
            transition: 'box-shadow 0.3s ease, border-color 0.3s ease',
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
            autoFocus
            value={thought}
            onChange={e => {
              const next = e.target.value
              setThought(next)
              syncMention(next, e.target.selectionStart ?? next.length)
            }}
            onSelect={e => {
              const el = e.currentTarget
              syncMention(el.value, el.selectionStart ?? el.value.length)
            }}
            onKeyDown={handleComposerKeyDown}
            placeholder={welcome.prompt}
            rows={3}
            style={{
              width: '100%',
              minHeight: 100,
              maxHeight: 220,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              resize: 'none',
              padding: '20px 24px 12px',
              fontFamily: 'Inter, sans-serif',
              fontSize: 16,
              color: colors.hero,
              lineHeight: 1.75,
              boxSizing: 'border-box',
              display: 'block',
              overflowY: 'auto',
            }}
            onFocus={() => setCaptureFocused(true)}
            onBlur={() => setCaptureFocused(false)}
          />

          {linkOpen && (
            <div style={{ display: 'flex', gap: 6, padding: '0 16px 8px' }}>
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

          {(attachError || isExtracting) && (
            <p
              role="status"
              style={{
                margin: '0 16px 8px',
                fontSize: 11,
                fontFamily: 'Inter, sans-serif',
                color: attachError ? colors.danger : 'rgba(255,255,255,0.4)',
              }}
            >
              {attachError ?? 'Reading attachment…'}
            </p>
          )}

          {/* Bottom toolbar — in flow so text can never overlap controls */}
          <div
            style={{
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 16px 14px',
              borderTop: '0.5px solid rgba(255,255,255,0.05)',
              background: 'rgba(14, 12, 26, 0.55)',
            }}
          >
            {/* Left icons */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <VoiceInputButton
                isRecording={isRecording}
                onClick={handleVoice}
                disabled={isTranscribing}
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
              {(isRecording || isTranscribing) && (
                <span
                  role="status"
                  style={{
                    fontSize: 11,
                    fontFamily: 'Inter, sans-serif',
                    color: isRecording ? colors.danger : 'rgba(255,255,255,0.4)',
                  }}
                >
                  {isRecording ? 'Recording — tap to stop' : 'Transcribing…'}
                </span>
              )}
            </div>

            {/* Right — submit */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <button
                type="button"
                onClick={() => void handleStartSession()}
                disabled={!canSubmit}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '7px 16px',
                  borderRadius: radii.full,
                  border: `1px solid rgba(${colors.accentRgb}, ${canSubmit ? '0.4' : '0.15'})`,
                  background: canSubmit
                    ? `rgba(${colors.accentRgb}, 0.15)`
                    : 'transparent',
                  color: canSubmit ? colors.accentLight : 'rgba(255,255,255,0.2)',
                  fontSize: 13,
                  fontFamily: 'Inter, sans-serif',
                  fontWeight: 500,
                  cursor: canSubmit ? 'pointer' : 'default',
                  transition: 'all 0.2s ease',
                }}
                onMouseEnter={e => {
                  if (!canSubmit) return
                  e.currentTarget.style.background = `rgba(${colors.accentRgb}, 0.25)`
                  e.currentTarget.style.borderColor = `rgba(${colors.accentRgb}, 0.6)`
                }}
                onMouseLeave={e => {
                  if (!canSubmit) return
                  e.currentTarget.style.background = `rgba(${colors.accentRgb}, 0.15)`
                  e.currentTarget.style.borderColor = `rgba(${colors.accentRgb}, 0.4)`
                }}
              >
                {loading ? '· · ·' : (
                  <>
                    Begin exploring
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="5" y1="12" x2="19" y2="12"/>
                      <polyline points="12 5 19 12 12 19"/>
                    </svg>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
        </div>

        {askInquiry && (
          <ThreadInquiryPicker
            open
            title="Add this conversation to a thread"
            createLabel="Create thread and start"
            busy={loading}
            onCancel={() => setAskInquiry(false)}
            onUnavailable={() => {
              researchOffRef.current = true
              setAskInquiry(false)
              const pending = pendingStartRef.current
              pendingStartRef.current = null
              void handleStartSession(
                pending?.entryAngle,
                pending?.ideaId,
                pending?.previousSessionId,
                pending?.projectId,
                null
              )
            }}
            onChoose={(choice) => {
              const pending = pendingStartRef.current
              pendingStartRef.current = null
              void handleStartSession(
                pending?.entryAngle,
                pending?.ideaId,
                pending?.previousSessionId,
                pending?.projectId,
                choice
              )
            }}
          />
        )}
        {error && (
          <p style={{ fontSize: 13, color: colors.danger, margin: '10px 0 0', paddingLeft: 4 }}>{error}</p>
        )}
      </div>

      <ProjectsHome
        projects={projects}
        loadingId={threadLoading}
        displayName={displayName}
        onContinue={(project) => void handleOpenProject(project)}
      />

      <WorkItemsHome
        sections={workSections}
        loadingId={threadLoading}
        onContinue={(item) => void handleOpenWorkItem(item)}
      />

      <AllSessionsSection sessions={allSessions} />

      {topIdeas.length > 0 && (
        <div data-walkthrough="explorer-top-ideas">
          <div style={sectionLabelRow}>
            <p style={sectionLabelText}>Live in your graph</p>
            <div style={{ height: 0.5, background: 'rgba(255,255,255,0.06)', flex: 1, marginLeft: 16 }} />
          </div>
          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
            {topIdeas.map(idea => {
              const count = connectionCounts.get(idea.id) ?? 0
              return (
                <div
                  key={idea.id}
                  style={{
                    ...floatCard,
                    borderRadius: radii.lg,
                    flex: '1 1 280px',
                    maxWidth: 320,
                    padding: '16px 18px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                    transition: 'transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease',
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.transform = 'translateY(-3px)'
                    e.currentTarget.style.boxShadow = `0 16px 44px rgba(0,0,0,0.52), inset 0 1px 0 rgba(255,255,255,0.09)`
                    e.currentTarget.style.borderColor = mind.glow(0.28)
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.transform = 'translateY(0)'
                    e.currentTarget.style.boxShadow = mind.floatGlass.boxShadow as string
                    e.currentTarget.style.borderColor = mind.floatGlass.border as string
                  }}
                >
                  <p
                    style={{
                      fontSize: 14,
                      color: colors.bodyAlt,
                      margin: 0,
                      lineHeight: 1.55,
                      display: '-webkit-box',
                      WebkitLineClamp: 3,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                  >
                    {idea.raw_content}
                  </p>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: 11,
                        color: colors.foregroundSubtle,
                      }}
                    >
                      {count} connections
                    </span>
                    {idea.themes && idea.themes.length > 0 && (
                      <span
                        style={{
                          padding: '2px 8px',
                          borderRadius: 20,
                          background: 'rgba(139,92,246,0.1)',
                          border: '1px solid rgba(139,92,246,0.2)',
                          fontSize: 10,
                          color: colors.accentMuted,
                          fontFamily: 'Inter, sans-serif',
                        }}
                      >
                        {idea.themes[0]}
                      </span>
                    )}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', marginTop: 'auto' }}>
                    <button
                      type="button"
                      onClick={() => void handleStartSession(idea.raw_content, idea.id)}
                      disabled={loading}
                      style={{
                        ...compactAccentButton,
                        border: `1px solid ${accentAlpha(0.2)}`,
                        background: accentAlpha(0.06),
                        color: accentAlpha(0.7),
                        cursor: loading ? 'default' : 'pointer',
                      }}
                      onMouseEnter={e => {
                        if (loading) return
                        e.currentTarget.style.background = accentAlpha(0.12)
                        e.currentTarget.style.color = colors.accentLight
                      }}
                      onMouseLeave={e => {
                        if (loading) return
                        e.currentTarget.style.background = accentAlpha(0.06)
                        e.currentTarget.style.color = accentAlpha(0.7)
                      }}
                    >
                      Explore
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
