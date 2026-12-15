'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AnimatePresence, motion } from 'framer-motion'
import { submitUnifiedCapture } from '@/app/actions/unified-capture'
import { springs } from '@/lib/animation-config'
import { colors, dashboard, glass } from '@/lib/design-tokens'
import { MicIcon, LinkIcon, PaperclipIcon, ArrowUpIcon, LayersIcon } from './Icons'
import { toast } from 'sonner'
import {
  extractUploadedDocumentText,
  isAcceptedUploadedDocument,
  MAX_UPLOADED_DOCUMENT_COUNT,
  UPLOADED_DOCUMENT_ACCEPT,
} from '@/lib/uploaded-document'
import { uploadToTempStorage } from '@/lib/storage-upload'
import {
  analyzeFileCapture,
  captureFileAsSingle,
  confirmFileCapture,
} from '@/app/actions/capture-file'
import type { FileCaptureConfirmInput } from '@/lib/capture/file-capture-types'
import type { CaptureRouteIntent } from '@/lib/capture/resolve-confirm-gate'
import { CaptureReviewPanel, type CaptureReviewPreview } from './CaptureReviewPanel'
import { RouteIntentToggle } from './RouteIntentToggle'
import { ThreadConfirmPanel } from './ThreadConfirmPanel'
import ThreadInquiryPicker, { type InquiryChoice } from '@/app/(main)/threads/_components/ThreadInquiryPicker'
import { THREAD_CONFIRM_HOLD_MS } from '@/lib/threads/constants'
import {
  CaptureTurnCard,
  type CaptureTurnPhase,
} from './CaptureTurnCard'
import {
  detectEntityMentionAtCursor,
  EntityMentionPopover,
  type EntityMentionOption,
} from './EntityMentionPopover'
import type { ResolvedEntityMention } from '@/lib/entities/types'

export type CaptureBarProps = {
  onCaptured: (ideaId: string, content: string) => void
  /** Secondary capture on dashboard for returning users — not cinematic. */
  variant?: 'default' | 'compact'
}

type CaptureTurnItem = {
  id: string
  content: string
  phase: CaptureTurnPhase
  ideaId?: string
  sessionId?: string
  error?: string | null
}

