import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { parseEmbedding } from '@/lib/threads/math'
import {
  getThreadRoutingProposal,
  resolveThreadRoutingProposal,
} from '@/lib/threads/proposals'
import { computeThreadRoutingAccuracy } from '@/lib/threads/accuracy'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ ideaId: string }> }
) {
  const { ideaId } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const [proposal, accuracy] = await Promise.all([
    getThreadRoutingProposal(supabase, user.id, ideaId),
    computeThreadRoutingAccuracy(supabase, user.id),
  ])

  return NextResponse.json({
    proposal,
    defaultAccept: {
      enabled: accuracy.defaultAcceptEnabled,
      accuracy: accuracy.accuracy,
      sampleSize: accuracy.sampleSize,
      gate: accuracy.gate,
      reason: accuracy.reason,
    },
  })
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ ideaId: string }> }
) {
  const { ideaId } = await params
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  let body: {
    action?: string
    threadId?: string | null
    title?: string | null
  }
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const action = body.action
  if (
    action !== 'accept' &&
    action !== 'override' &&
    action !== 'new_thread' &&
    action !== 'link' &&
    action !== 'dismiss'
  ) {
    return NextResponse.json({ error: 'Invalid action' }, { status: 400 })
  }

  const { data: idea } = await supabase
    .from('ideas')
    .select('id, raw_content, embedding')
    .eq('id', ideaId)
    .eq('user_id', user.id)
    .maybeSingle()

  if (!idea) {
    return NextResponse.json({ error: 'Idea not found' }, { status: 404 })
  }

  const embedding = parseEmbedding(idea.embedding)
  if (action !== 'dismiss' && !embedding) {
    return NextResponse.json(
      { error: 'Embedding not ready — try again in a moment' },
      { status: 409 }
    )
  }

  // Service client for membership writes (centroid update + δ) when RLS is tight
  const service = createServiceClient()
  const result = await resolveThreadRoutingProposal({
    supabase: service,
    userId: user.id,
    ideaId,
    captureText: (idea.raw_content as string) ?? '',
    captureEmbedding: embedding ?? [],
    action,
    threadId: body.threadId,
    title: body.title,
  })

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error ?? 'Resolve failed' },
      { status: 500 }
    )
  }

  return NextResponse.json({
    ok: true,
    threadId: result.threadId ?? null,
    previousThreadId: result.previousThreadId ?? null,
    assignment: result.assignment ?? 'noop',
    threadTitle: result.threadTitle ?? null,
  })
}
