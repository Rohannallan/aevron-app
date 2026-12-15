import type { IdeaData } from '@/app/(main)/dashboard/_components/types'
import type { DashboardEdgeRow } from '@/lib/data/bootstrap-dashboard-core'
import type { SynthesisPageRow } from '@/lib/data/bootstrap-synthesis-page'
import { hierarchySortWeight } from '@/lib/exploration/signal-hierarchy'
import type { CognitiveSignalKind } from '@/lib/exploration/cognitive-signals'
import { edgeEndpoints, normIdeaId } from '@/lib/dashboard/wire-edges'
import { buildDashboardWelcome, formatTopHeadline } from '@/lib/dashboard/build-dashboard-welcome'
import type { ExplorerNotificationSource } from '@/lib/exploration/explorer-welcome'
import { isAfterThreshold, resolveVisitThreshold, weekAgo } from '@/lib/dashboard/visit-window'
import type { SignalVariant } from '@/lib/dashboard/signal-card-style'
import type { DashboardImplication } from '@/lib/dashboard/dashboard-thinker-snapshot'
import {
  claimInsightForAgents,
  firstSentence,
  formatClaimStory,
  formatClaimStoryProse,
  formatDerivedClaimStory,
  sanitizeClaimInsight,
} from '@/lib/claims'

export type BriefingAction =
  | { type: 'open_idea'; ideaId: string }
  | { type: 'explore'; angle: string; ideaId?: string }
  | { type: 'challenge'; ideaIds: [string, string] }
  | { type: 'view_in_graph'; ideaIds: string[] }

export type BriefingItem = {
  id: string
  kind: CognitiveSignalKind | 'activity'
  signalVariant?: SignalVariant
  cardLabel?: string
  icon: string
  headline: string
  detail: string
  tier: 'tension' | 'primary' | 'pattern' | 'activity'
  score: number
  ideaIds: string[]
  action?: BriefingAction
  secondaryAction?: BriefingAction
  leadsCatchUp?: boolean
}

export type DashboardMomentum = {
  newIdeas: number
  newConnections: number
  contradictions: number
  projectsEmerging: number
}

export type CuriosityHook = {
  id: string
  text: string
  ideaIds?: string[]
}

export type DashboardBriefing = {
  welcome: ReturnType<typeof buildDashboardWelcome>
  items: BriefingItem[]
  curiosity: CuriosityHook[]
  momentum: DashboardMomentum
  showBriefing: boolean
  extraContradictions: number
}

function truncate(text: string, max: number): string {
  const t = text.trim()
  if (t.length <= max) return t
  return `${t.slice(0, max - 1)}…`
}

function tierIcon(tier: BriefingItem['tier'], kind: BriefingItem['kind']): string {
  if (kind === 'contradiction_detected') return '⚡'
  if (kind === 'connection_found') return '🔗'
  if (kind === 'recurring_belief' || kind === 'memory_surfaced') return '💡'
  if (kind === 'theme_emerging') return '💡'
  if (tier === 'activity') return '↗'
  return '·'
}

function pushItem(
  items: BriefingItem[],
  item: Omit<BriefingItem, 'score'> & { score?: number }
): void {
  const signal = {
    id: item.id,
    kind: item.kind === 'activity' ? 'connection_found' : item.kind,
    content: item.detail,
    ideaId: item.ideaIds[0],
  } as const
  const score = item.score ?? hierarchySortWeight(signal) + (item.tier === 'tension' ? 50 : 0)
  items.push({ ...item, score })
}

