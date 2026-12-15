import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { isFamilyRelationship } from '@/lib/connections/agency'

/**
 * List user-dismissed (user_archived) semantic edges for an idea — for restore UI.
 * GET /api/connections/dismissed?idea_id=
 */
export async function GET(request: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const ideaId = new URL(request.url).searchParams.get('idea_id')
    if (!ideaId) {
      return NextResponse.json({ error: 'idea_id required' }, { status: 400 })
    }

    const { data: edges, error } = await supabase
      .from('knowledge_graph_edges')
      .select(
        'id, source_idea_id, target_idea_id, insight, strength_score, relationship_type, dismiss_reason, archived_at, origin'
      )
      .eq('user_id', user.id)
      .eq('user_archived', true)
      .or(`source_idea_id.eq.${ideaId},target_idea_id.eq.${ideaId}`)
      .order('archived_at', { ascending: false })
      .limit(40)

    if (error) {
      console.error('[api/connections/dismissed]', error)
      return NextResponse.json({ error: 'Failed to load' }, { status: 500 })
    }

    const semantic = (edges ?? []).filter(
      (e) => !isFamilyRelationship(e.relationship_type)
    )

    const peerIds = [
      ...new Set(
        semantic.flatMap((e) =>
          e.source_idea_id === ideaId ? [e.target_idea_id] : [e.source_idea_id]
        )
      ),
    ]

    const { data: peers } = peerIds.length
      ? await supabase
          .from('ideas')
          .select('id, raw_content')
          .eq('user_id', user.id)
          .in('id', peerIds)
      : { data: [] as { id: string; raw_content: string }[] }

    const labelById = new Map(
      (peers ?? []).map((p) => [p.id, p.raw_content?.trim() ?? ''])
    )

    const items = semantic.map((e) => {
      const peerId =
        e.source_idea_id === ideaId ? e.target_idea_id : e.source_idea_id
      const label = labelById.get(peerId) ?? 'Idea'
      return {
        edge_id: e.id,
        peer_idea_id: peerId,
        peer_label: label.length > 80 ? `${label.slice(0, 80)}…` : label,
        insight: e.insight,
        strength_score: e.strength_score,
        dismiss_reason: e.dismiss_reason,
        archived_at: e.archived_at,
        origin: e.origin,
      }
    })

    return NextResponse.json({ items })
  } catch (error) {
    console.error('[api/connections/dismissed] GET failed:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
