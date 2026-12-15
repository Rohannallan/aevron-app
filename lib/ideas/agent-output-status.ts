export type AgentStatusFields = {
  developer_status?: string | null
  validator_status?: string | null
  advisor_status?: string | null
  analyst_status?: string | null
  executor_status?: string | null
  explainer_status?: string | null
  signal_status?: string | null
}

export type IdeaDevelopmentFields = {
  developments?: Array<{ is_latest?: boolean }>
}

export type IdeaProgressionFields = {
  latest_agent_type?: string | null
}

export const IDEA_AGENT_STATUS_COLUMNS =
  'developer_status, validator_status, advisor_status, analyst_status, executor_status, explainer_status, signal_status'

const AGENT_STATUS_KEYS = [
  'developer_status',
  'validator_status',
  'advisor_status',
  'analyst_status',
  'executor_status',
  'explainer_status',
  'signal_status',
] as const

/** True only when this idea has its own latest row in `developments`. */
export function hasLatestDevelopment(
  idea: IdeaDevelopmentFields | null | undefined
): boolean {
  if (!idea?.developments?.length) return false
  return idea.developments.some((d) => d.is_latest === true)
}

export function hasAgentOutput(idea: AgentStatusFields | null | undefined): boolean {
  if (!idea) return false
  return (
    idea.developer_status === 'completed' ||
    idea.validator_status === 'completed' ||
    idea.advisor_status === 'completed' ||
    idea.analyst_status === 'completed' ||
    idea.executor_status === 'completed' ||
    idea.explainer_status === 'completed' ||
    idea.signal_status === 'completed'
  )
}

/** Developed carousel / badges — status, latest Developer rows, or persisted agent progressions qualify. */
export function qualifiesForDevelopedSection(
  idea: (AgentStatusFields & IdeaDevelopmentFields & IdeaProgressionFields) | null | undefined
): boolean {
  if (!idea) return false
  if (hasLatestDevelopment(idea)) return true
  if (idea.latest_agent_type) return true
  return (
    idea.validator_status === 'completed' ||
    idea.advisor_status === 'completed' ||
    idea.analyst_status === 'completed' ||
    idea.executor_status === 'completed' ||
    idea.explainer_status === 'completed' ||
    idea.signal_status === 'completed'
  )
}

export function agentStatusBecameCompleted(
  oldRow: Record<string, unknown> | undefined,
  newRow: Record<string, unknown>
): boolean {
  for (const key of AGENT_STATUS_KEYS) {
    if (newRow[key] === 'completed' && oldRow?.[key] !== 'completed') {
      return true
    }
  }
  return false
}