export function buildWeeklyMomentum(
  ideas: IdeaData[],
  edges: DashboardEdgeRow[],
  threshold: Date,
  nowMs: number = Date.now()
): DashboardMomentum {
  const week = weekAgo(nowMs)
  const activeNorms = new Set(ideas.map(i => normIdeaId(i.id)))

  const newIdeas = ideas.filter(i => isAfterThreshold(i.created_at, week)).length

  const recentAgentIds = new Set(
    ideas
      .filter(i => isAfterThreshold(i.last_agent_run ?? null, week))
      .map(i => normIdeaId(i.id))
  )

  const newConnections = edges.filter(e => {
    const ep = edgeEndpoints(e)
    if (!ep) return false
    return (
      !e.archived_at &&
      (activeNorms.has(normIdeaId(ep.source)) || activeNorms.has(normIdeaId(ep.target))) &&
      (recentAgentIds.has(normIdeaId(ep.source)) || recentAgentIds.has(normIdeaId(ep.target)))
    )
  }).length

  // Same 7-day agent-activity window as newConnections — not lifetime open edges.
  const contradictions = edges.filter(e => {
    if (!e.contradiction || e.archived_at) return false
    const ep = edgeEndpoints(e)
    if (!ep) return false
    const listed =
      activeNorms.has(normIdeaId(ep.source)) ||
      activeNorms.has(normIdeaId(ep.target))
    if (!listed) return false
    return (
      recentAgentIds.has(normIdeaId(ep.source)) ||
      recentAgentIds.has(normIdeaId(ep.target))
    )
  }).length

  const projectsEmerging = ideas.filter(
    i =>
      (i.is_parent || Boolean(i.project_name)) &&
      isAfterThreshold(i.created_at, week)
  ).length

  void threshold
  return { newIdeas, newConnections, contradictions, projectsEmerging }
}

function buildCuriosityHooks(ideas: IdeaData[]): CuriosityHook[] {
  const hooks: CuriosityHook[] = []

  const multiDev = [...ideas]
    .filter(i => (i.developments?.length ?? 0) >= 3)
    .sort((a, b) => (b.developments?.length ?? 0) - (a.developments?.length ?? 0))[0]

  if (multiDev) {
    const returns = multiDev.developments.length
    hooks.push({
      id: `returns-${multiDev.id}`,
      text: `You returned to one belief ${returns} times — it keeps evolving.`,
      ideaIds: [multiDev.id],
    })
  }

  const themeProjects = new Map<string, Set<string>>()
  for (const idea of ideas) {
    const project = idea.project_name ?? (idea.is_parent ? idea.id : idea.parent_idea_id) ?? 'none'
    for (const theme of idea.themes ?? []) {
      const set = themeProjects.get(theme) ?? new Set()
      set.add(project)
      themeProjects.set(theme, set)
    }
  }
  for (const [theme, projects] of themeProjects) {
    if (projects.size >= 3) {
      hooks.push({
        id: `theme-${theme}`,
        text: `${projects.size} unrelated projects now share "${theme}" as a thread.`,
      })
      break
    }
  }

  return hooks.slice(0, 3)
}

