import type { IdeaData } from '@/app/(main)/dashboard/_components/types'

export type IdeaVitality =
  | 'growing'
  | 'strengthening'
  | 'contradicted'
  | 'dormant'
  | 'fragmenting'
  | 'becoming_project'

export const VITALITY_LABELS: Record<IdeaVitality, string> = {
  growing: 'Growing',
  strengthening: 'Strengthening',
  contradicted: 'Contradicted',
  dormant: 'Dormant',
  fragmenting: 'Fragmenting',
  becoming_project: 'Becoming a project',
}

const MS_DAY = 86400000

function daysSince(iso: string | null | undefined, nowMs: number): number | null {
  if (!iso) return null
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return null
  return Math.floor(Math.max(0, nowMs - t) / MS_DAY)
}

export function deriveIdeaVitality(
  idea: IdeaData,
  nowMs: number = Date.now(),
  contradictionFlag = false
): IdeaVitality | null {
  if (contradictionFlag || idea.contradiction_flag) return 'contradicted'
  if (idea.project_name && idea.is_parent) return 'becoming_project'

  const devCount = idea.developments?.length ?? 0
  const connCount = idea.connectionCount
  const agentDays = daysSince(idea.last_agent_run ?? null, nowMs)
  const createdDays = daysSince(idea.created_at, nowMs)

  const recentActivity =
    agentDays != null && agentDays <= 7 ||
    devCount > 0 &&
      daysSince(idea.developments[0]?.generated_at ?? null, nowMs) != null &&
      daysSince(idea.developments[0]?.generated_at ?? null, nowMs)! <= 7

  if (devCount >= 2 && recentActivity) return 'strengthening'
  if (recentActivity && (connCount > 0 || devCount > 0)) return 'growing'

  if (connCount >= 4) {
    const avgInsight =
      idea.connections.reduce((sum, c) => sum + (c.insight_score ?? 0), 0) /
      Math.max(idea.connections.length, 1)
    if (avgInsight < 0.35) return 'fragmenting'
  }

  if (
    createdDays != null &&
    createdDays >= 60 &&
    (agentDays == null || agentDays >= 45) &&
    connCount <= 1 &&
    devCount === 0
  ) {
    return 'dormant'
  }

  return null
}
