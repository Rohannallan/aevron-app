'use client'

import { useEffect, useRef, useState } from 'react'
import {
  extractUploadedDocumentText,
  MAX_UPLOADED_DOCUMENT_COUNT,
  UPLOADED_DOCUMENT_ACCEPT,
} from '@/lib/uploaded-document'

type ExtractedFile = {
  name: string
  text: string
  chars: number
  error?: string
  loading?: boolean
}

export type WritingSamplesFileStatus = {
  hasErrors: boolean
  successCount: number
  processing: boolean
}

async function extractTextClient(file: File): Promise<ExtractedFile> {
  const result = await extractUploadedDocumentText(file, { imageMode: 'ocr' })
  if (!result.ok) {
    return { name: file.name, text: '', chars: 0, error: result.error }
  }
  return { name: file.name, text: result.text, chars: result.chars }
}

function UploadIcon() {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#475569"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" x2="12" y1="3" y2="15" />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#22c55e"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  )
}

function XSmallIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  )
}

export default function WritingSamplesUpload({
  onExtracted,
  onFileStatus,
  resetKey = 0,
}: {
  onExtracted: (texts: string[]) => void
  onFileStatus?: (status: WritingSamplesFileStatus) => void
  /** Increment to clear the file list (e.g. after "Clear all samples"). */
  resetKey?: number
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<ExtractedFile[]>([])
  const [isDragging, setIsDragging] = useState(false)

  const onExtractedRef = useRef(onExtracted)
  onExtractedRef.current = onExtracted

  const onFileStatusRef = useRef(onFileStatus)
  onFileStatusRef.current = onFileStatus

  useEffect(() => {
    setFiles([])
  }, [resetKey])

  useEffect(() => {
    const successTexts = files.filter((f) => !f.error && !f.loading).map((f) => f.text)
    onExtractedRef.current(successTexts)

    onFileStatusRef.current?.({
      hasErrors: files.some((f) => f.error),
      successCount: files.filter((f) => !f.error && !f.loading).length,
      processing: files.some((f) => f.loading),
    })
  }, [files])

  async function handleFiles(fileList: FileList) {
    let incoming: File[] = []
    setFiles((prev) => {
      incoming = Array.from(fileList).slice(
        0,
        Math.max(0, MAX_UPLOADED_DOCUMENT_COUNT - prev.length)
      )
      if (incoming.length === 0) return prev
      const placeholders: ExtractedFile[] = incoming.map((f) => ({
        name: f.name,
        text: '',
        chars: 0,
        loading: true,
      }))
      return [...prev, ...placeholders].slice(0, MAX_UPLOADED_DOCUMENT_COUNT)
    })

    if (incoming.length === 0) return

    const results = await Promise.all(incoming.map(extractTextClient))
    setFiles((prev) => {
      const withoutPlaceholders = prev.filter((f) => !f.loading)
      return [...withoutPlaceholders, ...results].slice(0, MAX_UPLOADED_DOCUMENT_COUNT)
    })
  }

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index))
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    setIsDragging(false)
    if (e.dataTransfer.files.length) handleFiles(e.dataTransfer.files)
  }

  return (
    <>
      <div
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setIsDragging(true) }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        style={{
          border: isDragging
            ? '1px dashed rgba(139,92,246,0.6)'
            : '1px dashed rgba(139,92,246,0.3)',
          borderRadius: 12,
          padding: 32,
          textAlign: 'center',
          background: isDragging ? 'rgba(139,92,246,0.06)' : 'rgba(139,92,246,0.03)',
          cursor: 'pointer',
          transition: 'border-color 150ms, background 150ms',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <UploadIcon />
        </div>
        <p
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 14,
            color: '#64748b',
            marginTop: 10,
            marginBottom: 4,
          }}
        >
          Drop files here or click to browse
        </p>
        <p
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: '#334155',
            margin: 0,
          }}
        >
          PDF, DOCX, TXT, MD, images, Excel, PPT · Max 5 files · 25MB each
        </p>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={UPLOADED_DOCUMENT_ACCEPT}
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files?.length) {
            handleFiles(e.target.files)
            e.target.value = ''
          }
        }}
      />

      {files.length > 0 && (
        <div
          style={{
            marginTop: 16,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          {files.map((f, i) => (
            <div
              key={`${f.name}-${i}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: '8px 12px',
                background: 'rgba(255,255,255,0.03)',
                border: `1px solid ${
                  f.error
                    ? 'rgba(239,68,68,0.25)'
                    : f.loading
                      ? 'rgba(139,92,246,0.2)'
                      : 'rgba(255,255,255,0.06)'
                }`,
                borderRadius: 8,
              }}
            >
              {f.loading ? null : f.error ? null : <CheckIcon />}
              <span
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 13,
                  color: f.error ? '#ef4444' : f.loading ? '#a78bfa' : '#94a3b8',
                  flex: 1,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {f.loading
                  ? `${f.name} — Reading…`
                  : f.error
                    ? `${f.name} — ${f.error}`
                    : `${f.name} · ${f.chars.toLocaleString()} chars`}
              </span>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); removeFile(i) }}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: '#475569',
                  display: 'flex',
                  alignItems: 'center',
                  padding: 2,
                  flexShrink: 0,
                  transition: 'color 150ms',
                }}
                onMouseEnter={(e) => (e.currentTarget.style.color = '#94a3b8')}
                onMouseLeave={(e) => (e.currentTarget.style.color = '#475569')}
              >
                <XSmallIcon />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  )
}
