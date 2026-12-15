import type { SupabaseClient } from '@supabase/supabase-js'
import type { ArtifactMatch } from '@/lib/exploration/universal-context/types'
import type { RecallSignals } from '@/lib/exploration/universal-context/recall-signals'
import { looksLikeCopyableArtifact } from '@/lib/exploration/copy-artifact'

function truncate(text: string, max: number): string {
  const trimmed = text.trim()
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max)}…`
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length
}

function artifactKey(match: ArtifactMatch): string {
  return match.id ?? `${match.session_id ?? 'none'}-${match.content.slice(0, 96)}`
}

function mergeArtifactMatches(...groups: ArtifactMatch[][]): ArtifactMatch[] {
  const seen = new Set<string>()
  const merged: ArtifactMatch[] = []
  for (const group of groups) {
    for (const item of group) {
      const key = artifactKey(item)
      if (seen.has(key)) continue
      seen.add(key)
      merged.push(item)
    }
  }
  return merged
}

export type ExplorerArtifactInput = {
  user_id: string
  session_id: string | null
  idea_id?: string | null
  artifact_type: string
  platform?: string | null
  title?: string | null
  content: string
  tags?: string[]
}

export async function fetchRecentExplorerArtifacts(
  supabase: SupabaseClient,
  userId: string,
  options?: { platform?: string | null; limit?: number }
): Promise<ArtifactMatch[]> {
  const limit = options?.limit ?? 3

  try {
    let query = supabase
      .from('explorer_artifacts')
      .select('id, artifact_type, platform, title, content, session_id, created_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit)

    if (options?.platform) {
      query = query.eq('platform', options.platform)
    }

    const { data: rows, error } = await query
    if (error) {
      console.warn('[explorer-artifacts] recent fetch skipped:', error.message)
      return []
    }

    return (rows ?? []).map((row) => ({
      id: row.id as string,
      artifact_type: row.artifact_type as string,
      platform: row.platform as string | null,
      title: row.title as string | null,
      content: row.content as string,
      session_id: row.session_id as string | null,
      created_at: row.created_at as string,
    }))
  } catch (error) {
    console.warn('[explorer-artifacts] recent fetch failed:', error)
    return []
  }
}

/** Fallback when artifacts table is empty — pull long assistant deliverables from prior sessions. */
export async function searchDeliverablesInSessionMessages(
  supabase: SupabaseClient,
  userId: string,
  signals: RecallSignals
): Promise<ArtifactMatch[]> {
  const platform = signals.platform
  const safePlatform = platform?.replace(/[%_]/g, '\\$&')

  try {
    const sessionIds = new Set<string>()

    if (platform && safePlatform) {
      const { data: angleMatches } = await supabase
        .from('exploration_sessions')
        .select('id')
        .eq('user_id', userId)
        .ilike('entry_angle', `%${safePlatform}%`)
        .order('updated_at', { ascending: false })
        .limit(6)

      for (const row of angleMatches ?? []) {
        sessionIds.add(row.id as string)
      }

      const { data: mentions } = await supabase
        .from('session_messages')
        .select('session_id')
        .eq('user_id', userId)
        .ilike('content', `%${safePlatform}%`)
        .order('created_at', { ascending: false })
        .limit(16)

      for (const row of mentions ?? []) {
        sessionIds.add(row.session_id as string)
      }
    }

    if (sessionIds.size === 0) {
      const { data: recentSessions } = await supabase
        .from('exploration_sessions')
        .select('id')
        .eq('user_id', userId)
        .in('status', ['active', 'ending', 'completed', 'abandoned'])
        .order('updated_at', { ascending: false })
        .limit(8)

      for (const row of recentSessions ?? []) {
        sessionIds.add(row.id as string)
      }
    }

    const ids = [...sessionIds].slice(0, 8)
    if (!ids.length) return []

    const { data: assistantRows } = await supabase
      .from('session_messages')
      .select('session_id, content, created_at, turn_number')
      .eq('user_id', userId)
      .eq('role', 'assistant')
      .in('session_id', ids)
      .order('created_at', { ascending: false })
      .limit(24)

    const { data: sessionRows } = await supabase
      .from('exploration_sessions')
      .select('id, entry_angle')
      .in('id', ids)

    const entryBySession = new Map(
      (sessionRows ?? []).map((row) => [row.id as string, row.entry_angle as string])
    )

    const matches: ArtifactMatch[] = []

    for (const row of assistantRows ?? []) {
      const content = (row.content as string).trim()
      if (wordCount(content) < 80) continue
      if (!looksLikeCopyableArtifact(content) && wordCount(content) < 120) continue

      const sessionId = row.session_id as string
      const entryAngle = entryBySession.get(sessionId) ?? ''
      const combined = `${entryAngle}\n${content}`

      if (platform) {
        const platformInContext =
          entryAngle.toLowerCase().includes(platform) ||
          content.toLowerCase().includes(platform)
        if (!platformInContext && !signals.wantsLatest) continue
      }

      matches.push({
        id: `msg-${sessionId}-${row.turn_number}`,
        artifact_type: 'post',
        platform: platform,
        title: extractTitle(content) ?? extractTitle(entryAngle),
        content: truncate(content, 12000),
        session_id: sessionId,
        created_at: row.created_at as string,
      })

      if (matches.length >= 3) break
    }

    return matches
  } catch (error) {
    console.warn('[explorer-artifacts] session message fallback failed:', error)
    return []
  }
}

/** Resolve saved artifacts + session-message fallbacks for recall questions. */
export async function resolveArtifactRecall(
  supabase: SupabaseClient,
  userId: string,
  signals: RecallSignals
): Promise<ArtifactMatch[]> {
  const groups: ArtifactMatch[][] = []

  if (signals.platform) {
    groups.push(
      await fetchRecentExplorerArtifacts(supabase, userId, {
        platform: signals.platform,
        limit: signals.wantsLatest ? 3 : 2,
      })
    )
  }

  if (signals.wantsLatest) {
    groups.push(await fetchRecentExplorerArtifacts(supabase, userId, { limit: 2 }))
  }

  if (signals.searchTerms.length >= 2) {
    groups.push(await searchExplorerArtifacts(supabase, userId, signals.searchTerms, 3))
  }

  let merged = mergeArtifactMatches(...groups)

  if (merged.length < 2) {
    merged = mergeArtifactMatches(merged, await searchDeliverablesInSessionMessages(supabase, userId, signals))
  }

  return merged.slice(0, 5)
}

export async function searchExplorerArtifacts(
  supabase: SupabaseClient,
  userId: string,
  query: string,
  limit = 5
): Promise<ArtifactMatch[]> {
  const q = query.trim()
  if (q.length < 2) return []

  // PostgREST `.or()` uses commas as delimiters — strip them so long user messages don't break parsing.
  const safeQ = q
    .replace(/[%_,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
  if (safeQ.length < 2) return []

  try {
    const { data: rows, error } = await supabase
      .from('explorer_artifacts')
      .select('id, artifact_type, platform, title, content, session_id, created_at')
      .eq('user_id', userId)
      .or(`title.ilike.%${safeQ}%,content.ilike.%${safeQ}%,platform.ilike.%${safeQ}%`)
      .order('created_at', { ascending: false })
      .limit(limit)

    if (error) {
      console.warn('[explorer-artifacts] search skipped:', error.message)
      return []
    }

    return (rows ?? []).map((row) => ({
      id: row.id,
      artifact_type: row.artifact_type,
      platform: row.platform,
      title: row.title,
      content: row.content,
      session_id: row.session_id,
      created_at: row.created_at,
    }))
  } catch (error) {
    console.warn('[explorer-artifacts] search failed:', error)
    return []
  }
}

export async function insertExplorerArtifact(
  supabase: SupabaseClient,
  input: ExplorerArtifactInput
): Promise<void> {
  const { error } = await supabase.from('explorer_artifacts').insert({
    user_id: input.user_id,
    session_id: input.session_id,
    idea_id: input.idea_id ?? null,
    artifact_type: input.artifact_type,
    platform: input.platform ?? null,
    title: input.title ?? null,
    content: input.content,
    tags: input.tags ?? [],
  })

  if (error) {
    console.error('[explorer-artifacts] insert failed:', error.message)
  }
}

function detectPlatform(text: string): string | null {
  if (/\breddit\b/i.test(text)) return 'reddit'
  if (/\blinkedin\b/i.test(text)) return 'linkedin'
  if (/\btwitter\b|\bx\.com\b/i.test(text)) return 'twitter'
  if (/\bsubstack\b/i.test(text)) return 'substack'
  if (/\bnewsletter\b/i.test(text)) return 'newsletter'
  return null
}

function detectArtifactType(text: string): string {
  if (/\b(post|thread|caption)\b/i.test(text)) return 'post'
  if (/\b(plan|roadmap|strategy|gtm)\b/i.test(text)) return 'plan'
  if (/\b(analysis|breakdown|diagnosis)\b/i.test(text)) return 'analysis'
  return 'draft'
}

function wordCountLegacy(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length
}

function extractTitle(content: string): string | null {
  const titleLine = content.match(/^title:\s*(.+)$/im)?.[1]
  if (titleLine) return truncate(titleLine.trim(), 120)
  const boldTitle = content.match(/^\*\*(.+?)\*\*/m)?.[1]
  if (boldTitle) return truncate(boldTitle.trim(), 120)
  const firstLine = content.split('\n').find((line) => line.trim().length > 8)
  return firstLine ? truncate(firstLine.trim(), 120) : null
}

/** Extract long-form assistant outputs from a completed session into artifacts. */
export async function extractArtifactsFromSession(
  supabase: SupabaseClient,
  sessionId: string,
  userId: string,
  ideaId: string | null
): Promise<number> {
  const { data: messages } = await supabase
    .from('session_messages')
    .select('role, content, turn_number')
    .eq('session_id', sessionId)
    .eq('role', 'assistant')
    .order('turn_number', { ascending: false })
    .limit(6)

  if (!messages?.length) return 0

  const { data: session } = await supabase
    .from('exploration_sessions')
    .select('entry_angle')
    .eq('id', sessionId)
    .single()

  const entryAngle = (session?.entry_angle as string) ?? ''
  let saved = 0

  for (const row of messages) {
    const content = (row.content as string).trim()
    if (wordCountLegacy(content) < 80) continue

    const combined = `${entryAngle}\n${content}`
    const artifact_type = detectArtifactType(combined)
    const platform = detectPlatform(combined)

    if (artifact_type !== 'post' && artifact_type !== 'plan' && wordCountLegacy(content) < 150) {
      continue
    }

    await insertExplorerArtifact(supabase, {
      user_id: userId,
      session_id: sessionId,
      idea_id: ideaId,
      artifact_type,
      platform,
      title: extractTitle(content) ?? extractTitle(entryAngle),
      content: truncate(content, 12000),
      tags: platform ? [platform] : [],
    })
    saved += 1
    if (saved >= 2) break
  }

  return saved
}
