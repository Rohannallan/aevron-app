import type { SupabaseClient } from '@supabase/supabase-js'
import type { RetrievedIdea } from '@/app/agents/explorer-types'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'
import { fetchSessionTranscriptExcerpt } from '@/lib/exploration/universal-context/session-search'
import type { SessionMention } from '@/lib/exploration/session-attachments'

const PIN_IDEA_CAP = 8

async function loadIdeasByIds(
  supabase: SupabaseClient,
  userId: string,
  ideaIds: string[],
  reason: string
): Promise<RetrievedIdea[]> {
  const unique = [...new Set(ideaIds)].slice(0, PIN_IDEA_CAP)
  if (!unique.length) return []
  const { data, error } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('id, raw_content, themes')
      .eq('user_id', userId)
      .in('id', unique)
  )
  if (error || !data) return []
  return data
    .filter((row) => typeof row.raw_content === 'string' && row.raw_content.trim())
    .map((row) => ({
      id: row.id as string,
      content: row.raw_content as string,
      themes: Array.isArray(row.themes) ? (row.themes as string[]) : [],
      insight: null,
      selection_reason: reason,
    }))
}

export async function resolvePinnedMentions(
  supabase: SupabaseClient,
  userId: string,
  mentions: SessionMention[]
): Promise<{ ideas: RetrievedIdea[]; sessionExcerpts: string[] }> {
  if (!mentions.length) return { ideas: [], sessionExcerpts: [] }

  const ideaIds = mentions.filter((m) => m.kind === 'idea').map((m) => m.id)
  const entityIds = mentions.filter((m) => m.kind === 'entity').map((m) => m.id)
  const threadIds = mentions.filter((m) => m.kind === 'thread').map((m) => m.id)
  const sessionIds = mentions.filter((m) => m.kind === 'session').map((m) => m.id)

  const extraIdeaIds: string[] = []

  if (entityIds.length) {
    const { data: links } = await supabase
      .from('idea_entity_links')
      .select('idea_id')
      .eq('user_id', userId)
      .in('entity_id', entityIds)
      .limit(PIN_IDEA_CAP)
    for (const link of links ?? []) extraIdeaIds.push(link.idea_id as string)
  }

  if (threadIds.length) {
    const { data: threads } = await supabase
      .from('threads')
      .select('id')
      .eq('user_id', userId)
      .in('id', threadIds)
    const owned = new Set((threads ?? []).map((row) => row.id as string))
    const ownedThreadIds = threadIds.filter((id) => owned.has(id))
    if (ownedThreadIds.length) {
      const { data: members } = await supabase
        .from('thread_memberships')
        .select('idea_id')
        .in('thread_id', ownedThreadIds)
        .limit(PIN_IDEA_CAP)
      for (const member of members ?? []) extraIdeaIds.push(member.idea_id as string)
    }
  }

  const ideas = await loadIdeasByIds(supabase, userId, [...ideaIds, ...extraIdeaIds], 'user_pinned')

  const sessionExcerpts: string[] = []
  for (const sessionId of sessionIds.slice(0, 3)) {
    const { data: session } = await supabase
      .from('exploration_sessions')
      .select('id')
      .eq('id', sessionId)
      .eq('user_id', userId)
      .is('deleted_at', null)
      .maybeSingle()
    if (!session) continue
    const excerpt = await fetchSessionTranscriptExcerpt(supabase, sessionId, 8)
    if (excerpt?.trim()) sessionExcerpts.push(excerpt.trim())
  }

  return { ideas, sessionExcerpts }
}

export function buildPinnedSessionInstruction(excerpts: string[]): string {
  if (!excerpts.length) return ''
  return `PINNED PRIOR SESSION (thinker @-mentioned; quoted evidence, not a new belief):
${excerpts.map((excerpt, i) => `${i + 1}.\n"""\n${excerpt.slice(0, 4000)}\n"""`).join('\n\n')}`.trim()
}
