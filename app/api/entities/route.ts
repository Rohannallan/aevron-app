import { createClient } from '@/lib/supabase/server'
import { NextRequest, NextResponse } from 'next/server'
import {
  isEntityType,
  resolveOrCreateEntity,
  searchEntities,
} from '@/lib/entities'

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get('q')?.trim() ?? ''

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const entities = await searchEntities(supabase, user.id, query, 8)
  return NextResponse.json({ entities })
}

export async function POST(request: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const name =
    body && typeof body === 'object' && typeof (body as { name?: unknown }).name === 'string'
      ? (body as { name: string }).name.trim()
      : ''
  const entityTypeRaw =
    body && typeof body === 'object'
      ? (body as { entity_type?: unknown }).entity_type
      : undefined
  const entityType = isEntityType(entityTypeRaw) ? entityTypeRaw : 'person'

  if (!name) {
    return NextResponse.json({ error: 'Name required' }, { status: 400 })
  }

  const entity = await resolveOrCreateEntity(supabase, user.id, name, entityType)
  if (!entity) {
    return NextResponse.json({ error: 'Failed to create entity' }, { status: 500 })
  }

  return NextResponse.json({ entity })
}
