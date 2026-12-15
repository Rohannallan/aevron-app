'use client'

/**
 * Live mic capture for surfaces that transcribe through `/api/voice`.
 * Browser `SpeechRecognition` is deliberately not used — every surface goes
 * through the same Whisper adapter so language handling stays in one place.
 */

/** Live mic cap — a longer thought belongs in an uploaded recording. */
export const MAX_VOICE_RECORDING_MS = 3 * 60 * 1000

export type VoiceRecording = { blob: Blob; fileName: string }

export type VoiceRecorderHandle = {
  /** Safe to call twice, and after the 3 minute cap already fired. */
  stop: () => void
}

export type StartVoiceRecordingOptions = {
  /** Fires once the mic stops — whether the caller stopped it or the cap did. */
  onRecorded: (recording: VoiceRecording) => void
  onError: (message: string) => void
}

/** Starts recording, or reports why it could not and returns null. */
export async function startVoiceRecording({
  onRecorded,
  onError,
}: StartVoiceRecordingOptions): Promise<VoiceRecorderHandle | null> {
  let stream: MediaStream
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  } catch {
    onError('Microphone access denied')
    return null
  }

  const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4'
  const extension = mimeType === 'audio/webm' ? 'webm' : 'mp4'

  let recorder: MediaRecorder
  try {
    recorder = new MediaRecorder(stream, { mimeType })
  } catch {
    stream.getTracks().forEach((track) => track.stop())
    onError('Voice recording is not supported in this browser')
    return null
  }

  const chunks: Blob[] = []
  let capTimer = 0

  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data)
  }

  recorder.onstop = () => {
    window.clearTimeout(capTimer)
    stream.getTracks().forEach((track) => track.stop())
    onRecorded({ blob: new Blob(chunks, { type: mimeType }), fileName: `recording.${extension}` })
  }

  const stop = () => {
    if (recorder.state !== 'inactive') recorder.stop()
  }

  recorder.start()
  capTimer = window.setTimeout(stop, MAX_VOICE_RECORDING_MS)

  return { stop }
}

export type TranscribeRecordingResult =
  | { ok: true; text: string }
  | { ok: false; error: string }

/** Sends a recording to the shared Whisper adapter behind `/api/voice`. */
export async function transcribeRecording(
  recording: VoiceRecording
): Promise<TranscribeRecordingResult> {
  const formData = new FormData()
  formData.append('audio', recording.blob, recording.fileName)

  try {
    const res = await fetch('/api/voice', { method: 'POST', body: formData })
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string }
      return { ok: false, error: body.error ?? 'Transcription failed' }
    }
    const data = (await res.json()) as { text?: string }
    const text = data.text?.trim() ?? ''
    if (!text) return { ok: false, error: 'No speech detected' }
    return { ok: true, text }
  } catch {
    return { ok: false, error: 'Voice capture failed' }
  }
}
