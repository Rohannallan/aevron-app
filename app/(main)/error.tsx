'use client'

export default function MainAppError({
  error,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 16,
        padding: 32,
        background: '#0d0d14',
        fontFamily: 'Inter, sans-serif',
        textAlign: 'center',
      }}
    >
      <p style={{ margin: 0, fontSize: 15, color: 'rgba(255,255,255,0.55)' }}>
        Something went wrong loading your workspace.
      </p>
      <p style={{ margin: 0, fontSize: 12, color: 'rgba(255,255,255,0.28)', maxWidth: 420 }}>
        {error.message || 'Please try again. Your thoughts are safe.'}
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        style={{
          marginTop: 8,
          padding: '10px 20px',
          borderRadius: 20,
          border: '1px solid rgba(139,92,246,0.35)',
          background: 'rgba(139,92,246,0.12)',
          color: '#c4b5fd',
          fontSize: 13,
          fontWeight: 500,
          cursor: 'pointer',
        }}
      >
        Reload
      </button>
    </main>
  )
}
