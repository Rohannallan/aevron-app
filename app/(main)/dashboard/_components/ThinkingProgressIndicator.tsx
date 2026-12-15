'use client'

const THINKING_PROGRESS_KEYFRAMES = `
  @keyframes pulse-slide {
    0% { background-position: -200% 0; }
    100% { background-position: 200% 0; }
  }
  @keyframes fade-pulse {
    0%, 100% { opacity: 0.35; }
    50% { opacity: 0.65; }
  }
`

type ThinkingProgressIndicatorProps = {
  label: string
}

/** Shared post-capture / file-analysis progress bar + label. */
export function ThinkingProgressIndicator({ label }: ThinkingProgressIndicatorProps) {
  return (
    <>
      <style>{THINKING_PROGRESS_KEYFRAMES}</style>
      <div
        style={{
          width: '100%',
          padding: '16px 0',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 480,
            height: 2,
            borderRadius: 2,
            background: 'linear-gradient(90deg, transparent, #8b5cf6, transparent)',
            backgroundSize: '200% 100%',
            animation: 'pulse-slide 2s ease-in-out infinite',
          }}
        />
        <span
          style={{
            width: '100%',
            maxWidth: 480,
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: 'rgba(255,255,255,0.35)',
            letterSpacing: '0.04em',
            animation: 'fade-pulse 2s ease-in-out infinite',
            textAlign: 'center',
          }}
        >
          {label}
        </span>
      </div>
    </>
  )
}
