import { getOpenAI } from '@/lib/openai/client'
import {
  normalizePreferredLanguage,
  toWhisperLanguageCode,
} from '@/lib/language/reply-language'
import { MAX_UPLOADED_DOCUMENT_BYTES } from '@/lib/uploaded-document'

/**
 * The only Whisper-shaped code in the app. `SPEECH_PROVIDER` is openai-only for
 * V1 — if quality is judged bad later, swap the model/provider inside this
 * module (e.g. `gpt-4o-mini-transcribe`) and leave every caller untouched.
 */
export const SPEECH_PROVIDER = 'openai'

const SPEECH_MODEL = 'whisper-1'

/** Whisper's own upload ceiling; matches the shared attachment cap. */
export const MAX_SPEECH_BYTES = MAX_UPLOADED_DOCUMENT_BYTES

export type TranscribeAudioFailureCode =
  | 'empty_audio'
  | 'too_large'
  | 'no_speech'
  | 'provider_error'

export type TranscribeAudioResult =
  | { ok: true; text: string; language?: string }
  | { ok: false; error: string; code?: TranscribeAudioFailureCode }

export type TranscribeAudioInput = {
  file: File
  /**
   * `profile` pins Whisper to the thinker's preferred language (live mic);
   * `auto` lets Whisper detect it (uploaded recordings in any language).
   */
  languageMode: 'profile' | 'auto'
  preferredLanguage?: string | null
}

/** Transcribe one audio file. Never throws — callers map the failure to HTTP. */
export async function transcribeAudio({
  file,
  languageMode,
  preferredLanguage,
}: TranscribeAudioInput): Promise<TranscribeAudioResult> {
  if (file.size === 0) {
    return { ok: false, error: 'Audio file is empty', code: 'empty_audio' }
  }
  if (file.size > MAX_SPEECH_BYTES) {
    return { ok: false, error: 'Audio is larger than 25MB', code: 'too_large' }
  }

  const language =
    languageMode === 'profile'
      ? toWhisperLanguageCode(normalizePreferredLanguage(preferredLanguage))
      : null

  try {
    const transcription = await getOpenAI().audio.transcriptions.create({
      file,
      model: SPEECH_MODEL,
      ...(language ? { language } : {}),
    })

    const text = (transcription.text ?? '').trim()
    if (!text) {
      return { ok: false, error: 'No speech detected in this audio', code: 'no_speech' }
    }

    return { ok: true, text, ...(language ? { language } : {}) }
  } catch (err) {
    console.error('[speech] transcription error:', err)
    return { ok: false, error: 'Transcription failed', code: 'provider_error' }
  }
}
