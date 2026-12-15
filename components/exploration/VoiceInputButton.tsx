'use client'

import { MicIcon } from '@/app/(main)/dashboard/_components/Icons'

type Props = {
  isRecording: boolean
  onClick: () => void
  disabled?: boolean
}

/** Mic-only voice control — matches capture dashboard icon styling. */
export default function VoiceInputButton({ isRecording, onClick, disabled = false }: Props) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={isRecording ? 'Stop recording' : 'Voice input'}
      aria-label={isRecording ? 'Stop voice recording' : 'Start voice input'}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: 32,
        height: 32,
        borderRadius: 8,
        border: isRecording
          ? '1px solid rgba(239, 68, 68, 0.45)'
          : '1px solid rgba(255,255,255,0.08)',
        background: isRecording ? 'rgba(239, 68, 68, 0.1)' : 'rgba(255,255,255,0.04)',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.45 : 1,
      }}
    >
      <MicIcon size={15} color={isRecording ? '#ef4444' : '#6b7a8d'} />
    </button>
  )
}
