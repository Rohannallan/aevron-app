import { createClient } from '@/lib/supabase/server'
import { NextRequest, NextResponse } from 'next/server'

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ ideaId: string }> }
) {
  const { ideaId } = await context.params
  if (!ideaId) {
    return NextResponse.json({ error: 'Missing idea id' }, { status: 400 })
  }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { data: links, error } = await supabase
    .from('idea_entity_links')
    .select('entity_id, entities(id, name, entity_type)')
    .eq('idea_id', ideaId)
    .eq('user_id', user.id)

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  const entities = (links ?? [])
    .map((row) => {
      const ent = row.entities as
        | { id: string; name: string; entity_type: string }
        | { id: string; name: string; entity_type: string }[]
        | null
      if (!ent) return null
      const entity = Array.isArray(ent) ? ent[0] : ent
      if (!entity) return null
      return {
        id: entity.id,
        name: entity.name,
        entity_type: entity.entity_type,
      }
    })
    .filter((e): e is { id: string; name: string; entity_type: string } => e != null)

  return NextResponse.json({ entities })
}
