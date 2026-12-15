import type { SupabaseClient } from '@supabase/supabase-js'
import { getProgressionLabels } from '@/lib/agents/progression'
import {
  parseDomainStanceMeta,
  type DomainStanceMeta,
} from '@/lib/agents/domain-stance-meta'
import type { AdvisorOutput } from '@/app/agents/advisor'
import type { AnalystOutput } from '@/app/agents/analyst'
import type { ExplainerOutput } from '@/app/agents/explainer'
import type { ExecutorOutput } from '@/app/agents/executor-output'
import { normalizeGTMArtifact } from '@/app/agents/executor-output'
import type { SignalOutput } from '@/app/agents/signal'
import type { ValidatorOutput } from '@/app/agents/validator'

export type { DomainStanceMeta }

export async function fetchDomainStanceMeta(
  supabase: SupabaseClient,
  ideaId: string,
  agentType: string
): Promise<DomainStanceMeta | null> {
  const { data, error } = await supabase
    .from('idea_progressions')
    .select('input_context')
    .eq('idea_id', ideaId)
    .eq('agent_type', agentType)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error || !data) return null
  return parseDomainStanceMeta(data.input_context)
}

/** Latest domain stance per agent type for an idea (for IdeaPanel cues). */
export async function fetchDomainStanceMetaByAgentTypes(
  supabase: SupabaseClient,
  ideaId: string,
  agentTypes: string[]
): Promise<Record<string, DomainStanceMeta | null>> {
  const unique = [...new Set(agentTypes.filter(Boolean))]
  const entries = await Promise.all(
    unique.map(async (agentType) => {
      const meta = await fetchDomainStanceMeta(supabase, ideaId, agentType)
      return [agentType, meta] as const
    })
  )
  return Object.fromEntries(entries)
}

export async function fetchValidatorOutput(
  supabase: SupabaseClient,
  ideaId: string
): Promise<ValidatorOutput | null> {
  const { data, error } = await supabase
    .from('idea_progressions')
    .select('output, agent_type, created_at')
    .eq('idea_id', ideaId)
    .eq('agent_type', 'validator')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error || !data) return null

  try {
    return data.output as ValidatorOutput
  } catch {
    return null
  }
}

export async function fetchAdvisorOutput(
  supabase: SupabaseClient,
  ideaId: string
): Promise<AdvisorOutput | null> {
  const { data, error } = await supabase
    .from('idea_progressions')
    .select('output, agent_type, created_at')
    .eq('idea_id', ideaId)
    .eq('agent_type', 'advisor')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error || !data) return null

  try {
    return data.output as AdvisorOutput
  } catch {
    return null
  }
}

export async function fetchAnalystOutput(
  supabase: SupabaseClient,
  ideaId: string
): Promise<AnalystOutput | null> {
  const { data, error } = await supabase
    .from('idea_progressions')
    .select('output, agent_type, created_at')
    .eq('idea_id', ideaId)
    .eq('agent_type', 'analyst')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error || !data) return null

  try {
    return data.output as AnalystOutput
  } catch {
    return null
  }
}

export async function fetchExplainerOutput(
  supabase: SupabaseClient,
  ideaId: string
): Promise<ExplainerOutput | null> {
  const { data, error } = await supabase
    .from('idea_progressions')
    .select('output, agent_type, created_at')
    .eq('idea_id', ideaId)
    .eq('agent_type', 'explainer')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error || !data) return null

  try {
    return data.output as ExplainerOutput
  } catch {
    return null
  }
}

export type ExecutorOutputResult = {
  output: ExecutorOutput
  createdAt: string | null
}

export async function fetchExecutorOutput(
  supabase: SupabaseClient,
  ideaId: string
): Promise<ExecutorOutputResult | null> {
  const { data, error } = await supabase
    .from('idea_progressions')
    .select('output, agent_type, created_at')
    .eq('idea_id', ideaId)
    .eq('agent_type', 'executor')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error || !data) return null

  try {
    const output = data.output as ExecutorOutput
    if (output.artifact_type === 'gtm_outreach_sequence') {
      const normalized = normalizeGTMArtifact(output.artifact)
      if (!normalized) return null
      return {
        output: { ...output, artifact: normalized },
        createdAt: data.created_at ?? null,
      }
    }
    return { output, createdAt: data.created_at ?? null }
  } catch {
    return null
  }
}

