import {
  formatIfLabelledTranscript,
  formatTranscriptForCapture,
  parseTranscriptFile,
} from '@/lib/transcript/parse-captions'
import { isLargeFile, uploadToTempStorage } from '@/lib/storage-upload'

export const MAX_UPLOADED_DOCUMENT_BYTES = 25 * 1024 * 1024
export const UPLOADED_DOCUMENT_ACCEPT =
  '.txt,.md,.vtt,.srt,.pdf,.docx,.xlsx,.xls,.ppt,.pptx,.jpg,.jpeg,.png,.gif,.webp,.mp3,.m4a,.wav,.webm,.mp4'
export const MAX_UPLOADED_DOCUMENT_COUNT = 5

/** Recordings are transcribed server-side — Whisper never runs in the browser. */
export const AUDIO_UPLOAD_EXTENSIONS = new Set(['mp3', 'm4a', 'wav', 'webm', 'mp4'])

const ACCEPTED_EXTENSIONS = new Set([
  'txt',
  'md',
  'vtt',
  'srt',
  'pdf',
  'docx',
  'xlsx',
  'xls',
  'ppt',
  'pptx',
  'jpg',
  'jpeg',
  'png',
  'gif',
  'webp',
  ...AUDIO_UPLOAD_EXTENSIONS,
])

const CLIENT_TEXT_EXTENSIONS = new Set(['txt', 'md', 'vtt', 'srt'])

export type ExtractUploadedDocumentResult =
  | { ok: true; text: string; chars: number }
  | { ok: false; error: string }

export type ExtractDocumentOptions = {
  instruction?: string
  /** Photos default to a visual reading. Writing-sample uploads stay OCR. */
  imageMode?: 'ocr' | 'visual'
}

function extension(fileName: string): string | undefined {
  return fileName.split('.').pop()?.toLowerCase()
}

/** Whether a File matches supported capture attachment types. */
export function isAcceptedUploadedDocument(file: File): boolean {
  const ext = extension(file.name)
  return Boolean(ext && ACCEPTED_EXTENSIONS.has(ext))
}

/** Whether a File needs the speech pipeline rather than text extraction. */
export function isAudioUpload(file: File): boolean {
  const ext = extension(file.name)
  return Boolean(ext && AUDIO_UPLOAD_EXTENSIONS.has(ext))
}

/** Strip markdown formatting to plain text for capture. */
export function stripMarkdown(text: string): string {
  let result = text
  result = result.replace(/^\s*---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
  result = result.replace(/^#{1,6}\s+/gm, '')
  result = result.replace(/\[\[([^\]]+)\]\]/g, '$1')
  result = result.replace(/^[\t ]*[-*]\s+/gm, '')
  result = result.replace(/\n{3,}/g, '\n\n')
  return result.trim()
}

function readTextFile(
  file: File,
  transform?: (text: string) => string
): Promise<ExtractUploadedDocumentResult> {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = (e) => {
      const raw = (e.target?.result as string) ?? ''
      const text = transform ? transform(raw) : raw
      if (!text.trim()) {
        resolve({ ok: false, error: 'Could not extract text from this file' })
        return
      }
      resolve({ ok: true, text, chars: text.length })
    }
    reader.onerror = () => resolve({ ok: false, error: 'Failed to read file' })
    reader.readAsText(file)
  })
}

async function extractViaApi(
  file: File,
  options?: ExtractDocumentOptions
): Promise<ExtractUploadedDocumentResult> {
  if (isLargeFile(file)) {
    const uploadResult = await uploadToTempStorage(file)
    if (!uploadResult.ok) {
      return { ok: false, error: uploadResult.error }
    }

    const res = await fetch('/api/extract-expression-sample', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        storagePath: uploadResult.storagePath,
        fileName: uploadResult.fileName,
        instruction: options?.instruction?.trim() || undefined,
        imageMode: options?.imageMode,
      }),
      credentials: 'same-origin',
    })

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'Extraction failed' }))
      return { ok: false, error: err.error || 'Could not extract text from this file' }
    }

    const data = await res.json()
    return { ok: true, text: data.text, chars: data.chars }
  }

  const formData = new FormData()
  formData.append('file', file)
  if (options?.instruction?.trim()) {
    formData.append('instruction', options.instruction.trim())
  }
  if (options?.imageMode) {
    formData.append('imageMode', options.imageMode)
  }

  const res = await fetch('/api/extract-expression-sample', {
    method: 'POST',
    body: formData,
    credentials: 'same-origin',
  })

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Extraction failed' }))
    return { ok: false, error: err.error || 'Could not extract text from this file' }
  }

  const data = await res.json()
  return { ok: true, text: data.text, chars: data.chars }
}

/** Extract plain text from an uploaded capture attachment (client-side). */
export async function extractUploadedDocumentText(
  file: File,
  options?: ExtractDocumentOptions
): Promise<ExtractUploadedDocumentResult> {
  if (file.size > MAX_UPLOADED_DOCUMENT_BYTES) {
    return { ok: false, error: 'File is larger than 25MB' }
  }

  const ext = extension(file.name)
  if (!ext || !ACCEPTED_EXTENSIONS.has(ext)) {
    return { ok: false, error: 'Unsupported file type' }
  }

  if (ext === 'txt') {
    return readTextFile(file, (raw) => formatIfLabelledTranscript(file.name, raw))
  }

  if (ext === 'md') {
    return readTextFile(file, (raw) => formatIfLabelledTranscript(file.name, stripMarkdown(raw)))
  }

  if (ext === 'vtt' || ext === 'srt') {
    return readTextFile(file, (raw) =>
      formatTranscriptForCapture(parseTranscriptFile(file.name, raw))
    )
  }

  // Everything else — documents, images and audio — is extracted by the API so
  // provider keys and large uploads stay server-side.
  if (!CLIENT_TEXT_EXTENSIONS.has(ext)) {
    try {
      return await extractViaApi(file, options)
    } catch {
      return { ok: false, error: 'Failed to read file' }
    }
  }

  return { ok: false, error: 'Unsupported file type' }
}
