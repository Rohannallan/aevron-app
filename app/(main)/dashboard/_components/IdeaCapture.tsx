'use client'

import { useActionState, useEffect, useState } from 'react'
import { captureIdea } from '@/app/actions/ideas'
import VoiceCapture from './VoiceCapture'

export default function IdeaCapture() {
  const [state, action, pending] = useActionState(captureIdea, null)
  const [content, setContent] = useState('')

  useEffect(() => {
    if (state?.success) setContent('')
  }, [state])

  return (
    <form action={action} className="space-y-3">
      <textarea
        name="raw_content"
        value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder="What's on your mind? Drop a raw idea, a URL, a quote, a question…"
        required
        rows={4}
        className="w-full rounded-xl bg-zinc-900 border border-zinc-800 px-4 py-3 text-sm text-zinc-50 placeholder-zinc-500 focus:outline-none focus:border-zinc-700 resize-none transition-colors"
      />
      {state?.error && <p className="text-sm text-red-400">{state.error}</p>}
      <div className="flex items-center justify-between">
        <VoiceCapture onTranscribed={setContent} />
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-zinc-50 px-5 py-2.5 text-sm font-medium text-zinc-950 transition-colors hover:bg-zinc-200 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {pending ? 'Capturing…' : 'Capture idea'}
        </button>
      </div>
    </form>
  )
}
