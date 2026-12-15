import { createClient } from '@/lib/supabase/server'
import { NextRequest, NextResponse } from 'next/server'
import { runTagger } from '@/app/agents/tagger'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { evidenceContentHash } from '@/lib/exploration/evidence-provenance'

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { session_id, approved_ideas } = await req.json() as {
    session_id: string
    approved_ideas: string[]
  }

  if (!session_id || !Array.isArray(approved_ideas)) {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 })
  }

  // Verify session belongs to user
  const { data: session } = await supabase
    .from('exploration_sessions')
    .select('id, extraction_output')
    .eq('id', session_id)
    .eq('user_id', user.id)
    .is('deleted_at', null)
    .single()

  if (!session) return NextResponse.json({ error: 'Session not found' }, { status: 404 })

  const extraction = session.extraction_output as Record<string, unknown> | null
  if (!extraction?.new_ideas) return NextResponse.json({ ok: true, inserted: 0 })

  const newIdeas = extraction.new_ideas as Array<{ content: string; source_session_id: string }>
  const approvedSet = new Set(approved_ideas)
  const toInsert = newIdeas.filter(idea => approvedSet.has(idea.content))

  const serviceClient = createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  let inserted = 0
  const { data: messages, error: messagesError } = await supabase.from('session_messages')
    .select('id, role, content, turn_number').eq('session_id', session_id).eq('user_id', user.id)
  if (messagesError) return NextResponse.json({ error: 'Could not load source evidence' }, { status: 500 })
  for (const item of toInsert) {
    try {
      const { data: ideaId, error } = await serviceClient.rpc('approve_evidenced_idea', {
        p_user_id: user.id, p_key: `session:${session_id}:${evidenceContentHash(item.content)}`,
        p_content: item.content, p_session_id: session_id,
        p_refs: (messages ?? []).filter(m => m.content && item.content.includes(m.content)).map(m => ({
          sourceType: 'session_message', sourceId: m.id, authorRole: m.role,
          stance: 'unknown', quote: m.content, contentHash: evidenceContentHash(m.content),
          locator: { sessionId: session_id, turn: m.turn_number },
        })),
      })
      const newIdea = ideaId ? { id: ideaId as string } : null

      if (error || !newIdea) continue

      try {
        await runTagger(user.id, newIdea.id, serviceClient)
      } catch (e) {
        console.error('[approve] tagger failed:', e)
      }

      inserted++
    } catch (e) {
      console.error('[approve] insert failed:', e)
    }
  }

  return NextResponse.json({ ok: true, inserted })
}