export function buildDashboardBriefing({
  ideas,
  edges,
  developments,
  lastVisited,
  notification,
  displayName,
  syntheses = [],
  implications = [],
  nowMs = Date.now(),
}: {
  ideas: IdeaData[]
  edges: DashboardEdgeRow[]
  developments: { idea_id: string; generated_at: string; version_number?: number }[]
  lastVisited: string | null
  notification?: ExplorerNotificationSource | null
  displayName: string | null
  syntheses?: SynthesisPageRow[]
  implications?: DashboardImplication[]
  nowMs?: number
}): DashboardBriefing {
  const threshold = resolveVisitThreshold(lastVisited, nowMs)
  const items: BriefingItem[] = []
  const ideasById = new Map(ideas.map(i => [i.id, i]))
  const activeNorms = new Set(ideas.map(i => normIdeaId(i.id)))

  const recentIdeaNorms = new Set(
    ideas
      .filter(i => isAfterThreshold(i.last_agent_run ?? null, threshold))
      .map(i => normIdeaId(i.id))
  )

  for (const item of implications.slice(0, 2)) {
    const story = formatDerivedClaimStory({
      textA: item.premiseA,
      textB: item.premiseB,
      claim: item.implication,
      wrongIf: item.wrongIf,
    })
    pushItem(items, {
      id: `impl-${item.premiseAId}-${item.premiseBId}`,
      kind: 'connection_found',
      signalVariant: 'new_bridge',
      cardLabel: 'Unstated implication',
      icon: '·',
      tier: 'tension',
      headline: item.implication,
      detail: formatClaimStoryProse(story),
      ideaIds: [item.premiseAId, item.premiseBId].filter(Boolean),
      action: item.premiseAId
        ? { type: 'explore', angle: item.implication, ideaId: item.premiseAId }
        : undefined,
      leadsCatchUp: true,
      score: 450 + item.confidence * 20,
    })
  }

  // Contradiction edges — since visit or unresolved, capped at 3 highest-scoring
  const ideaByNorm = new Map(ideas.map(i => [normIdeaId(i.id), i]))
  const allContradictionEdges = edges
    .filter(e => e.contradiction && !e.archived_at)
    .filter(e => {
      const ep = edgeEndpoints(e)
      if (!ep) return false
      return activeNorms.has(normIdeaId(ep.source)) || activeNorms.has(normIdeaId(ep.target))
    })
    .sort((a, b) => {
      const epA = edgeEndpoints(a)
      const epB = edgeEndpoints(b)
      const srcA = epA ? ideaByNorm.get(normIdeaId(epA.source)) : null
      const tgtA = epA ? ideaByNorm.get(normIdeaId(epA.target)) : null
      const srcB = epB ? ideaByNorm.get(normIdeaId(epB.source)) : null
      const tgtB = epB ? ideaByNorm.get(normIdeaId(epB.target)) : null
      const scoreA = (a.insight_score ?? 0) * 0.4 + (srcA?.connectionCount ?? 0) * 0.35 + (tgtA?.connectionCount ?? 0) * 0.25
      const scoreB = (b.insight_score ?? 0) * 0.4 + (srcB?.connectionCount ?? 0) * 0.35 + (tgtB?.connectionCount ?? 0) * 0.25
      return scoreB - scoreA
    })

  const contradictionEdgesToShow = allContradictionEdges.slice(0, 3)
  const extraContradictions = Math.max(0, allContradictionEdges.length - 3)

  for (const edge of contradictionEdgesToShow) {
    const ep = edgeEndpoints(edge)!
    const recent =
      recentIdeaNorms.has(normIdeaId(ep.source)) || recentIdeaNorms.has(normIdeaId(ep.target))
    const sourceIdea = ideasById.get(ep.source) ?? ideas.find(i => normIdeaId(i.id) === normIdeaId(ep.source))
    const targetIdea = ideasById.get(ep.target) ?? ideas.find(i => normIdeaId(i.id) === normIdeaId(ep.target))

    const story = formatClaimStory({
      textA: sourceIdea?.raw_content ?? '',
      textB: targetIdea?.raw_content ?? '',
      insight: claimInsightForAgents({
        insight: edge.insight,
        contradiction: true,
        relationship_type: edge.relationship_type,
      }),
      contradiction: true,
    })

    pushItem(items, {
      id: `contra-edge-${edge.id}`,
      kind: 'contradiction_detected',
      signalVariant: 'critical_contradiction',
      icon: '⚡',
      tier: 'tension',
      headline: story.claim || truncate(sourceIdea?.raw_content ?? targetIdea?.raw_content ?? 'Unresolved tension', 80),
      detail: formatClaimStoryProse(story),
      ideaIds: [ep.source, ep.target].filter(Boolean),
      action:
        sourceIdea && targetIdea
          ? { type: 'challenge', ideaIds: [ep.source, ep.target] as [string, string] }
          : undefined,
      leadsCatchUp: true,
      score: recent ? 400 : 320,
    })
  }

  // New Bridge items — built from synthesiser output, top 2 by confidence
  const topSyntheses = syntheses
    .filter(s => s.confidence_score >= 0.6)
    .filter(s => s.surprise_reaction == null)
    .slice(0, 2)

  for (const s of topSyntheses) {
    const quoteA = firstSentence(
      ideasById.get(s.cluster_idea_ids[0] ?? '')?.raw_content ?? ''
    )
    const quoteB = firstSentence(
      ideasById.get(s.cluster_idea_ids[1] ?? '')?.raw_content ?? ''
    )
    const thesis = sanitizeClaimInsight(s.hidden_thesis, quoteA, quoteB, [], 60)
    if (!thesis) continue

    const story = formatDerivedClaimStory({
      textA: quoteA,
      textB: quoteB,
      claim: thesis,
      wrongIf: s.wrong_if ?? null,
    })
    const primaryIdeaId = s.bridge_idea_id ?? s.cluster_idea_ids[0] ?? null
    pushItem(items, {
      id: `synthesis-${s.id}`,
      kind: 'connection_found',
      signalVariant: 'new_bridge',
      cardLabel: 'What follows',
      icon: '🔗',
      tier: 'primary',
      headline: s.title ?? thesis,
      detail: formatClaimStoryProse(story),
      ideaIds: s.cluster_idea_ids,
      action: {
        type: 'explore',
        angle: s.development_angle,
        ideaId: primaryIdeaId ?? undefined,
      },
      leadsCatchUp: true,
      score: 280,
    })
  }

  // Recurring beliefs — multi-version developments
  const recurring = [...ideas]
    .filter(i => {
      const devs = developments.filter(d => d.idea_id === i.id)
      const maxVersion = Math.max(0, ...devs.map(d => d.version_number ?? 0), i.developments?.length ?? 0)
      return maxVersion >= 3
    })
    .sort((a, b) => {
      const av = developments.filter(d => d.idea_id === a.id).length
      const bv = developments.filter(d => d.idea_id === b.id).length
      return bv - av
    })

  if (recurring[0]) {
    const idea = recurring[0]
    const count = Math.max(
      developments.filter(d => d.idea_id === idea.id).length,
      idea.developments?.length ?? 0
    )
    pushItem(items, {
      id: `recurring-${idea.id}`,
      kind: 'recurring_belief',
      signalVariant: 'emerging_pattern',
      icon: '💡',
      tier: 'pattern',
      headline: 'An old belief resurfaced.',
      detail: truncate(idea.raw_content, 100),
      ideaIds: [idea.id],
      action: { type: 'open_idea', ideaId: idea.id },
      score: 210,
    })
  }

  // Emerging themes across ideas since visit
  const recentIdeas = ideas.filter(
    i => isAfterThreshold(i.created_at, threshold) || isAfterThreshold(i.last_agent_run ?? null, threshold)
  )
  const themeCounts = new Map<string, number>()
  for (const idea of recentIdeas) {
    for (const theme of idea.themes ?? []) {
      themeCounts.set(theme, (themeCounts.get(theme) ?? 0) + 1)
    }
  }
  const emerging = [...themeCounts.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1])[0]
  if (emerging) {
    const [theme, count] = emerging
    pushItem(items, {
      id: `theme-${theme}`,
      kind: 'theme_emerging',
      signalVariant: 'emerging_pattern',
      icon: '💡',
      tier: 'pattern',
      headline: `"${theme}" is threading through your thinking.`,
      detail: `${count} recent ideas share this theme.`,
      ideaIds: recentIdeas.filter(i => (i.themes ?? []).includes(theme)).map(i => i.id),
      score: 180,
    })
  }

  // Recent developments since visit
  const recentDevCount = new Set(
    developments
      .filter(d => d.idea_id && isAfterThreshold(d.generated_at, threshold))
      .map(d => d.idea_id)
  ).size

  const emergingProject = ideas.find(
    i =>
      (i.is_parent || Boolean(i.project_name)) &&
      isAfterThreshold(i.created_at, threshold)
  )
  if (emergingProject) {
    pushItem(items, {
      id: `project-${emergingProject.id}`,
      kind: 'theme_emerging',
      signalVariant: 'project_forming',
      icon: '🌱',
      tier: 'pattern',
      headline: emergingProject.project_name
        ? `"${emergingProject.project_name}" is taking shape.`
        : 'A new project is forming.',
      detail: truncate(emergingProject.raw_content, 100),
      ideaIds: [emergingProject.id],
      action: { type: 'open_idea', ideaId: emergingProject.id },
      score: 195,
    })
  }

  if (recentDevCount > 0) {
    pushItem(items, {
      id: 'recent-dev',
      kind: 'activity',
      signalVariant: 'activity',
      icon: '↗',
      tier: 'activity',
      headline: `Aevron developed ${recentDevCount} ${recentDevCount === 1 ? 'idea' : 'ideas'} since you were last here.`,
      detail: 'New angles and outputs are ready in Developed.',
      ideaIds: [],
      score: 150,
    })
  }

  items.sort((a, b) => b.score - a.score)

  const priorityItems = items.slice(0, 5)
  const curiosity = buildCuriosityHooks(ideas)
  const momentum = buildWeeklyMomentum(ideas, edges, threshold, nowMs)

  const welcome = buildDashboardWelcome({
    displayName,
    notification,
    hasBriefingItems: priorityItems.length > 0,
    topHeadline: formatTopHeadline(priorityItems),
    ideaCount: ideas.length,
  })

  const showBriefing =
    priorityItems.length > 0 ||
    curiosity.length > 0 ||
    momentum.newIdeas > 0 ||
    Boolean(notification?.message?.trim()) ||
    ideas.length >= 8

  return {
    welcome,
    items: priorityItems,
    curiosity,
    momentum,
    showBriefing,
    extraContradictions,
  }
}
