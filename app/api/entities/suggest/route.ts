import { createClient } from '@/lib/supabase/server'
import { NextRequest, NextResponse } from 'next/server'
import { suggestEntities } from '@/lib/entities/suggest'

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

  const draft =
    body && typeof body === 'object' && typeof (body as { draft?: unknown }).draft === 'string'
      ? (body as { draft: string }).draft
      : ''
  const query =
    body && typeof body === 'object' && typeof (body as { q?: unknown }).q === 'string'
      ? (body as { q: string }).q
      : ''

  try {
    const result = await suggestEntities(supabase, user.id, draft, query, 8)
    return NextResponse.json(result)
  } catch (err) {
    console.error('[api/entities/suggest]', err)
    // Fail soft so CaptureBar can still offer Create “query”
    return NextResponse.json({ suggested: [], matches: [] })
  }
}
