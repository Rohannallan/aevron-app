import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getOpenAI } from '@/lib/openai/client'
import { suggestEntities } from '@/lib/entities/suggest'
import { searchExplorationSessions } from '@/lib/exploration/universal-context/session-search'
export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const q = request.nextUrl.searchParams.get('q')?.trim() ?? ''
  const draft = request.nextUrl.searchParams.get('draft')?.trim() ?? ''

  const entities = await suggestEntities(supabase, user.id, draft, q, 6).catch(() => ({
    suggested: [],
    matches: [],
  }))

  let ideas: Array<{ id: string; content: string }> = []
  if (q.length >= 2) {
    try {
      const embedding = await getOpenAI().embeddings.create({
        model: 'text-embedding-3-small',
        input: q,
      })
      const { data } = await supabase.rpc('find_similar_ideas', {
        query_embedding: embedding.data[0].embedding,
        match_user_id: user.id,
        match_count: 6,
      })
      ideas = (data ?? [])
        .filter((row: { id?: string; raw_content?: string }) => row.id && row.raw_content)
        .map((row: { id: string; raw_content: string }) => ({
          id: row.id,
          content: row.raw_content,
        }))
    } catch {
      ideas = []
    }
  }

  const sessions =
    q.length >= 2
      ? (await searchExplorationSessions(supabase, user.id, q, 5)).map((row) => ({
          id: row.session_id,
          entry_angle: row.entry_angle,
          session_summary: row.session_summary,
        }))
      : []

  let threads: Array<{ id: string; title: string }> = []
  if (q.length >= 2) {
    const needle = q.replace(/[%_\\]/g, '').slice(0, 80)
    const { data } = await supabase
      .from('threads')
      .select('id, title')
      .eq('user_id', user.id)
      .ilike('title', `%${needle}%`)
      .limit(5)
    threads = (data ?? [])
      .filter((row) => typeof row.title === 'string' && row.title.trim())
      .map((row) => ({ id: row.id as string, title: row.title as string }))
  }

  return NextResponse.json({
    entities: entities.matches ?? [],
    entitySuggested: entities.suggested ?? [],
    ideas,
    sessions,
    threads,
  })
}
