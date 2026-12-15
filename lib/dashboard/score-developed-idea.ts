import type { IdeaData } from '@/app/(main)/dashboard/_components/types'
import { isAfterThreshold, resolveVisitThreshold } from '@/lib/dashboard/visit-window'

/** Quality-over-chronology ranking for the Developed carousel. */
export function scoreDevelopedIdea(idea: IdeaData, nowMs: number = Date.now()): number {
  const maxInsight = idea.connections.reduce(
    (max, c) => Math.max(max, c.insight_score ?? 0),
    0
  )
  const versions = idea.developments?.length ?? 0
  const latestDev = idea.developments[0]?.generated_at
  let recency = 0
  if (latestDev) {
    const days = (nowMs - new Date(latestDev).getTime()) / 86400000
    recency = Math.max(0, 1 - days / 30)
  }
  const connectionBoost = Math.min(idea.connectionCount / 8, 1) * 0.15
  return maxInsight * 0.45 + Math.min(versions / 4, 1) * 0.25 + recency * 0.2 + connectionBoost
}

export function sortDevelopedIdeas(ideas: IdeaData[], nowMs: number = Date.now()): IdeaData[] {
  return [...ideas].sort((a, b) => scoreDevelopedIdea(b, nowMs) - scoreDevelopedIdea(a, nowMs))
}

/** Featured development for today — prefers recent work, ranks by quality. */
export function pickTodaysHighlight(
  ideas: IdeaData[],
  lastVisited: string | null,
  nowMs: number = Date.now()
): IdeaData | null {
  if (!ideas.length) return null
  const ranked = sortDevelopedIdeas(ideas, nowMs)
  const threshold = resolveVisitThreshold(lastVisited, nowMs)
  const recent = ranked.filter(i =>
    i.developments.some(d => isAfterThreshold(d.generated_at, threshold))
  )
  return recent[0] ?? ranked[0] ?? null
}
