import { createClient } from '@/lib/supabase/server'
import { NextRequest, NextResponse } from 'next/server'
import { getOpenAI } from '@/lib/openai/client'

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get('q')?.trim()
  if (!query) {
    return NextResponse.json({ error: 'Missing q param' }, { status: 400 })
  }

  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const response = await getOpenAI().embeddings.create({
    model: 'text-embedding-3-small',
    input: query,
  })
  const embedding = response.data[0].embedding

  const { data: results, error } = await supabase.rpc('find_similar_ideas', {
    query_embedding: embedding,
    match_user_id: user.id,
    match_count: 10,
    // match_idea_id omitted (null default) — search across all ideas
  })

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  return NextResponse.json({ results: results ?? [] })
}