export async function fetchSignalOutput(
  supabase: SupabaseClient,
  ideaId: string
): Promise<SignalOutput | null> {
  const { data, error } = await supabase
    .from('idea_progressions')
    .select('output, agent_type, created_at')
    .eq('idea_id', ideaId)
    .eq('agent_type', 'signal')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error || !data) return null

  try {
    return data.output as SignalOutput
  } catch {
    return null
  }
}

export async function fetchLatestAgentType(
  supabase: SupabaseClient,
  ideaId: string
): Promise<string | null> {
  const { data } = await supabase
    .from('idea_progressions')
    .select('agent_type')
    .eq('idea_id', ideaId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  return data?.agent_type ?? null
}

export async function fetchProgressionOutputByAgentType(
  supabase: SupabaseClient,
  ideaId: string,
  agentType: string
): Promise<Record<string, unknown> | null> {
  const { data } = await supabase
    .from('idea_progressions')
    .select('output')
    .eq('idea_id', ideaId)
    .eq('agent_type', agentType)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  return (data?.output as Record<string, unknown> | undefined) ?? null
}

export async function fetchProgressionOutputByStep(
  supabase: SupabaseClient,
  ideaId: string,
  agentType: string,
  stepIndex: number
): Promise<Record<string, unknown> | null> {
  const { data } = await supabase
    .from('idea_progressions')
    .select('output, agent_type')
    .eq('idea_id', ideaId)
    .eq('agent_type', agentType)
    .order('created_at', { ascending: false })
    .range(stepIndex, stepIndex)
    .maybeSingle()

  return (data?.output as Record<string, unknown> | undefined) ?? null
}

export async function fetchProgressionHistory(
  supabase: SupabaseClient,
  ideaId: string
): Promise<Array<{ agent_type: string; label: string; created_at: string; step_index: number }>> {
  const { data } = await supabase
    .from('idea_progressions')
    .select('agent_type, created_at')
    .eq('idea_id', ideaId)
    .order('created_at', { ascending: true })

  if (!data?.length) return []

  const totals: Record<string, number> = {}
  for (const row of data) {
    totals[row.agent_type] = (totals[row.agent_type] ?? 0) + 1
  }

  const counts: Record<string, number> = {}
  const labels = getProgressionLabels(data)
  return data.map((row, i) => {
    counts[row.agent_type] = (counts[row.agent_type] ?? 0) + 1
    const n = counts[row.agent_type]
    const total = totals[row.agent_type] ?? 1
    return {
      agent_type: row.agent_type,
      label: labels[i],
      created_at: row.created_at,
      step_index: total - n,
    }
  })
}

export type LatestProgressionSnapshot = {
  agent_type: string
  output: Record<string, unknown>
  created_at: string
}

export async function fetchLatestProgressionByIdeaIds(
  supabase: SupabaseClient,
  ideaIds: string[]
): Promise<Map<string, LatestProgressionSnapshot>> {
  if (!ideaIds.length) return new Map()

  const { data, error } = await supabase
    .from('idea_progressions')
    .select('idea_id, agent_type, output, created_at')
    .in('idea_id', ideaIds)
    .order('created_at', { ascending: false })

  if (error) {
    console.warn('[fetch-validator-output] latest progressions batch failed:', error.message)
    return new Map()
  }

  const map = new Map<string, LatestProgressionSnapshot>()
  for (const row of data ?? []) {
    if (!row.idea_id || map.has(row.idea_id)) continue
    map.set(row.idea_id, {
      agent_type: row.agent_type,
      output: (row.output ?? {}) as Record<string, unknown>,
      created_at: row.created_at ?? '',
    })
  }
  return map
}
