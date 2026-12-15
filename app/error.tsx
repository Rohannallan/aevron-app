'use client'

export default function Error({
  error: _error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center gap-4 px-8 text-center"
      style={{ background: '#0d0d14' }}
    >
      <p className="text-sm text-white/50">Something went wrong. Your thought was not saved. Please try again.</p>
      <button
        type="button"
        onClick={reset}
        className="text-sm text-violet-400 transition-colors hover:text-violet-300"
      >
        Try again
      </button>
    </div>
  )
}
