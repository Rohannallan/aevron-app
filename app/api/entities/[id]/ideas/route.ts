import { createClient } from '@/lib/supabase/server'
import { NextRequest, NextResponse } from 'next/server'
import { listIdeasForEntity } from '@/lib/entities'

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id: entityId } = await context.params
  if (!entityId) {
    return NextResponse.json({ error: 'Missing entity id' }, { status: 400 })
  }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { data: entity, error } = await supabase
    .from('entities')
    .select('id, name, entity_type, normalized_name, created_at')
    .eq('id', entityId)
    .eq('user_id', user.id)
    .maybeSingle()

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  if (!entity) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const ideas = await listIdeasForEntity(supabase, user.id, entityId)
  return NextResponse.json({ entity, ideas })
}
