import mammoth from 'mammoth'
// Main package entry runs debug self-test when module.parent is unset (Next.js bundle).
import pdfParse from 'pdf-parse/lib/pdf-parse.js'
import { AUDIO_UPLOAD_EXTENSIONS, MAX_UPLOADED_DOCUMENT_BYTES } from '@/lib/uploaded-document'
import {
  formatIfLabelledTranscript,
  formatTranscriptForCapture,
  parseTranscriptFile,
} from '@/lib/transcript/parse-captions'
import { transcribeAudio } from '@/lib/speech/transcribe'
import * as XLSX from 'xlsx'

export const MAX_EXPRESSION_SAMPLE_BYTES = MAX_UPLOADED_DOCUMENT_BYTES

export type ExtractExpressionSampleResult =
  | { ok: true; text: string; chars: number }
  | { ok: false; error: string }

async function extractXlsxText(bytes: ArrayBuffer): Promise<ExtractExpressionSampleResult> {
  try {
    const workbook = XLSX.read(bytes, { type: 'array' })

    const sheets: string[] = []
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName]
      const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false })
      if (csv.trim()) {
        sheets.push(`Sheet: ${sheetName}\n${csv}`)
      }
    }

    const text = sheets.join('\n\n')
    if (!text.trim()) {
      return { ok: false, error: 'Could not extract text from this spreadsheet' }
    }
    return { ok: true, text, chars: text.length }
  } catch {
    return { ok: false, error: 'Failed to read spreadsheet' }
  }
}

const AUDIO_MIME_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  webm: 'audio/webm',
  mp4: 'video/mp4',
}

/**
 * An uploaded recording may be in any language, so Whisper detects it rather
 * than being pinned to the thinker's profile. Files above 25MB are already
 * rejected by the caller and by the adapter — V1 has no chunking.
 */
async function transcribeAudioUpload(
  fileName: string,
  ext: string,
  bytes: ArrayBuffer
): Promise<ExtractExpressionSampleResult> {
  const file = new File([bytes], fileName, {
    type: AUDIO_MIME_TYPES[ext] ?? 'application/octet-stream',
  })

  const result = await transcribeAudio({ file, languageMode: 'auto' })
  if (!result.ok) {
    return { ok: false, error: result.error }
  }

  // Whisper does not diarize, but a dictated recording may name its speakers
  // inline. Those turns are labelled; anything else stays plain prose.
  const text = formatIfLabelledTranscript(fileName, result.text).trim()
  if (!text) {
    return { ok: false, error: 'No speech detected in this audio' }
  }
  return { ok: true, text, chars: text.length }
}

export async function extractExpressionSampleText(
  fileName: string,
  bytes: ArrayBuffer
): Promise<ExtractExpressionSampleResult> {
  if (bytes.byteLength > MAX_EXPRESSION_SAMPLE_BYTES) {
    return { ok: false, error: 'File is larger than 25MB' }
  }

  const ext = fileName.split('.').pop()?.toLowerCase()

  if (ext === 'txt') {
    const decoded = new TextDecoder().decode(bytes)
    const text = formatIfLabelledTranscript(fileName, decoded).trim()
    if (!text) {
      return { ok: false, error: 'Could not extract text from this file' }
    }
    return { ok: true, text, chars: text.length }
  }

  if (ext === 'vtt' || ext === 'srt') {
    const parsed = parseTranscriptFile(fileName, new TextDecoder().decode(bytes))
    const text = formatTranscriptForCapture(parsed)
    if (!text) {
      return { ok: false, error: 'Could not extract text from this file' }
    }
    return { ok: true, text, chars: text.length }
  }

  if (ext && AUDIO_UPLOAD_EXTENSIONS.has(ext)) {
    return transcribeAudioUpload(fileName, ext, bytes)
  }

  if (ext === 'docx') {
    try {
      // mammoth's `arrayBuffer` option is browser-only; in Node it throws
      // "Could not find file in options". Pass a Buffer instead.
      const result = await mammoth.extractRawText({ buffer: Buffer.from(bytes) })
      const text = result.value.trim()
      if (!text) {
        return { ok: false, error: 'Could not extract text from this document' }
      }
      return { ok: true, text, chars: text.length }
    } catch (err) {
      console.error('[extract-expression-sample] DOCX error:', err)
      return { ok: false, error: 'Failed to read file' }
    }
  }

  if (ext === 'pdf') {
    try {
      const result = await pdfParse(Buffer.from(bytes))
      const text = (result.text ?? '').trim()
      if (!text) {
        return { ok: false, error: 'Could not extract text from this PDF' }
      }
      return { ok: true, text, chars: text.length }
    } catch (err) {
      console.error('[extract-expression-sample] PDF error:', err)
      return { ok: false, error: 'Failed to read file' }
    }
  }

  if (ext === 'xlsx' || ext === 'xls') {
    return extractXlsxText(bytes)
  }

  return { ok: false, error: 'Unsupported file type' }
}

/** @deprecated Use MAX_EXPRESSION_SAMPLE_BYTES */
export const MAX_WRITING_SAMPLE_BYTES = MAX_EXPRESSION_SAMPLE_BYTES

/** @deprecated Use extractExpressionSampleText */
export const extractWritingSampleText = extractExpressionSampleText

/** @deprecated Use ExtractExpressionSampleResult */
export type ExtractWritingSampleResult = ExtractExpressionSampleResult
