import { NextResponse } from 'next/server'
import { waitUntil } from '@vercel/functions'
import { createClient } from '@/lib/supabase/server'
import {
  runBatchCapturePipeline,
  runProjectCapturePipeline,
} from '@/lib/agents/capture-pipeline'
import { trackFireAndForget } from '@/lib/agents/track-fire-and-forget'
import { createServiceClient } from '@/lib/supabase/service'
import {
  handoffCaptureToExplorer,
  maybeHandoffAccompanyingMessage,
} from '@/lib/capture/explorer-handoff'
import {
  resolveGateForRouteIntent,
  type CaptureRouteIntent,
} from '@/lib/capture/resolve-confirm-gate'
import type { CaptureSemanticState } from '@/lib/capture/capture-semantic-classifier'

export const maxDuration = 300

type ParsedIdea = { text: string; routeIntent: CaptureRouteIntent }

function parseIdeasBody(raw: unknown): ParsedIdea[] {
  if (!Array.isArray(raw)) return []
  const out: ParsedIdea[] = []
  for (const item of raw) {
    if (typeof item === 'string') {
      const text = item.trim()
      if (text) out.push({ text, routeIntent: 'capture' })
      continue
    }
    if (item && typeof item === 'object') {
      const row = item as { text?: unknown; content?: unknown; routeIntent?: unknown }
      const text = String(row.text ?? row.content ?? '').trim()
      if (!text) continue
      const routeIntent: CaptureRouteIntent =
        row.routeIntent === 'explore' ? 'explore' : 'capture'
      out.push({ text, routeIntent })
    }
  }
  return out
}

export async function POST(request: Request) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const body = await request.json()
  const parsed = parseIdeasBody(body?.ideas)
  const sourceUrl: string = body?.source_url?.trim() ?? ''
  const isProject: boolean = body?.is_project === true
  const accompanyingMessage =
    typeof body?.accompanyingMessage === 'string' ? body.accompanyingMessage.trim() : ''

  if (parsed.length < 1 || parsed.length > 5) {
    return NextResponse.json({ error: 'ideas must be an array with 1 to 5 items' }, { status: 400 })
  }

  const serviceClient = createServiceClient()
  const explorerHandoffs: Array<{ ideaId: string; content: string }> = []
  const stampExplore = (ideaId: string, content: string, gate: CaptureSemanticState) => {
    if (gate === 'EXPLORER') explorerHandoffs.push({ ideaId, content })
  }

  if (isProject && parsed.length > 1) {
    const combinedContent = parsed.map((p) => p.text).join('\n\n')
    const gate = await resolveGateForRouteIntent({
      text: combinedContent,
      routeIntent: 'capture',
    })

    const { data: idea, error: insertError } = await supabase
      .from('ideas')
      .insert({
        user_id: user.id,
        raw_content: combinedContent,
        status: 'raw',
        source_url: sourceUrl || null,
        persist_decision: 'mint',
        output_agent_gate: { status: gate },
      })
      .select('id')
      .single()

    if (insertError || !idea) {
      console.error('[capture/ideas] project insert failed:', insertError)
      return NextResponse.json({ error: 'Insert failed' }, { status: 500 })
    }

    waitUntil(
      trackFireAndForget(
        'capture-ideas-project',
        { userId: user.id, ideaId: idea.id },
        () =>
          runProjectCapturePipeline({
            ideaId: idea.id,
            userId: user.id,
            combinedContent,
            supabase,
            serviceClient,
          })
      )
    )

    const sessionId = await maybeHandoffAccompanyingMessage({
      supabase,
      userId: user.id,
      ideaId: idea.id,
      accompanyingMessage,
      scheduleTurn: 'waitUntil',
    })

    return NextResponse.json({
      count: 1,
      ideaIds: [idea.id],
      sessionId: sessionId ?? null,
    })
  }

  const captures: Array<{ ideaId: string; rawContent: string }> = []

  for (const item of parsed) {
    const gate = await resolveGateForRouteIntent({
      text: item.text,
      routeIntent: item.routeIntent,
    })
    const { data: idea, error: insertError } = await supabase
      .from('ideas')
      .insert({
        user_id: user.id,
        raw_content: item.text,
        status: 'raw',
        source_url: sourceUrl || null,
        persist_decision: 'mint',
        output_agent_gate: { status: gate },
      })
      .select('id')
      .single()

    if (insertError || !idea) {
      console.error('[capture/ideas] insert failed:', insertError)
      continue
    }

    captures.push({ ideaId: idea.id, rawContent: item.text })
    stampExplore(idea.id, item.text, gate)
  }

  if (captures.length === 0) {
    return NextResponse.json({ error: 'Insert failed' }, { status: 500 })
  }

  waitUntil(
    trackFireAndForget(
      'capture-ideas-batch',
      { userId: user.id, ideaIds: captures.map((c) => c.ideaId) },
      () =>
        runBatchCapturePipeline({
          captures,
          userId: user.id,
          supabase,
          serviceClient,
        })
    )
  )

  let sessionId: string | undefined
  if (explorerHandoffs.length > 0) {
    const first = explorerHandoffs[0]
    const handoff = await handoffCaptureToExplorer({
      supabase,
      userId: user.id,
      content: first.content,
      ideaId: first.ideaId,
      persistDecision: 'reply_only',
      scheduleTurn: 'waitUntil',
    })
    if (handoff.ok) sessionId = handoff.sessionId
  }

  if (!sessionId) {
    sessionId = await maybeHandoffAccompanyingMessage({
      supabase,
      userId: user.id,
      ideaId: captures[0].ideaId,
      accompanyingMessage,
      scheduleTurn: 'waitUntil',
    })
  }

  return NextResponse.json({
    count: captures.length,
    ideaIds: captures.map((c) => c.ideaId),
    sessionId: sessionId ?? null,
  })
}
