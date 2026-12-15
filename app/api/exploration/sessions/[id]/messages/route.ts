import type { SupabaseClient } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/server'
import { fetchExplorationSessionPage } from '@/lib/data/fetch-exploration-session'
import type { ExplorationSession, SendMessageRequest } from '@/app/agents/explorer-types'
import { runExplorerTurn } from '@/app/agents/explorer'
import {
  deleteLastTurnPair,
  SessionMutationConflict,
  truncateSessionFromTurn,
} from '@/lib/exploration/session-message-mutations'
import { validateSendMessageRequest } from '@/lib/exploration/validate-send-message'
import { parseSessionAttachments, resolveTurnContent } from '@/lib/exploration/session-attachments'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: sessionId } = await params

    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const cursor = new URL(request.url).searchParams.get('beforeTurn')
    const beforeTurn = cursor === null ? undefined : Number(cursor)
    if (beforeTurn !== undefined && (!Number.isSafeInteger(beforeTurn) || beforeTurn < 1)) {
      return Response.json({ error: 'Invalid page cursor' }, { status: 400 })
    }
    const pageData = await fetchExplorationSessionPage(supabase, sessionId, user.id, beforeTurn)
    if (!pageData) {
      return new Response(JSON.stringify({ error: 'Session not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ messages: pageData.messages, olderCursor: pageData.olderCursor }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' },
    })
  } catch (error) {
    console.error('[api/exploration/sessions] messages GET failed:', error)
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}

async function resolveMessageContent(
  body: SendMessageRequest,
  supabase: SupabaseClient,
  sessionId: string
): Promise<string | null> {
  if (body.turn_action === 'regenerate') {
    const deleted = await deleteLastTurnPair(supabase, sessionId)
    return deleted?.userContent?.trim() ?? body.content?.trim() ?? null
  }

  return resolveTurnContent(body.content, parseSessionAttachments(body.attachments))
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: sessionId } = await params

    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    let rawBody: unknown
    try {
      rawBody = await request.json()
    } catch {
      return Response.json({ error: 'Invalid JSON request' }, { status: 400 })
    }
    const parsed = validateSendMessageRequest(rawBody)
    if (!parsed.ok) {
      return Response.json({ error: parsed.error }, { status: 400 })
    }
    const body: SendMessageRequest = parsed.request

    const { data: loadedSession } = await supabase
      .from('exploration_sessions')
      .select('*')
      .eq('id', sessionId)
      .eq('user_id', user.id)
      .is('deleted_at', null)
      .single()
    let session = loadedSession

    if (!session) {
      return new Response(JSON.stringify({ error: 'Session not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (session.status !== 'active') {
      return new Response(JSON.stringify({
        error: 'Session is not active',
        code: 'session_not_active',
      }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    if (!session.static_context) {
      return new Response(JSON.stringify({ error: 'Session context missing' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const recovery = await supabase.rpc('recover_stale_explorer_turn', { p_session_id: sessionId })
    if (recovery.error) throw new Error('Could not check the previous response attempt')
    if (recovery.data === 'running') {
      return Response.json({ error: 'A response is still in progress. Wait for it to finish before retrying.' }, { status: 409 })
    }

    if (body.replace_from_turn != null) {
      await truncateSessionFromTurn(supabase, sessionId, body.replace_from_turn)
    }
    const content = await resolveMessageContent(body, supabase, sessionId)
    if (!content) return Response.json({ error: 'No message to regenerate' }, { status: 400 })

    if (recovery.data === 'recovered' || body.replace_from_turn != null || body.turn_action === 'regenerate') {
      const refreshed = await supabase.from('exploration_sessions').select('*')
        .eq('id', sessionId).eq('user_id', user.id).single()
      if (refreshed.error || !refreshed.data) throw new Error('Could not reload the revised session')
      session = refreshed.data
    }

    const { data: userSession } = await supabase
      .from('user_sessions')
      .select('last_visited_at')
      .eq('user_id', user.id)
      .maybeSingle()

    const stream = runExplorerTurn(
      session as ExplorationSession,
      content,
      supabase,
      {
        sinceLastVisit: userSession?.last_visited_at ?? null,
        quotedSelection: body.quoted_selection,
        turnAction: body.turn_action ?? 'normal',
        abortSignal: request.signal,
        attachments: body.attachments,
        mentions: body.mentions,
      }
    )

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Transfer-Encoding': 'chunked',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (error) {
    if (error instanceof SessionMutationConflict) {
      return Response.json({ error: error.message }, { status: 409 })
    }
    console.error('[api/exploration/sessions] messages POST failed:', error)
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}
