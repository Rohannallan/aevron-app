import type { SupabaseClient } from '@supabase/supabase-js'
import { hasAgentOutput, IDEA_AGENT_STATUS_COLUMNS } from '@/lib/ideas/agent-output-status'

export type PipelineUiOutcome =
  | { kind: 'developed' }
  | {
      kind: 'finished_without_development'
      reason: 'held' | 'published'
    }
  | { kind: 'running' }

export function isPipelineUiTerminal(outcome: PipelineUiOutcome): boolean {
  return (
    outcome.kind === 'developed' || outcome.kind === 'finished_without_development'
  )
}

async function dbHasLatestDevelopment(
  supabase: SupabaseClient,
  ideaId: string
): Promise<boolean> {
  const { data, error } = await supabase
    .from('developments')
    .select('id')
    .eq('idea_id', ideaId)
    .eq('is_latest', true)
    .maybeSingle()

  if (error) {
    console.warn('[capture-pipeline-ui] development lookup failed:', error.message)
    return false
  }
  return Boolean(data)
}

async function hasLatestProgression(
  supabase: SupabaseClient,
  ideaId: string
): Promise<boolean> {
  const { data, error } = await supabase
    .from('idea_progressions')
    .select('id')
    .eq('idea_id', ideaId)
    .limit(1)
    .maybeSingle()

  if (error) {
    console.warn('[capture-pipeline-ui] progression lookup failed:', error.message)
    return false
  }
  return Boolean(data)
}

/**
 * Whether the capture UI can stop watching an idea (thinking indicator / per-idea poll).
 * Gate-aware:
 * - SILENT / EXPLORER → terminal once Tier-1 done (connected / held / published) — no wait for Tier-2
 * - AUTO_OUTPUT / legacy release → keep watching after `connected` until agent output / timeout
 */
export async function evaluatePipelineUiOutcome(
  supabase: SupabaseClient,
  ideaId: string,
  statusHint?: string | null
): Promise<PipelineUiOutcome> {
  let row: Record<string, unknown> | null = null

  const selectCols = `status, output_agent_gate, ${IDEA_AGENT_STATUS_COLUMNS}`

  if (statusHint != null) {
    const { data, error } = await supabase
      .from('ideas')
      .select(selectCols)
      .eq('id', ideaId)
      .maybeSingle()
    if (error) {
      console.warn('[capture-pipeline-ui] status lookup failed:', error.message)
      return { kind: 'running' }
    }
    row = data
  } else {
    const { data, error } = await supabase
      .from('ideas')
      .select(selectCols)
      .eq('id', ideaId)
      .maybeSingle()
    if (error) {
      console.warn('[capture-pipeline-ui] status lookup failed:', error.message)
      return { kind: 'running' }
    }
    row = data
  }

  if (!row) return { kind: 'running' }

  const gateStatus =
    row.output_agent_gate &&
    typeof row.output_agent_gate === 'object' &&
    typeof (row.output_agent_gate as { status?: unknown }).status === 'string'
      ? ((row.output_agent_gate as { status: string }).status as string)
      : null

  const awaitsTier2 = gateStatus === 'AUTO_OUTPUT' || gateStatus === 'release'

  const [hasDev, hasProgression] = await Promise.all([
    dbHasLatestDevelopment(supabase, ideaId),
    hasLatestProgression(supabase, ideaId),
  ])

  if (hasDev || hasProgression) {
    return { kind: 'developed' }
  }

  if (hasAgentOutput(row) && row.developer_status === 'completed' && !hasDev) {
    return { kind: 'running' }
  }

  if (
    hasAgentOutput(row) &&
    (row.validator_status === 'completed' ||
      row.advisor_status === 'completed' ||
      row.analyst_status === 'completed' ||
      row.executor_status === 'completed' ||
      row.explainer_status === 'completed' ||
      row.signal_status === 'completed')
  ) {
    return { kind: 'developed' }
  }

  const status = row.status as string | undefined

  if (status === 'held') {
    return { kind: 'finished_without_development', reason: 'held' }
  }

  if (status === 'published') {
    return { kind: 'finished_without_development', reason: 'published' }
  }

  if (
    status === 'raw' ||
    status === 'tagging' ||
    status === 'connecting' ||
    status === 'tagged'
  ) {
    return { kind: 'running' }
  }

  if (status === 'connected') {
    // SILENT / EXPLORER: Tier-1 complete — stop pulse (no Tier-2 expected during / for Silent).
    if (!awaitsTier2) {
      return { kind: 'finished_without_development', reason: 'held' }
    }
    // AUTO_OUTPUT: Connector finishes before orchestrate — keep watching for agents.
    return { kind: 'running' }
  }

  return { kind: 'running' }
}
