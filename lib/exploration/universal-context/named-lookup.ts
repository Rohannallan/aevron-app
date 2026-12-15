import type { SupabaseClient } from '@supabase/supabase-js'
import { excludePendingDeleteIdeas } from '@/lib/ideas/active-queries'
import type { NamedPlanMatch, AgentOutputMatch } from '@/lib/exploration/universal-context/types'

function truncate(text: string, max: number): string {
  const trimmed = text.trim()
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max)}…`
}

export function summariseAgentOutput(agentType: string, output: Record<string, unknown>): string {
  switch (agentType) {
    case 'executor': {
      const artifact = output.artifact as Record<string, unknown> | undefined
      const first = artifact?.first_action as string | undefined
      return first ? truncate(first, 200) : 'Execution plan available.'
    }
    case 'advisor':
      return truncate((output.recommendation_reasoning as string) ?? 'Advisor recommendation.', 200)
    case 'validator':
      return truncate((output.verdict_reasoning as string) ?? 'Validator verdict.', 200)
    case 'analyst':
      return truncate((output.hidden_signal as string) ?? 'Analyst findings.', 200)
    case 'explainer':
      return truncate((output.explanation as string) ?? 'Explainer output.', 200)
    case 'developer':
      return truncate((output.opening_paragraph as string) ?? 'Development output.', 200)
    default:
      return `${agentType} output available.`
  }
}

export async function resolveNamedPlan(
  supabase: SupabaseClient,
  userId: string,
  message: string
): Promise<NamedPlanMatch | null> {
  const quoted = message.match(/["“]([^"”]{4,80})["”]/)?.[1]
  const planFor = message.match(/\bplan (?:for|on|about)\s+(.{4,60}?)(?:[?.!,]|$)/i)?.[1]
  const needle = (quoted ?? planFor ?? '').trim()
  if (!needle || needle.length < 3) return null

  const safe = needle.replace(/[%_]/g, '\\$&')
  const { data: ideas } = await excludePendingDeleteIdeas(
    supabase
      .from('ideas')
      .select('id, raw_content')
      .eq('user_id', userId)
      .ilike('raw_content', `%${safe}%`)
      .order('updated_at', { ascending: false })
      .limit(1)
  )

  const idea = ideas?.[0]
  if (!idea) return null

  const { data: progression } = await supabase
    .from('idea_progressions')
    .select('agent_type, output, created_at')
    .eq('user_id', userId)
    .eq('idea_id', idea.id)
    .eq('agent_type', 'executor')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  return {
    idea_id: idea.id,
    idea_content: idea.raw_content,
    agent_type: progression?.agent_type ?? null,
    summary: progression?.output
      ? summariseAgentOutput(
          progression.agent_type,
          progression.output as Record<string, unknown>
        )
      : null,
  }
}

const AGENT_ALIASES: Record<string, string> = {
  validator: 'validator',
  advisor: 'advisor',
  analyst: 'analyst',
  executor: 'executor',
  explainer: 'explainer',
  developer: 'developer',
}

export function detectAgentTypeFromMessage(message: string): string | null {
  const lower = message.toLowerCase()
  for (const [alias, type] of Object.entries(AGENT_ALIASES)) {
    if (lower.includes(alias)) return type
  }
  return null
}

export async function fetchAgentOutputs(
  supabase: SupabaseClient,
  userId: string,
  message: string,
  limit = 4
): Promise<AgentOutputMatch[]> {
  const agentType = detectAgentTypeFromMessage(message)
  if (!agentType) return []

  const topicMatch = message.match(/about\s+(.{4,60}?)(?:[?.!,]|$)/i)?.[1]?.trim()
  let ideaIds: string[] | null = null

  if (topicMatch && topicMatch.length >= 3) {
    const safe = topicMatch.replace(/[%_]/g, '\\$&')
    const { data: ideas } = await excludePendingDeleteIdeas(
      supabase
        .from('ideas')
        .select('id')
        .eq('user_id', userId)
        .ilike('raw_content', `%${safe}%`)
        .limit(3)
    )
    ideaIds = (ideas ?? []).map((i) => i.id)
  }

  let query = supabase
    .from('idea_progressions')
    .select('idea_id, agent_type, output, created_at')
    .eq('user_id', userId)
    .eq('agent_type', agentType)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (ideaIds?.length) {
    query = query.in('idea_id', ideaIds)
  }

  const { data: rows } = await query
  if (!rows?.length) return []

  const resolvedIdeaIds = [...new Set(rows.map((row) => row.idea_id as string))]
  const { data: ideas } = await excludePendingDeleteIdeas(
    supabase.from('ideas').select('id, raw_content').in('id', resolvedIdeaIds)
  )
  const contentById = new Map(
    (ideas ?? []).map((row) => [row.id as string, row.raw_content as string])
  )

  return rows.map((row) => ({
    idea_id: row.idea_id as string,
    idea_content: contentById.get(row.idea_id as string) ?? 'Idea',
    agent_type: row.agent_type as string,
    summary: summariseAgentOutput(
      row.agent_type as string,
      (row.output ?? {}) as Record<string, unknown>
    ),
    created_at: row.created_at as string,
  }))
}

/** Recent agent outputs — ambient awareness, not intent-gated. */
export async function fetchRecentAgentOutputs(
  supabase: SupabaseClient,
  userId: string,
  limit = 2,
  ideaIds?: string[]
): Promise<AgentOutputMatch[]> {
  let query = supabase
    .from('idea_progressions')
    .select('idea_id, agent_type, output, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit)

  if (ideaIds?.length) {
    query = query.in('idea_id', ideaIds)
  }

  const { data: rows } = await query
  if (!rows?.length) return []

  const resolvedIdeaIds = [...new Set(rows.map((row) => row.idea_id as string))]
  const { data: ideas } = await excludePendingDeleteIdeas(
    supabase.from('ideas').select('id, raw_content').in('id', resolvedIdeaIds)
  )
  const contentById = new Map(
    (ideas ?? []).map((row) => [row.id as string, row.raw_content as string])
  )

  return rows.map((row) => ({
    idea_id: row.idea_id as string,
    idea_content: contentById.get(row.idea_id as string) ?? 'Idea',
    agent_type: row.agent_type as string,
    summary: summariseAgentOutput(
      row.agent_type as string,
      (row.output ?? {}) as Record<string, unknown>
    ),
    created_at: row.created_at as string,
  }))
}
