import type { ExtractionOutput } from '@/app/agents/explorer-types'

export type PendingExtractionReview = {
  id: string
  idea_id: string | null
  entry_angle: string
  ended_at: string | null
  status: 'ending' | 'completed'
  ready: boolean
}

export type ExtractionFetchResponse = {
  load_error?: boolean
  session_status?: string | null
  extraction: ExtractionOutput | null
  reviewed_at: string | null
  completion_job: {
    status: 'queued' | 'running' | 'retry_wait' | 'failed' | 'completed'
    attempts: number
    next_attempt_at: string | null
  } | null
}

export async function fetchSessionExtraction(
  sessionId: string
): Promise<ExtractionFetchResponse> {
  const res = await fetch(`/api/exploration/sessions/${sessionId}/extraction`)
  if (!res.ok) {
    return { extraction: null, reviewed_at: null, completion_job: null, load_error: true }
  }
  const data = (await res.json()) as {
    session_status?: string | null
    extraction?: ExtractionOutput | null
    reviewed_at?: string | null
    completion_job?: ExtractionFetchResponse['completion_job']
  }
  return {
    session_status: data.session_status ?? null,
    extraction: data.extraction ?? null,
    reviewed_at: data.reviewed_at ?? null,
    completion_job: data.completion_job ?? null,
  }
}

export async function fetchPendingExtractionReviews(): Promise<
  PendingExtractionReview[]
> {
  const res = await fetch('/api/exploration/reviews/pending')
  if (!res.ok) return []
  const data = (await res.json()) as { sessions?: PendingExtractionReview[] }
  return data.sessions ?? []
}

export async function stampExtractionReviewed(sessionId: string): Promise<boolean> {
  const res = await fetch(`/api/exploration/sessions/${sessionId}/review`, {
    method: 'POST',
  })
  return res.ok
}
