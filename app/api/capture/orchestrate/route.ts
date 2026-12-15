import { waitUntil } from '@vercel/functions'
import { NextResponse } from 'next/server'
import { authorizeCronRequest } from '@/lib/agents/cron-auth'
import {
  runCaptureOrchestratePhase,
  type CaptureOrchestrateBody,
} from '@/lib/agents/capture-orchestrate'
import { trackFireAndForget } from '@/lib/agents/track-fire-and-forget'
import { createServiceClient } from '@/lib/supabase/service'

// Fresh 300s budget after connector finishes. Inline orchestrate in the same
// capture invocation was dying at maxDuration with edges but no analyst output.
export const maxDuration = 300

export async function POST(request: Request) {
  const denied = authorizeCronRequest(request)
  if (denied) return denied

  let body: CaptureOrchestrateBody
  try {
    body = (await request.json()) as CaptureOrchestrateBody
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const { ideaId, userId, ideaContent, captureMeta, sessionContext, sessionId } = body ?? {}
  if (
    typeof ideaId !== 'string' ||
    typeof userId !== 'string' ||
    typeof ideaContent !== 'string' ||
    !captureMeta ||
    typeof captureMeta !== 'object'
  ) {
    return NextResponse.json({ error: 'Invalid body' }, { status: 400 })
  }

  const serviceClient = createServiceClient()
  // Return immediately so the capture invocation can exit; work continues here
  // under this route's own maxDuration.
  waitUntil(
    trackFireAndForget('capture-orchestrate', { userId, ideaId }, () =>
      runCaptureOrchestratePhase({
        ideaId,
        userId,
        ideaContent,
        captureMeta,
        sessionContext:
          typeof sessionContext === 'string' ? sessionContext : undefined,
        sessionId: typeof sessionId === 'string' ? sessionId : undefined,
        serviceClient,
      })
    )
  )

  return NextResponse.json({ ok: true, accepted: true, ideaId })
}
