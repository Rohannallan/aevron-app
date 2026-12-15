'use client'

import { useState } from 'react'

type Status = 'idle' | 'loading' | 'done' | 'error'

export default function UrlCapture() {
  const [url, setUrl] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  const [message, setMessage] = useState('')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = url.trim()
    if (!trimmed) return

    setStatus('loading')
    setMessage('')

    try {
      const res = await fetch('/api/capture/url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Failed to process URL')
      setMessage(`${data.count} idea${data.count === 1 ? '' : 's'} captured`)
      setStatus('done')
      setUrl('')
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not process URL')
      setStatus('error')
    }
  }

  return (
    <div className="space-y-2">
      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <input
          type="url"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value)
            setStatus('idle')
            setMessage('')
          }}
          placeholder="Paste a URL to extract ideas…"
          className="flex-1 rounded-xl bg-zinc-900 border border-zinc-800 px-4 py-2.5 text-sm text-zinc-50 placeholder-zinc-500 focus:outline-none focus:border-zinc-700 transition-colors"
        />
        <button
          type="submit"
          disabled={status === 'loading' || !url.trim()}
          className="rounded-lg bg-zinc-800 border border-zinc-700 px-4 py-2.5 text-sm text-zinc-300 hover:text-zinc-50 hover:border-zinc-600 transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
        >
          {status === 'loading' ? 'Processing…' : 'Extract ideas'}
        </button>
      </form>
      {message && (
        <p className={`text-xs pl-1 ${status === 'done' ? 'text-green-500' : 'text-red-400'}`}>
          {message}
        </p>
      )}
    </div>
  )
}
