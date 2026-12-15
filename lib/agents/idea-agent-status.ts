import type { SupabaseClient } from '@supabase/supabase-js'

export type IdeaAgentKind =
  | 'developer'
  | 'validator'
  | 'advisor'
  | 'analyst'
  | 'executor'
  | 'explainer'
  | 'signal'

const STATUS_COLUMN: Record<IdeaAgentKind, string> = {
  developer: 'developer_status',
  validator: 'validator_status',
  advisor: 'advisor_status',
  analyst: 'analyst_status',
  executor: 'executor_status',
  explainer: 'explainer_status',
  signal: 'signal_status',
}

export async function markAgentRunning(
  supabase: SupabaseClient,
  ideaId: string,
  agent: IdeaAgentKind
): Promise<void> {
  const { error } = await supabase
    .from('ideas')
    .update({ [STATUS_COLUMN[agent]]: 'running' })
    .eq('id', ideaId)
  if (error) {
    console.error('[idea-agent-status] running update failed agent=%s idea=%s: %s', agent, ideaId, error.message)
  }
}

export async function markAgentCompleted(
  supabase: SupabaseClient,
  ideaId: string,
  agent: IdeaAgentKind,
  extra?: Record<string, unknown>
): Promise<void> {
  const { error } = await supabase
    .from('ideas')
    .update({
      [STATUS_COLUMN[agent]]: 'completed',
      last_agent_run: new Date().toISOString(),
      ...extra,
    })
    .eq('id', ideaId)
  if (error) {
    console.error('[idea-agent-status] completed update failed agent=%s idea=%s: %s', agent, ideaId, error.message)
  }
}

export async function markAgentFailed(
  supabase: SupabaseClient,
  ideaId: string,
  agent: IdeaAgentKind
): Promise<void> {
  const { error } = await supabase
    .from('ideas')
    .update({ [STATUS_COLUMN[agent]]: 'failed' })
    .eq('id', ideaId)
  if (error) {
    console.error('[idea-agent-status] failed update failed agent=%s idea=%s: %s', agent, ideaId, error.message)
  }
}