export function CaptureBar({ onCaptured, variant = 'default' }: CaptureBarProps) {
  const router = useRouter()
  const compact = variant === 'compact'
  const [content, setContent] = useState('')
  const [isMarkedAsProject, setIsMarkedAsProject] = useState(false)
  const [projectName, setProjectName] = useState('')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [mode, setMode] = useState<'text' | 'voice' | 'link'>('text')
  const [isRecording, setIsRecording] = useState(false)
  const [isTranscribing, setIsTranscribing] = useState(false)
  const [linkUrl, setLinkUrl] = useState('')
  const [isProcessingUrl, setIsProcessingUrl] = useState(false)
  const [urlIdeas, setUrlIdeas] = useState<string[]>([])
  const [selectedIdeas, setSelectedIdeas] = useState<Set<number>>(() => new Set())
  const [urlRouteIntents, setUrlRouteIntents] = useState<CaptureRouteIntent[]>([])
  const [isCapturingIdeas, setIsCapturingIdeas] = useState(false)
  const [urlTier, setUrlTier] = useState<'full' | 'preference' | 'generic' | null>(null)
  const [sourceUrl, setSourceUrl] = useState('')
  const [isFocused, setIsFocused] = useState(false)
  const [threadConfirmIdeaId, setThreadConfirmIdeaId] = useState<string | null>(null)
  const [turns, setTurns] = useState<CaptureTurnItem[]>([])
  const [isExtractingFile, setIsExtractingFile] = useState(false)
  const [attachError, setAttachError] = useState<string | null>(null)
  const [fileReviewLoading, setFileReviewLoading] = useState(false)
  const [fileReviewError, setFileReviewError] = useState<string | null>(null)
  const [fileReviewEmpty, setFileReviewEmpty] = useState(false)
  const [fileReviewPreview, setFileReviewPreview] = useState<CaptureReviewPreview | null>(null)
  const [fileSourceText, setFileSourceText] = useState('')
  const [fullDocumentFile, setFullDocumentFile] = useState<File | null>(null)
  const [sourceChoiceFile, setSourceChoiceFile] = useState<File | null>(null)
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false)
  const [fullDocumentInstruction, setFullDocumentInstruction] = useState<string | undefined>()
  const [fullDocumentStatus, setFullDocumentStatus] = useState<string | null>(null)
  const [pendingFiles, setPendingFiles] = useState<File[] | null>(null)
  const [showMultiFileChoice, setShowMultiFileChoice] = useState(false)
  const [isConfirmingFileCapture, setIsConfirmingFileCapture] = useState(false)
  const [isDragOver, setIsDragOver] = useState(false)
  const [pendingEntities, setPendingEntities] = useState<ResolvedEntityMention[]>([])
  const [mentionOpen, setMentionOpen] = useState(false)
  const [mentionQuery, setMentionQuery] = useState('')
  const [mentionStart, setMentionStart] = useState<number | null>(null)
  const [mentionResults, setMentionResults] = useState<EntityMentionOption[]>([])
  const [mentionSuggested, setMentionSuggested] = useState<EntityMentionOption[]>([])
  const [mentionMatches, setMentionMatches] = useState<EntityMentionOption[]>([])
  const [mentionLoading, setMentionLoading] = useState(false)
  const [mentionActiveIndex, setMentionActiveIndex] = useState(0)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const mentionFetchRef = useRef(0)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragDepthRef = useRef(0)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const audioChunksRef = useRef<Blob[]>([])
  const attachErrorTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const fullDocumentPollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const fullDocumentProcessingRef = useRef(false)
  const explorerHoldTimersRef = useRef<
    Map<string, { timer: ReturnType<typeof setTimeout>; sessionId: string }>
  >(new Map())

  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [content])

  useEffect(() => {
    const timers = explorerHoldTimersRef.current
    return () => {
      for (const hold of timers.values()) clearTimeout(hold.timer)
      timers.clear()
    }
  }, [])

  useEffect(() => {
    return () => {
      if (attachErrorTimeoutRef.current) clearTimeout(attachErrorTimeoutRef.current)
      if (fullDocumentPollRef.current) clearInterval(fullDocumentPollRef.current)
    }
  }, [])

  useEffect(() => {
    if (!mentionOpen) return
    const fetchId = ++mentionFetchRef.current
    setMentionLoading(true)
    const draftForSuggest = content.replace(
      /(?:^|[\s([{<"'])@[^\s@]*$/m,
      (m) => m.replace(/@[^\s@]*$/, '')
    )
    const timer = setTimeout(async () => {
      try {
        const res = await fetch('/api/entities/suggest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ draft: draftForSuggest, q: mentionQuery }),
        })
        if (!res.ok) {
          // Table missing / server error — still allow Create from typed query
          if (fetchId !== mentionFetchRef.current) return
          setMentionSuggested([])
          setMentionMatches([])
          setMentionResults([])
          return
        }
        const data = (await res.json()) as {
          suggested?: EntityMentionOption[]
          matches?: EntityMentionOption[]
        }
        if (fetchId !== mentionFetchRef.current) return
        const suggested = data.suggested ?? []
        const matches = data.matches ?? []
        setMentionSuggested(suggested)
        setMentionMatches(matches)
        setMentionResults([...suggested, ...matches])
        setMentionActiveIndex(0)
      } catch {
        if (fetchId === mentionFetchRef.current) {
          setMentionSuggested([])
          setMentionMatches([])
          setMentionResults([])
        }
      } finally {
        if (fetchId === mentionFetchRef.current) setMentionLoading(false)
      }
    }, 120)
    return () => clearTimeout(timer)
  }, [mentionOpen, mentionQuery, content])

  function closeMention() {
    setMentionOpen(false)
    setMentionQuery('')
    setMentionStart(null)
    setMentionResults([])
    setMentionSuggested([])
    setMentionMatches([])
    setMentionActiveIndex(0)
  }

  function syncMentionFromCursor(text: string, cursor: number) {
    const hit = detectEntityMentionAtCursor(text, cursor)
    if (!hit) {
      closeMention()
      return
    }
    setMentionOpen(true)
    setMentionStart(hit.start)
    setMentionQuery(hit.query)
  }

  function insertEntityMention(entity: EntityMentionOption) {
    if (mentionStart == null) return
    const el = textareaRef.current
    const cursor = el?.selectionStart ?? content.length
    const before = content.slice(0, mentionStart)
    const after = content.slice(cursor)
    // @ is only the picker signal — insert the bare name into the thought
    const insertion = entity.name
    const needsSpace = !(after.startsWith(' ') || after === '')
    const next = `${before}${insertion}${needsSpace ? ` ${after}` : after}`
    setContent(next)
    setPendingEntities((prev) => {
      if (prev.some((p) => p.id === entity.id)) return prev
      return [
        ...prev,
        {
          id: entity.id,
          name: entity.name,
          entity_type: entity.entity_type,
        },
      ]
    })
    closeMention()
    requestAnimationFrame(() => {
      const node = textareaRef.current
      if (!node) return
      const pos = before.length + insertion.length + (needsSpace ? 1 : 0)
      node.focus()
      node.setSelectionRange(pos, pos)
    })
  }

  async function createAndInsertEntity(name: string) {
    try {
      const res = await fetch('/api/entities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, entity_type: 'person' }),
      })
      if (!res.ok) {
        toast.error('Could not create entity')
        return
      }
      const data = (await res.json()) as { entity?: EntityMentionOption }
      if (!data.entity) {
        toast.error('Could not create entity')
        return
      }
      insertEntityMention(data.entity)
    } catch {
      toast.error('Could not create entity')
    }
  }

  function showAttachError(message: string) {
    setAttachError(message)
    if (attachErrorTimeoutRef.current) clearTimeout(attachErrorTimeoutRef.current)
    attachErrorTimeoutRef.current = setTimeout(() => {
      setAttachError(null)
      attachErrorTimeoutRef.current = null
    }, 4000)
  }

  function resetFileReview() {
    setFileReviewLoading(false)
    setFileReviewError(null)
    setFileReviewEmpty(false)
    setFileReviewPreview(null)
    setFileSourceText('')
    setFullDocumentFile(null)
    setFullDocumentInstruction(undefined)
    setFullDocumentStatus(null)
    setPendingFiles(null)
    setShowMultiFileChoice(false)
    setIsConfirmingFileCapture(false)
    if (fullDocumentPollRef.current) {
      clearInterval(fullDocumentPollRef.current)
      fullDocumentPollRef.current = null
    }
    fullDocumentProcessingRef.current = false
  }

  function handleAttachClick() {
    resetFileReview()
    fileInputRef.current?.click()
  }

  function hasFileDrag(e: React.DragEvent) {
    return Array.from(e.dataTransfer.types).includes('Files')
  }

  function handleDragEnter(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    if (!hasFileDrag(e) || isExtractingFile) return
    dragDepthRef.current += 1
    if (dragDepthRef.current === 1) setIsDragOver(true)
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    if (!hasFileDrag(e) || isExtractingFile) return
    e.dataTransfer.dropEffect = 'copy'
    if (!isDragOver) setIsDragOver(true)
  }

  function handleDragLeave(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) setIsDragOver(false)
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current = 0
    setIsDragOver(false)
    const files = Array.from(e.dataTransfer.files ?? [])
    if (files.length === 0) return
    void queueAttachedFiles(files)
  }

  function queueAttachedFiles(files: File[]) {
    if (isExtractingFile) return

    if (files.length > MAX_UPLOADED_DOCUMENT_COUNT) {
      showAttachError('Maximum 5 files at a time. Please select up to 5.')
      return
    }

    const invalid = files.find((file) => !isAcceptedUploadedDocument(file))
    if (invalid) {
      showAttachError('Unsupported file type in selection')
      return
    }

    resetFileReview()

    if (files.length === 1) {
      setSourceChoiceFile(files[0])
      return
    }

    setPendingFiles(files)
    setShowMultiFileChoice(true)
  }

  async function fileWholeDocument(choice: InquiryChoice | null) {
    const file = sourceChoiceFile
    if (!file) return
    const formData = new FormData()
    formData.set('file', file)
    formData.set('mode', 'source')
    if (choice?.threadId) formData.set('thread_id', choice.threadId)
    if (choice?.newTitle) formData.set('new_thread_title', choice.newTitle)
    setIsExtractingFile(true)
    try {
      const res = await fetch('/api/import', { method: 'POST', body: formData })
      const data = (await res.json()) as { error?: string; thread_id?: string | null; idea_id?: string }
      if (!res.ok) throw new Error(data.error ?? 'Could not keep this document')
      setSourceChoiceFile(null)
      if (data.thread_id) {
        const idea = data.idea_id ? `&idea=${encodeURIComponent(data.idea_id)}` : ''
        router.push(`/threads?thread=${encodeURIComponent(data.thread_id)}${idea}`)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not keep this document')
    } finally {
      setIsExtractingFile(false)
    }
  }

  async function processAttachedFiles(files: File[], mode: 'merged' | 'separate') {
    if (isExtractingFile) return

    setShowMultiFileChoice(false)
    setPendingFiles(null)
    setIsExtractingFile(true)
    setAttachError(null)
    resetFileReview()

    const instruction = content.trim() || undefined

    try {
      const extracted: Array<{ fileName: string; content: string }> = []

      for (const file of files) {
        const result = await extractUploadedDocumentText(file, { instruction })
        if (!result.ok) {
          showAttachError(`${file.name}: ${result.error}`)
          return
        }
        extracted.push({ fileName: file.name, content: result.text })
      }

      const sections = mode === 'separate' ? extracted : []

      const mergedText =
        mode === 'merged'
          ? extracted.map((entry) => entry.content).join('\n\n---\n\n')
          : extracted
              .map((entry) => `=== FILE: ${entry.fileName} ===\n${entry.content}`)
              .join('\n\n')

      setFileSourceText(mergedText)
      setFileReviewLoading(true)

      const analysis = await analyzeFileCapture(mergedText, isMarkedAsProject, instruction)

      if (!analysis.ok) {
        if (analysis.empty) {
          setFileReviewEmpty(true)
        } else {
          setFileReviewError(analysis.error)
        }
        return
      }

      setContent('')
      setFullDocumentFile(analysis.truncationNote && files.length === 1 ? files[0] : null)
      setFullDocumentInstruction(analysis.truncationNote && files.length === 1 ? instruction : undefined)
      setFileReviewPreview({
        caseType: analysis.caseType,
        idea_domain: analysis.idea_domain,
        domain_field: analysis.domain_field,
        parentSummary: analysis.parentSummary,
        project_name: analysis.project_name,
        truncationNote: analysis.truncationNote,
        fileSections: mode === 'separate' && sections.length > 1 ? sections : undefined,
        items: analysis.items.map((item, index) => ({
          key: `preview-${index}`,
          content: item.content,
          decomposition_order: item.decomposition_order,
          dimension_label: item.dimension_label,
          potential_bucket: item.potential_bucket,
          routeIntent: 'capture' as const,
        })),
      })
    } catch {
      setFileReviewError('Failed to analyse file')
    } finally {
      setIsExtractingFile(false)
      setFileReviewLoading(false)
    }
  }

  async function pollFullDocumentJob(jobId: string, fileName: string): Promise<boolean> {
    const res = await fetch(`/api/document-jobs/${encodeURIComponent(jobId)}`, {
      cache: 'no-store',
    })
    const data = (await res.json().catch(() => ({}))) as {
      job?: {
        status?: string
        error_message?: string | null
        chunks_completed?: number
        total_chunks?: number
        processing_note?: string | null
      }
      candidates?: Array<{
        raw_content: string
        dimension_label?: string | null
        potential_bucket?: 'high' | 'worth_developing' | 'low'
      }>
      error?: string
    }

    if (!res.ok) {
      throw new Error(data.error ?? 'Failed to check document progress')
    }

    const status = data.job?.status ?? 'queued'
    const completed = data.job?.chunks_completed ?? 0
    const total = data.job?.total_chunks ?? 0
    setFullDocumentStatus(
      total > 0
        ? `${status.replaceAll('_', ' ')} (${completed}/${total})`
        : status.replaceAll('_', ' ')
    )

    if (status === 'failed') {
      throw new Error(data.job?.error_message ?? 'Full document processing failed')
    }

    if (status !== 'ready_for_review') return false

    if (fullDocumentPollRef.current) {
      clearInterval(fullDocumentPollRef.current)
      fullDocumentPollRef.current = null
    }

    const candidates = data.candidates ?? []
    if (candidates.length === 0) {
      setFileReviewPreview(null)
      setFileReviewEmpty(true)
      setFullDocumentStatus(null)
      setFullDocumentFile(null)
      setFullDocumentInstruction(undefined)
      return true
    }

    setFileSourceText(`Full document import: ${fileName}`)
    setFileReviewPreview({
      caseType: 'independent',
      idea_domain: 'professional',
      domain_field: 'general',
      truncationNote: data.job?.processing_note ?? undefined,
      items: candidates.map((candidate, index) => ({
        key: `full-document-${index}`,
        content: candidate.raw_content,
        decomposition_order: index + 1,
        dimension_label: candidate.dimension_label ?? undefined,
        potential_bucket: candidate.potential_bucket ?? 'high',
        routeIntent: 'capture' as const,
      })),
    })
    setFullDocumentStatus(null)
    setFullDocumentFile(null)
    setFullDocumentInstruction(undefined)
    return true
  }

  async function processFullDocumentBatch(jobId: string) {
    const res = await fetch(`/api/document-jobs/${encodeURIComponent(jobId)}/process`, {
      method: 'POST',
    })
    const data = (await res.json().catch(() => ({}))) as { error?: string }
    if (!res.ok) {
      throw new Error(data.error ?? 'Failed to process document batch')
    }
  }

  async function tickFullDocumentJob(jobId: string, fileName: string): Promise<boolean> {
    if (fullDocumentProcessingRef.current) return false
    fullDocumentProcessingRef.current = true

    try {
      await processFullDocumentBatch(jobId)
      return await pollFullDocumentJob(jobId, fileName)
    } finally {
      fullDocumentProcessingRef.current = false
    }
  }

  async function processFullDocument() {
    if (!fullDocumentFile || isExtractingFile) return

    setIsExtractingFile(true)
    setFullDocumentStatus('uploading')
    setFileReviewError(null)

    try {
      const uploadResult = await uploadToTempStorage(fullDocumentFile)
      if (!uploadResult.ok) throw new Error(uploadResult.error)

      const res = await fetch('/api/document-jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storagePath: uploadResult.storagePath,
          fileName: uploadResult.fileName,
          mimeType: fullDocumentFile.type,
          fileSizeBytes: fullDocumentFile.size,
          instruction: fullDocumentInstruction,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as { job_id?: string; error?: string }
      if (!res.ok || !data.job_id) {
        throw new Error(data.error ?? 'Failed to start full document processing')
      }

      setFullDocumentStatus('queued')
      const completed = await tickFullDocumentJob(data.job_id, uploadResult.fileName)
      if (completed) return
      fullDocumentPollRef.current = setInterval(() => {
        void tickFullDocumentJob(data.job_id!, uploadResult.fileName).catch((err) => {
          if (fullDocumentPollRef.current) {
            clearInterval(fullDocumentPollRef.current)
            fullDocumentPollRef.current = null
          }
          setFileReviewError(err instanceof Error ? err.message : 'Full document processing failed')
          setFullDocumentStatus(null)
        })
      }, 3000)
    } catch (err) {
      setFileReviewError(err instanceof Error ? err.message : 'Full document processing failed')
      setFullDocumentStatus(null)
    } finally {
      setIsExtractingFile(false)
    }
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (files.length === 0) return
    queueAttachedFiles(files)
  }

  async function handleFileCaptureConfirm(input: FileCaptureConfirmInput) {
    setIsConfirmingFileCapture(true)
    // Capture note before reset clears it
    const truncationNote = fileReviewPreview?.truncationNote ?? null
    try {
      const result = await confirmFileCapture(input)
      if ('error' in result) {
        toast.error('Failed to capture ideas', { description: result.error })
        return
      }

      const firstId = result.ideaIds[0]
      const firstContent =
        input.caseType === 'parent-child'
          ? (input.parentSummary ?? input.items[0]?.content ?? '')
          : (input.items[0]?.content ?? fileSourceText)

      if (firstId) {
        onCaptured(firstId, firstContent)
        armMintThreadConfirm(firstId)
      }

      if (result.sessionId) {
        resetFileReview()
        router.push(`/exploration/${result.sessionId}?start=1`)
        return
      }

      toast.success(
        `${result.ideaIds.length} idea${result.ideaIds.length !== 1 ? 's' : ''} captured`
      )
      if (truncationNote) {
        toast.info(truncationNote, { duration: 10000 })
      }
      resetFileReview()
    } catch {
      toast.error('Failed to capture ideas')
    } finally {
      setIsConfirmingFileCapture(false)
    }
  }

  async function handleFileCaptureSingleFallback() {
    if (!fileSourceText.trim()) return
    setIsConfirmingFileCapture(true)
    try {
      const result = await captureFileAsSingle(fileSourceText)
      if ('error' in result) {
        toast.error('Failed to capture idea', { description: result.error })
        return
      }
      onCaptured(result.ideaId, fileSourceText.trim())
      toast.success('Idea captured')
      resetFileReview()
    } catch {
      toast.error('Failed to capture idea')
    } finally {
      setIsConfirmingFileCapture(false)
    }
  }

  const hasContent = content.trim().length > 0
  const hasFileAttachment =
    pendingFiles !== null || showMultiFileChoice || isExtractingFile || fileSourceText.length > 0
  const textareaPlaceholder = hasFileAttachment
    ? 'Tell Aevron what to look for (optional)'
    : 'Drop a raw thought… (@ to link)'

  const submitBlocked = !hasContent
  const showSubmit = hasContent
  const buttonDisabled = submitBlocked

  function updateTurn(turnId: string, patch: Partial<CaptureTurnItem>) {
    setTurns((prev) => prev.map((turn) => (turn.id === turnId ? { ...turn, ...patch } : turn)))
  }

  function armMintThreadConfirm(ideaId: string) {
    setThreadConfirmIdeaId(ideaId)
  }

  function releaseExplorerHold(turnId: string) {
    const hold = explorerHoldTimersRef.current.get(turnId)
    if (!hold) return null
    clearTimeout(hold.timer)
    explorerHoldTimersRef.current.delete(turnId)
    return hold.sessionId
  }

  function openHeldExplorer(turnId: string, sessionId: string) {
    releaseExplorerHold(turnId)
    setTurns((prev) => prev.filter((turn) => turn.id !== turnId))
    router.push(`/exploration/${sessionId}?start=1`)
  }

  function holdExplorerHandoff(turnId: string, sessionId: string) {
    // Same window as thread naming. Explorer opens when it ends, unless they stay.
    const timer = setTimeout(() => {
      openHeldExplorer(turnId, sessionId)
    }, THREAD_CONFIRM_HOLD_MS)
    explorerHoldTimersRef.current.set(turnId, { timer, sessionId })
  }

  function stayWithCapture(turnId: string) {
    releaseExplorerHold(turnId)
    updateTurn(turnId, { phase: 'receipt', sessionId: undefined })
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!hasContent) return

    const raw = content.trim()
    const turnId = crypto.randomUUID()
    setErrorMsg(null)
    setContent('')
    setPendingEntities([])
    closeMention()
    setIsMarkedAsProject(false)
    setProjectName('')
    setTurns((prev) => [...prev, { id: turnId, content: raw, phase: 'processing' }])

    const mentionsForSubmit = pendingEntities.filter((m) => {
      const lower = raw.toLowerCase()
      const name = m.name.toLowerCase()
      return lower.includes(`@${name}`) || lower.includes(name)
    })

    try {
      const result = await submitUnifiedCapture({
        rawContent: raw,
        isMarkedAsProject,
        projectName: projectName.trim() || null,
        entityMentionsJson:
          mentionsForSubmit.length > 0 ? JSON.stringify(mentionsForSubmit) : null,
      })

      if ('error' in result && result.error) {
        setContent((current) => (current.trim() ? current : raw))
        updateTurn(turnId, { phase: 'error', error: result.error })
        setErrorMsg(result.error)
        toast.error('Failed to capture idea', {
          description: result.error,
          duration: 3000,
        })
        return
      }

      if ('skipped' in result && result.skipped) {
        setTurns((prev) => prev.filter((turn) => turn.id !== turnId))
        return
      }

      const ideaId =
        'ideaId' in result && typeof result.ideaId === 'string' ? result.ideaId : undefined
      const sessionId =
        'sessionId' in result && typeof result.sessionId === 'string'
          ? result.sessionId
          : undefined
      const semanticState =
        'semanticState' in result && typeof result.semanticState === 'string'
          ? result.semanticState
          : undefined

      if (semanticState === 'EXPLORER' && sessionId) {
        if (ideaId) {
          onCaptured(ideaId, raw)
          armMintThreadConfirm(ideaId)
        }
        updateTurn(turnId, { phase: 'explorer_hold', ideaId, sessionId })
        holdExplorerHandoff(turnId, sessionId)
        return
      }

      if (ideaId) {
        onCaptured(ideaId, raw)
        armMintThreadConfirm(ideaId)
      }

      updateTurn(turnId, { phase: 'receipt', ideaId, sessionId })
    } catch {
      setContent((current) => (current.trim() ? current : raw))
      updateTurn(turnId, { phase: 'error', error: 'Please try again.' })
      toast.error('Failed to capture idea', {
        description: 'Please try again.',
        duration: 3000,
      })
    }
  }

  async function startRecording() {
    try {
      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/mp4'
      const recordingExtension = mimeType === 'audio/webm' ? 'webm' : 'mp4'

      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mediaRecorder = new MediaRecorder(stream, { mimeType })
      mediaRecorderRef.current = mediaRecorder
      audioChunksRef.current = []

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data)
      }

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: mimeType })
        stream.getTracks().forEach(t => t.stop())
        setIsRecording(false)
        setIsTranscribing(true)

        const formData = new FormData()
        formData.append('audio', audioBlob, `recording.${recordingExtension}`)

        try {
          const res = await fetch('/api/voice', { method: 'POST', body: formData })
          const data = await res.json()
          if (data.text) {
            setContent(prev => prev ? prev + ' ' + data.text : data.text)
            setMode('text')
            toast.success('Voice captured')
          } else {
            toast.error('Transcription failed')
          }
        } catch {
          toast.error('Voice capture failed')
        } finally {
          setIsTranscribing(false)
        }
      }

      mediaRecorder.start()
      setIsRecording(true)
    } catch {
      toast.error('Microphone access denied')
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop()
    }
  }

  function handleVoiceClick() {
    if (isTranscribing) return
    if (isRecording) {
      stopRecording()
    } else {
      setMode('voice')
      startRecording()
    }
  }

  async function handleUrlSubmit() {
    if (!linkUrl.trim() || isProcessingUrl) return

    try {
      new URL(linkUrl.trim())
    } catch {
      toast.error('Please enter a valid URL including https://')
      return
    }

    setIsProcessingUrl(true)
    setUrlIdeas([])
    setSelectedIdeas(new Set())

    try {
      const res = await fetch('/api/capture/url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: linkUrl.trim() }),
      })
      const data = await res.json()
      if (data.ideas && data.ideas.length > 0) {
        setUrlIdeas(data.ideas)
        setSelectedIdeas(new Set(data.ideas.map((_: string, i: number) => i)))
        setUrlRouteIntents(data.ideas.map(() => 'capture' as CaptureRouteIntent))
        setUrlTier(data.tier)
        setSourceUrl(data.url)
      } else {
        toast.error(data.error ?? 'No ideas extracted')
      }
    } catch {
      toast.error('Failed to process URL')
    } finally {
      setIsProcessingUrl(false)
    }
  }

  async function handleCaptureSelectedIdeas() {
    const selectedIndexes = [...selectedIdeas].sort((a, b) => a - b)
    const selectedPayload = selectedIndexes.map((i) => ({
      text: urlIdeas[i],
      routeIntent: urlRouteIntents[i] ?? 'capture',
    }))
    if (selectedPayload.length === 0) return

    setIsCapturingIdeas(true)
    try {
      const res = await fetch('/api/capture/ideas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ideas: selectedPayload, source_url: sourceUrl }),
      })
      const data = await res.json()
      if (data.count > 0) {
        setMode('text')
        setLinkUrl('')
        setUrlIdeas([])
        setSelectedIdeas(new Set())
        setUrlRouteIntents([])
        setSourceUrl('')
        setUrlTier(null)

        const firstId = data.ideaIds?.[0]
        if (firstId) {
          onCaptured(firstId, selectedPayload[0].text)
          armMintThreadConfirm(firstId)
        }

        if (data.sessionId) {
          router.push(`/exploration/${data.sessionId}?start=1`)
          return
        }

        toast.success(`${data.count} idea${data.count > 1 ? 's' : ''} captured`)
      } else {
        toast.error('Capture failed')
      }
    } catch {
      toast.error('Failed to capture ideas')
    } finally {
      setIsCapturingIdeas(false)
    }
  }

  function toggleIdeaSelection(index: number) {
    setSelectedIdeas(prev => {
      const next = new Set(prev)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  const captureExpanded = !compact && isFocused && mode === 'text' && urlIdeas.length === 0
  const attachActive = isExtractingFile || isDragOver || showMultiFileChoice || pendingFiles !== null

  return (
    <form onSubmit={handleSubmit}>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={UPLOADED_DOCUMENT_ACCEPT}
        onChange={handleFileSelect}
        style={{ display: 'none' }}
        tabIndex={-1}
        aria-hidden
      />
      <motion.div
        className="capture-card"
        onDragEnter={handleDragEnter}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        animate={{
          scale: compact ? 1 : isDragOver ? 1.012 : captureExpanded ? 1.008 : 1,
          borderColor: isDragOver
            ? `rgba(${colors.accentRgb}, 0.55)`
            : captureExpanded
              ? `rgba(${colors.accentRgb}, 0.35)`
              : 'rgba(255, 255, 255, 0.1)',
          boxShadow: isDragOver
            ? `0 16px 48px rgba(0, 0, 0, 0.42), 0 0 0 1px rgba(${colors.accentRgb}, 0.22) inset, 0 0 36px rgba(${colors.accentRgb}, 0.2)`
            : captureExpanded
              ? `0 12px 40px rgba(0, 0, 0, 0.38), 0 0 0 1px rgba(${colors.accentRgb}, 0.12) inset`
              : '0 0 0 1px rgba(255,255,255,0.03), inset 0 1px 0 rgba(255,255,255,0.06), 0 8px 32px rgba(0,0,0,0.5), 0 0 60px rgba(124,58,237,0.12)',
        }}
        transition={springs.gentle}
        style={{
          position: 'relative',
          borderRadius: compact ? 12 : 16,
          padding: 0,
          overflow: 'hidden',
          ...(compact ? dashboard.compactCaptureGlass(isFocused || Boolean(content.trim())) : glass.dashboardFloat),
          ...(compact ? {} : {
            background: 'rgba(15, 12, 35, 0.45)',
            backdropFilter: 'blur(12px) saturate(140%)',
            WebkitBackdropFilter: 'blur(12px) saturate(140%)',
            border: '1px solid rgba(255,255,255,0.06)',
            borderTop: '1px solid rgba(255,255,255,0.10)',
          }),
        }}
      >
        <AnimatePresence>
          {isDragOver && (
            <motion.div
              key="capture-drop-overlay"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={springs.gentle}
              style={{
                position: 'absolute',
                inset: 0,
                zIndex: 20,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
                background: `rgba(${colors.accentRgb}, 0.1)`,
                backdropFilter: 'blur(3px)',
                WebkitBackdropFilter: 'blur(3px)',
                pointerEvents: 'none',
              }}
            >
              <motion.div
                initial={{ scale: 0.92, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.96, opacity: 0 }}
                transition={springs.snappy}
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 12,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: `rgba(${colors.accentRgb}, 0.18)`,
                  border: `1px solid rgba(${colors.accentRgb}, 0.35)`,
                  boxShadow: `0 0 24px rgba(${colors.accentRgb}, 0.25)`,
                }}
              >
                <PaperclipIcon size={20} color={colors.accentLight} />
              </motion.div>
              <motion.span
                initial={{ y: 6, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 4, opacity: 0 }}
                transition={{ ...springs.gentle, delay: 0.04 }}
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 13,
                  fontWeight: 500,
                  color: colors.accentLight,
                  letterSpacing: '0.02em',
                }}
              >
                Drop file to attach
              </motion.span>
              <motion.span
                initial={{ y: 6, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 4, opacity: 0 }}
                transition={{ ...springs.gentle, delay: 0.08 }}
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  color: 'rgba(255,255,255,0.4)',
                }}
              >
                .txt, .md, .vtt, .srt, .pdf, .docx, .xlsx, .ppt, or images
              </motion.span>
            </motion.div>
          )}
        </AnimatePresence>
        {/* Note: when the iOS keyboard opens, the page scrolls naturally.
            We intentionally don't fix-position the capture bar here — the
            16px textarea font-size below already prevents iOS auto-zoom. */}
        {mode === 'link' && urlIdeas.length === 0 && (
          <div style={{ padding: '16px 20px 0 20px' }}>
            <div
              style={{
                display: 'flex',
                gap: 8,
                alignItems: 'center',
              }}
            >
              <input
                type="url"
                value={linkUrl}
                onChange={e => setLinkUrl(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') handleUrlSubmit() }}
                placeholder="Paste article URL..."
                autoFocus
                style={{
                  flex: 1,
                  background: 'rgba(255,255,255,0.06)',
                  border: '1px solid rgba(255,255,255,0.1)',
                  borderRadius: 8,
                  padding: '8px 12px',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 13,
                  color: '#e8e8f2',
                  outline: 'none',
                }}
              />
              <button
                type="button"
                onClick={handleUrlSubmit}
                disabled={!linkUrl.trim() || isProcessingUrl}
                style={{
                  background: '#8b5cf6',
                  border: 'none',
                  borderRadius: 8,
                  padding: '8px 14px',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  fontWeight: 600,
                  color: '#fff',
                  cursor: !linkUrl.trim() || isProcessingUrl ? 'not-allowed' : 'pointer',
                  opacity: !linkUrl.trim() || isProcessingUrl ? 0.5 : 1,
                  whiteSpace: 'nowrap',
                }}
              >
                {isProcessingUrl ? 'Extracting...' : 'Extract'}
              </button>
            </div>
            <p
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 11,
                color: 'rgba(255,255,255,0.3)',
                marginTop: 8,
                marginBottom: 0,
              }}
            >
              AEVRON will extract ideas relevant to your thinking
            </p>
          </div>
        )}
        {urlIdeas.length > 0 ? (
          <div style={{ padding: '16px 20px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 12,
              }}
            >
              <span
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  color: 'rgba(255,255,255,0.4)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                {urlTier === 'full' && '✦ Personalised for your voice'}
                {urlTier === 'preference' && '◈ Filtered by your interests'}
                {urlTier === 'generic' && '◇ General extraction'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setUrlIdeas([])
                  setSelectedIdeas(new Set())
                  setUrlRouteIntents([])
                  setLinkUrl('')
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  color: 'rgba(255,255,255,0.3)',
                  cursor: 'pointer',
                  padding: 0,
                }}
              >
                ✕ Clear
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {urlIdeas.map((idea, i) => (
                <div
                  key={i}
                  onClick={() => toggleIdeaSelection(i)}
                  style={{
                    display: 'flex',
                    gap: 10,
                    alignItems: 'flex-start',
                    padding: '10px 12px',
                    borderRadius: 8,
                    background: selectedIdeas.has(i)
                      ? 'rgba(139, 92, 246, 0.12)'
                      : 'rgba(255,255,255,0.03)',
                    border: selectedIdeas.has(i)
                      ? '1px solid rgba(139, 92, 246, 0.35)'
                      : '1px solid rgba(255,255,255,0.07)',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: 4,
                      border: selectedIdeas.has(i)
                        ? '1.5px solid #8b5cf6'
                        : '1.5px solid rgba(255,255,255,0.2)',
                      background: selectedIdeas.has(i) ? '#8b5cf6' : 'transparent',
                      flexShrink: 0,
                      marginTop: 2,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {selectedIdeas.has(i) && (
                      <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                        <path
                          d="M2 5l2.5 2.5L8 3"
                          stroke="#fff"
                          strokeWidth="1.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    )}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'flex-end',
                        marginBottom: 6,
                      }}
                    >
                      <RouteIntentToggle
                        value={urlRouteIntents[i] ?? 'capture'}
                        onChange={(intent) =>
                          setUrlRouteIntents((prev) => {
                            const next = [...prev]
                            next[i] = intent
                            return next
                          })
                        }
                      />
                    </div>
                    <p
                      style={{
                        fontFamily: 'Inter, sans-serif',
                        fontSize: 13,
                        lineHeight: 1.6,
                        color: selectedIdeas.has(i) ? '#e8e8f2' : 'rgba(232,232,242,0.6)',
                        margin: 0,
                      }}
                    >
                      {idea}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <div
              style={{
                marginTop: 12,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <span
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  color: 'rgba(255,255,255,0.3)',
                }}
              >
                {selectedIdeas.size} of {urlIdeas.length} selected
              </span>
              <button
                type="button"
                onClick={handleCaptureSelectedIdeas}
                disabled={selectedIdeas.size === 0 || isCapturingIdeas}
                style={{
                  background: '#8b5cf6',
                  border: 'none',
                  borderRadius: 8,
                  padding: '8px 16px',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  fontWeight: 600,
                  color: '#fff',
                  cursor: selectedIdeas.size === 0 || isCapturingIdeas ? 'not-allowed' : 'pointer',
                  opacity: selectedIdeas.size === 0 || isCapturingIdeas ? 0.5 : 1,
                  boxShadow:
                    selectedIdeas.size > 0 && !isCapturingIdeas
                      ? '0 0 16px rgba(139,92,246,0.4)'
                      : 'none',
                }}
              >
                {isCapturingIdeas
                  ? 'Capturing...'
                  : (() => {
                      const exploreSelected = [...selectedIdeas].filter(
                        (i) => (urlRouteIntents[i] ?? 'capture') === 'explore'
                      ).length
                      if (exploreSelected > 0 && exploreSelected === selectedIdeas.size) {
                        return `Explore ${selectedIdeas.size} idea${selectedIdeas.size !== 1 ? 's' : ''}`
                      }
                      if (exploreSelected > 0) {
                        return `Confirm ${selectedIdeas.size} ideas`
                      }
                      return `Capture ${selectedIdeas.size > 0 ? selectedIdeas.size : ''} idea${selectedIdeas.size !== 1 ? 's' : ''}`
                    })()}
              </button>
            </div>
          </div>
        ) : (
          <div style={{ position: 'relative', width: '100%' }}>
            <EntityMentionPopover
              open={mentionOpen}
              query={mentionQuery}
              suggested={mentionSuggested}
              matches={mentionMatches}
              loading={mentionLoading}
              activeIndex={mentionActiveIndex}
              anchorRef={textareaRef}
              onSelect={insertEntityMention}
              onCreate={createAndInsertEntity}
              onHoverIndex={setMentionActiveIndex}
            />
            <textarea
              className="purple-scroll capture-textarea"
              ref={textareaRef}
              name="raw_content"
              value={content}
              onChange={(e) => {
                const next = e.target.value
                setContent(next)
                syncMentionFromCursor(next, e.target.selectionStart ?? next.length)
              }}
              onSelect={(e) => {
                const el = e.currentTarget
                syncMentionFromCursor(el.value, el.selectionStart ?? el.value.length)
              }}
              placeholder={textareaPlaceholder}
              required={!hasFileAttachment}
              rows={1}
              style={{
                display: 'block',
                width: '100%',
                minHeight: compact ? 44 : 80,
                maxHeight: compact ? 120 : 200,
                background: 'transparent',
                border: 'none',
                outline: 'none',
                resize: 'none',
                fontFamily: 'Inter, sans-serif',
                fontSize: compact ? 14 : 15,
                lineHeight: 1.7,
                color: '#e8e8f2',
                padding: compact ? '12px 16px 10px 16px' : '20px 20px 16px 20px',
                boxSizing: 'border-box',
                overflowY: 'auto',
              }}
              onFocus={() => setIsFocused(true)}
              onBlur={() => {
                setIsFocused(false)
                // Delay so mousedown on portaled popover can fire first
                window.setTimeout(() => {
                  if (document.activeElement === textareaRef.current) return
                  closeMention()
                }, 180)
              }}
              onKeyDown={(e) => {
                if (mentionOpen) {
                  const createOption = mentionQuery.trim().length > 0 &&
                    !mentionResults.some(
                      (r) => r.name.toLowerCase() === mentionQuery.trim().toLowerCase()
                    )
                  const optionCount = mentionResults.length + (createOption ? 1 : 0)
                  if (e.key === 'ArrowDown' && optionCount > 0) {
                    e.preventDefault()
                    setMentionActiveIndex((i) => (i + 1) % optionCount)
                    return
                  }
                  if (e.key === 'ArrowUp' && optionCount > 0) {
                    e.preventDefault()
                    setMentionActiveIndex((i) => (i - 1 + optionCount) % optionCount)
                    return
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    closeMention()
                    return
                  }
                  if (e.key === 'Enter' && !e.shiftKey && optionCount > 0) {
                    e.preventDefault()
                    if (
                      createOption &&
                      mentionActiveIndex === mentionResults.length
                    ) {
                      void createAndInsertEntity(mentionQuery.trim())
                    } else if (mentionResults[mentionActiveIndex]) {
                      insertEntityMention(mentionResults[mentionActiveIndex])
                    }
                    return
                  }
                  if (e.key === 'Tab' && optionCount > 0) {
                    e.preventDefault()
                    if (
                      createOption &&
                      mentionActiveIndex === mentionResults.length
                    ) {
                      void createAndInsertEntity(mentionQuery.trim())
                    } else if (mentionResults[mentionActiveIndex]) {
                      insertEntityMention(mentionResults[mentionActiveIndex])
                    }
                    return
                  }
                }
                // Enter submits; Shift+Enter inserts a newline (default).
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  if (hasContent) {
                    e.currentTarget.form?.requestSubmit()
                  }
                }
              }}
            />
          </div>
        )}

        <div style={{ height: 1, background: 'rgba(255, 255, 255, 0.06)', width: '100%' }} />

        <div
          className="capture-toolbar"
          style={{
            height: 48,
            padding: '0 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'rgba(255, 255, 255, 0.02)',
          }}
        >
          <div style={{ display: 'flex', gap: 12 }}>
            <button
              type="button"
              className="btn-icon-press capture-tool-btn"
              onClick={handleVoiceClick}
              disabled={isTranscribing}
              title={
                isTranscribing
                  ? 'Transcribing…'
                  : isRecording
                    ? 'Stop recording'
                    : 'Voice capture'
              }
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 2,
                cursor: isTranscribing ? 'not-allowed' : 'pointer',
                background: isRecording
                  ? 'rgba(239, 68, 68, 0.15)'
                  : isTranscribing
                    ? 'rgba(139, 92, 246, 0.12)'
                    : 'none',
                border: isRecording
                  ? '1px solid rgba(239, 68, 68, 0.4)'
                  : isTranscribing
                    ? '1px solid rgba(139, 92, 246, 0.3)'
                    : 'none',
                padding: '6px 8px',
                borderRadius: 8,
                transition: 'all 0.2s ease',
                opacity: isTranscribing ? 0.9 : 1,
              }}
            >
              {isTranscribing ? (
                <motion.div
                  animate={{ rotate: 360 }}
                  transition={{ repeat: Infinity, duration: 0.75, ease: 'linear' }}
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: '50%',
                    border: '2px solid rgba(139, 92, 246, 0.25)',
                    borderTopColor: '#8b5cf6',
                    boxSizing: 'border-box',
                  }}
                />
              ) : (
                <MicIcon size={15} color={isRecording ? '#ef4444' : '#6b7a8d'} />
              )}
              <span
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  color: isRecording ? '#ef4444' : isTranscribing ? '#8b5cf6' : '#6b7a8d',
                }}
              >
                {isTranscribing ? 'Transcribing...' : isRecording ? 'Stop' : 'Voice'}
              </span>
            </button>
            <button
              type="button"
              className="btn-icon-press capture-tool-btn"
              onClick={() => setMode(mode === 'link' ? 'text' : 'link')}
              title="Capture from URL"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 2,
                cursor: 'pointer',
                background: mode === 'link' ? 'rgba(139, 92, 246, 0.15)' : 'none',
                border: mode === 'link' ? '1px solid rgba(139, 92, 246, 0.4)' : 'none',
                padding: '6px 8px',
                borderRadius: 8,
                transition: 'all 0.2s ease',
              }}
            >
              <LinkIcon size={15} color={mode === 'link' ? '#8b5cf6' : '#6b7a8d'} />
              <span
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  color: mode === 'link' ? '#8b5cf6' : '#6b7a8d',
                }}
              >
                Link
              </span>
            </button>
            <button
              type="button"
              className="btn-icon-press capture-tool-btn"
              onClick={handleAttachClick}
              disabled={isExtractingFile}
              title="Attach file"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 2,
                cursor: isExtractingFile ? 'not-allowed' : 'pointer',
                background: attachActive ? 'rgba(139, 92, 246, 0.15)' : 'none',
                border: attachActive ? '1px solid rgba(139, 92, 246, 0.4)' : 'none',
                padding: '6px 8px',
                borderRadius: 8,
                transition: 'all 0.2s ease',
                opacity: isExtractingFile ? 0.9 : 1,
              }}
            >
              <PaperclipIcon size={15} color={attachActive ? '#8b5cf6' : '#6b7a8d'} />
              <span
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 11,
                  color: attachActive ? '#8b5cf6' : '#6b7a8d',
                }}
              >
                {isExtractingFile ? 'Reading' : isDragOver ? 'Drop here' : 'Attach'}
              </span>
            </button>
            {hasContent && (
              <button
                type="button"
                className="btn-icon-press capture-tool-btn"
                onClick={() => {
                  if (isMarkedAsProject) {
                    setIsMarkedAsProject(false)
                    setProjectName('')
                  } else {
                    setIsMarkedAsProject(true)
                  }
                }}
                title="Mark as project"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 2,
                  cursor: 'pointer',
                  background: isMarkedAsProject ? 'rgba(139, 92, 246, 0.15)' : 'none',
                  border: isMarkedAsProject ? '1px solid rgba(139, 92, 246, 0.4)' : 'none',
                  padding: '6px 8px',
                  borderRadius: 8,
                  transition: 'all 0.2s ease',
                }}
              >
                <LayersIcon size={15} color={isMarkedAsProject ? '#8b5cf6' : '#6b7a8d'} />
                <span
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 11,
                    color: isMarkedAsProject ? '#8b5cf6' : '#6b7a8d',
                  }}
                >
                  Project
                </span>
              </button>
            )}
          </div>

          <div
            className="capture-submit-wrap"
            style={{
              flexShrink: 0,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flex: 1,
              justifyContent: 'flex-end',
              minWidth: 0,
            }}
          >
            {hasContent && isMarkedAsProject && (
              <input
                type="text"
                value={projectName}
                onChange={e => setProjectName(e.target.value)}
                placeholder="Project name (optional)"
                style={{
                  flex: 1,
                  maxWidth: 200,
                  minWidth: 0,
                  background: 'rgba(255,255,255,0.06)',
                  border: '1px solid rgba(255,255,255,0.1)',
                  borderRadius: 8,
                  padding: '6px 10px',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  color: '#e8e8f2',
                  outline: 'none',
                }}
              />
            )}
            <button
              type="submit"
              className="btn-press capture-submit"
              disabled={buttonDisabled}
              style={{
                height: 36,
                width: 36,
                padding: 0,
                borderRadius: 10,
                background: '#8b5cf6',
                boxShadow:
                  hasContent && !buttonDisabled ? '0 0 16px rgba(139, 92, 246, 0.4)' : 'none',
                border: 'none',
                cursor: buttonDisabled ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                opacity: showSubmit ? (buttonDisabled ? 0.4 : 1) : 0,
                transform: showSubmit ? 'translateY(0)' : 'translateY(4px)',
                pointerEvents: showSubmit ? 'auto' : 'none',
                flexShrink: 0,
              }}
              onMouseEnter={e => {
                if (!buttonDisabled && hasContent) {
                  e.currentTarget.style.background = '#7c3aed'
                  e.currentTarget.style.boxShadow = '0 0 20px rgba(139, 92, 246, 0.5)'
                }
              }}
              onMouseLeave={e => {
                e.currentTarget.style.background = '#8b5cf6'
                e.currentTarget.style.boxShadow =
                  hasContent && !buttonDisabled ? '0 0 16px rgba(139, 92, 246, 0.4)' : 'none'
              }}
            >
              <ArrowUpIcon size={16} color="#ffffff" />
            </button>
          </div>
        </div>

        {attachError && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              padding: '6px 16px 10px',
              background: 'rgba(255, 100, 100, 0.06)',
              borderTop: '1px solid rgba(255, 100, 100, 0.12)',
            }}
          >
            <span
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 11,
                color: 'rgba(255, 100, 100, 0.9)',
              }}
            >
              {attachError}
            </span>
            <button
              type="button"
              onClick={() => setAttachError(null)}
              aria-label="Dismiss"
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                fontFamily: 'Inter, sans-serif',
                fontSize: 11,
                color: 'rgba(255, 100, 100, 0.6)',
                flexShrink: 0,
              }}
            >
              ✕
            </button>
          </div>
        )}
      </motion.div>

      {showMultiFileChoice && pendingFiles && pendingFiles.length > 1 && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          style={{
            marginTop: 10,
            padding: '12px 14px',
            borderRadius: 12,
            border: '1px solid rgba(255,255,255,0.08)',
            background: 'rgba(255,255,255,0.02)',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <span
            style={{
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
              color: 'rgba(255,255,255,0.55)',
            }}
          >
            {pendingFiles.length} files selected — how should Aevron process them?
          </span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => void processAttachedFiles(pendingFiles, 'merged')}
              disabled={isExtractingFile}
              style={{
                background: '#8b5cf6',
                border: 'none',
                borderRadius: 8,
                padding: '8px 14px',
                fontFamily: 'Inter, sans-serif',
                fontSize: 12,
                fontWeight: 600,
                color: '#fff',
                cursor: isExtractingFile ? 'not-allowed' : 'pointer',
                opacity: isExtractingFile ? 0.5 : 1,
              }}
            >
              Process as one capture
            </button>
            <button
              type="button"
              onClick={() => void processAttachedFiles(pendingFiles, 'separate')}
              disabled={isExtractingFile}
              style={{
                background: 'rgba(255,255,255,0.04)',
                border: '1px solid rgba(255,255,255,0.1)',
                borderRadius: 8,
                padding: '8px 14px',
                fontFamily: 'Inter, sans-serif',
                fontSize: 12,
                fontWeight: 600,
                color: 'rgba(255,255,255,0.7)',
                cursor: isExtractingFile ? 'not-allowed' : 'pointer',
                opacity: isExtractingFile ? 0.5 : 1,
              }}
            >
              Process separately
            </button>
            <button
              type="button"
              onClick={resetFileReview}
              style={{
                background: 'none',
                border: 'none',
                padding: '8px 10px',
                fontFamily: 'Inter, sans-serif',
                fontSize: 12,
                color: 'rgba(255,255,255,0.35)',
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
          </div>
        </motion.div>
      )}

      {turns.map((turn) => (
        <CaptureTurnCard
          key={turn.id}
          content={turn.content}
          phase={turn.phase}
          error={turn.error}
          onJustCapture={
            turn.phase === 'explorer_hold'
              ? () => stayWithCapture(turn.id)
              : undefined
          }
        />
      ))}

      {threadConfirmIdeaId && (
        <ThreadConfirmPanel
          ideaId={threadConfirmIdeaId}
          onResolved={() => setThreadConfirmIdeaId(null)}
        />
      )}

      {errorMsg && (
        <p
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: 'rgba(255,100,100,0.9)',
            marginTop: 6,
          }}
        >
          {errorMsg}
        </p>
      )}

      {sourceChoiceFile && (
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <p style={{ margin: 0, fontFamily: 'Inter, sans-serif', fontSize: 13, color: colors.foreground }}>
            {sourceChoiceFile.name}
          </p>
          {!sourcePickerOpen && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" onClick={() => setSourcePickerOpen(true)} style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: colors.accentLight, background: 'transparent', border: `1px solid ${colors.border}`, borderRadius: 8, padding: '8px 10px', cursor: 'pointer' }}>
                Keep this document whole
              </button>
              <button
                type="button"
                onClick={() => {
                  const file = sourceChoiceFile
                  setSourceChoiceFile(null)
                  if (file) void processAttachedFiles([file], 'merged')
                }}
                style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: colors.foreground, background: 'transparent', border: `1px solid ${colors.border}`, borderRadius: 8, padding: '8px 10px', cursor: 'pointer' }}
              >
                Pull out separate thoughts
              </button>
              <button type="button" onClick={() => setSourceChoiceFile(null)} style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: colors.slateMuted, background: 'transparent', border: 'none', cursor: 'pointer' }}>
                Cancel
              </button>
            </div>
          )}
          <ThreadInquiryPicker
            open={sourcePickerOpen}
            title="Add this document to a thread"
            createLabel="Create thread and add the document"
            allowSkip={false}
            onCancel={() => setSourcePickerOpen(false)}
            onUnavailable={() => {
              setSourcePickerOpen(false)
              void fileWholeDocument(null)
            }}
            onChoose={(choice) => {
              setSourcePickerOpen(false)
              if (choice) void fileWholeDocument(choice)
            }}
          />
        </div>
      )}

      {(fileReviewLoading ||
        fileReviewError ||
        fileReviewEmpty ||
        fileReviewPreview) && (
        <>
          {fullDocumentFile && fileReviewPreview?.truncationNote && (
            <div
              style={{
                marginTop: 10,
                padding: '10px 12px',
                borderRadius: 8,
                border: '1px solid rgba(139,92,246,0.22)',
                background: 'rgba(139,92,246,0.06)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <span
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  color: 'rgba(255,255,255,0.58)',
                  lineHeight: 1.4,
                }}
              >
                {fullDocumentStatus ??
                  'Quick capture is ready. Full document processing can review the entire file.'}
              </span>
              <button
                type="button"
                onClick={() => void processFullDocument()}
                disabled={isExtractingFile || Boolean(fullDocumentStatus)}
                style={{
                  border: '1px solid rgba(139,92,246,0.38)',
                  background: 'rgba(139,92,246,0.16)',
                  color: '#c4b5fd',
                  borderRadius: 8,
                  padding: '7px 10px',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: isExtractingFile || fullDocumentStatus ? 'not-allowed' : 'pointer',
                  whiteSpace: 'nowrap',
                  opacity: isExtractingFile || fullDocumentStatus ? 0.6 : 1,
                }}
              >
                Process full document
              </button>
            </div>
          )}
          <CaptureReviewPanel
            loading={fileReviewLoading}
            error={fileReviewError}
            empty={fileReviewEmpty}
            preview={fileReviewPreview}
            sourceText={fileSourceText}
            isConfirming={isConfirmingFileCapture}
            onConfirm={handleFileCaptureConfirm}
            onCaptureSingleFallback={handleFileCaptureSingleFallback}
            onCancel={resetFileReview}
          />
        </>
      )}
    </form>
  )
}

type DashboardCaptureSectionProps = {
  onProcessingStart?: (ideaId: string, content: string) => void
  compact?: boolean
}

export default function DashboardCaptureSection({
  onProcessingStart,
  compact = false,
}: DashboardCaptureSectionProps) {
  const handleCaptured = (ideaId: string, content: string) => {
    onProcessingStart?.(ideaId, content)
  }

  return (
    <section>
      {compact && (
        <p
          style={{
            ...dashboard.momentumLabel,
            marginBottom: 10,
            color: 'rgba(255, 255, 255, 0.28)',
          }}
        >
          Capture
        </p>
      )}
      <CaptureBar
        onCaptured={handleCaptured}
        variant={compact ? 'compact' : 'default'}
      />
    </section>
  )
}
