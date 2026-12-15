'use client'

import { useState, useRef, useEffect } from 'react'

type RecordingState = 'idle' | 'recording' | 'processing'

interface Props {
  onTranscribed: (text: string) => void
}

export default function VoiceCapture({ onTranscribed }: Props) {
  const [state, setState] = useState<RecordingState>('idle')
  const [error, setError] = useState<string | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])

  useEffect(() => {
    return () => {
      const recorder = recorderRef.current
      if (recorder && recorder.state !== 'inactive') recorder.stop()
      streamRef.current?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  async function startRecording() {
    setError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4'
      const recorder = new MediaRecorder(stream, { mimeType })
      chunksRef.current = []

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data)
      }

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop())
        setState('processing')

        const ext = mimeType === 'audio/webm' ? 'webm' : 'mp4'
        const blob = new Blob(chunksRef.current, { type: mimeType })
        const formData = new FormData()
        formData.append('audio', blob, `recording.${ext}`)

        try {
          const res = await fetch('/api/voice', { method: 'POST', body: formData })
          if (!res.ok) throw new Error(await res.text())
          const { text } = await res.json()
          onTranscribed(text)
        } catch {
          setError('Transcription failed. Try again.')
        } finally {
          setState('idle')
        }
      }

      recorder.start()
      recorderRef.current = recorder
      setState('recording')
    } catch {
      setError('Microphone access denied. Check browser permissions.')
    }
  }

  function stopRecording() {
    recorderRef.current?.stop()
    recorderRef.current = null
  }

  return (
    <div className="flex items-center gap-2">
      {state === 'idle' && (
        <button
          type="button"
          onClick={startRecording}
          className="flex items-center gap-1.5 rounded-lg bg-zinc-800 border border-zinc-700 px-3 py-2 text-xs text-zinc-400 hover:text-zinc-200 hover:border-zinc-600 transition-colors"
        >
          <span className="w-2 h-2 rounded-full bg-zinc-500" />
          Voice
        </button>
      )}
      {state === 'recording' && (
        <button
          type="button"
          onClick={stopRecording}
          className="flex items-center gap-1.5 rounded-lg bg-red-950/60 border border-red-800/60 px-3 py-2 text-xs text-red-400 hover:text-red-300 transition-colors"
        >
          <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
          Stop recording
        </button>
      )}
      {state === 'processing' && (
        <span className="flex items-center gap-1.5 text-xs text-zinc-500">
          <span className="w-2 h-2 rounded-full bg-zinc-600 animate-pulse" />
          Transcribing…
        </span>
      )}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  )
}
