import {
  GRAPH_NARRATIVE_CONNECTION_FLOOR,
  type GraphContext,
} from '@/lib/agents/graph-retrieval'

/**
 * Shared evidence-tier primitives for output agents.
 * Analyst/Advisor keep their own modules; Validator/Explainer/Executor use these helpers.
 */

export type OutputAgentTierPlan = {
  tier1_has_history: boolean
  tier3_eligible: boolean
  tier3_search_attempted: boolean
  tier3_has_material: boolean
  tier4_available: boolean
}

const STOPWORDS = new Set([
  'should', 'would', 'could', 'about', 'there', 'their', 'these', 'those',
  'which', 'where', 'when', 'what', 'this', 'that', 'with', 'from', 'have',
  'been', 'being', 'does', 'make', 'good', 'idea', 'worth',
])

/** Checkable external claim — markets, competitors, metrics, rules. */
export const EMPIRICAL_EXTERNAL_PATTERN =
  /\b(market|competitor|competitors|tam|sam|pricing|price point|revenue|customers?|users?|benchmark|retention|churn|valuation|gdp|inflation|regulation|rule|deadline|eligible|compare|versus|vs\.?|percent|%|rate|rates)\b/i

/** Judgment / qualitative — Tier 3 stays quiet unless also empirical. */
export const JUDGMENT_PRIMARY_PATTERN =
  /\b(should i|should we|is this (a )?good idea|worth pursuing|worth it|validate (this|my)|does this make sense)\b/i

/** Concept/learning captures — Explainer Tier 3 more often. */
export const EXPLANATION_CONCEPT_PATTERN =
  /\b(how does|what is|what are|explain|understand|difference between|why does|mechanism|how (do|does)|meaning of)\b/i

export function narrativeEligibleIdeas(graphContext: GraphContext) {
  return graphContext.relevant_ideas.filter(
    (i) => i.relevance_score >= GRAPH_NARRATIVE_CONNECTION_FLOOR
  )
}

export function sharesSubjectMatter(focalContent: string, priorContent: string): boolean {
  const prior = priorContent.toLowerCase()
  const tokens = focalContent
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w))
  return tokens.some((t) => prior.includes(t))
}

export function hasGraphHistoryOnThread(
  graphContext: GraphContext,
  captureContent: string
): boolean {
  const focal = graphContext.focal_idea
  if (!focal) return false

  for (const idea of narrativeEligibleIdeas(graphContext)) {
    if (idea.id === focal.id) continue

    const focalThemes = new Set(focal.themes ?? [])
    const sharedThemes = idea.themes.filter((t) => focalThemes.has(t))
    if (sharedThemes.length >= 1) return true

    if (sharesSubjectMatter(focal.raw_content, idea.raw_content)) return true
    if (sharesSubjectMatter(captureContent, idea.raw_content)) return true
  }

  return false
}

export function buildTier1SnippetBlock(
  graphContext: GraphContext,
  captureContent: string,
  opts: { emptyMessage: string; presentHeader: string }
): string {
  const hasHistory = hasGraphHistoryOnThread(graphContext, captureContent)
  const focal = graphContext.focal_idea

  if (!hasHistory) return opts.emptyMessage

  const snippets = narrativeEligibleIdeas(graphContext)
    .filter((i) => i.id !== focal?.id)
    .slice(0, 5)
    .map((i) => `- "${i.raw_content.slice(0, 120)}${i.raw_content.length > 120 ? '…' : ''}"`)
    .join('\n')

  return `${opts.presentHeader}
Relevant prior captures (≥${(GRAPH_NARRATIVE_CONNECTION_FLOOR * 100).toFixed(0)}% connection strength):
${snippets || '(see graph context above)'}`
}

export function parseTiersUsed(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw)) return undefined
  return raw
    .map((t) => Number(t))
    .filter((t) => Number.isInteger(t) && t >= 1 && t <= 4)
}
