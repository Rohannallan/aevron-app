import type { IdeaData } from '@/app/(main)/dashboard/_components/types'
import type { DashboardEdgeRow } from '@/lib/data/bootstrap-dashboard-core'
import type { CognitiveMap, ThoughtEvolution } from '@/lib/agents/cognitive-map-context'
import type { DashboardImplication, DashboardThinkerSnapshot } from '@/lib/dashboard/dashboard-thinker-snapshot'
import { phraseDashboardQuestion } from '@/lib/dashboard/phrase-dashboard-question'
import { edgeEndpoints, normIdeaId } from '@/lib/dashboard/wire-edges'
import { isAfterThreshold, resolveVisitThreshold } from '@/lib/dashboard/visit-window'
import { claimInsightForAgents } from '@/lib/claims'

export type QuestionSource =
  | 'contradiction'
  | 'implication'
  | 'pressure_question'
  | 'questions_to_explore'
  | 'connection_insight'
  | 'position_shift'
  | 'cross_theme'

export type QuestionTension = {
  id: string
  source: QuestionSource
  rawQuestion?: string
  premiseA?: string
  premiseB?: string
  implication?: string
  wrongIf?: string
  anchorTexts: string[]
  themes: string[]
  ideaIds: string[]
  baseScore: number
  graphConfidence: number
}

export type DashboardQuestion = {
  question: string
  tension: QuestionTension
  placementConfidence: number
  groundedIn: string
  explorerEntryAngle: string
  anchorIdeaIds: string[]
}

const MODEL_CONFIDENCE_GATE = 0.5
const FIELD_GATE = 0.5

const BASE_SCORES: Record<QuestionSource, number> = {
  implication: 100,
  contradiction: 95,
  pressure_question: 85,
  connection_insight: 70,
  questions_to_explore: 55,
  position_shift: 50,
  cross_theme: 45,
}

function truncate(text: string, max: number): string {
  const t = text.trim()
  if (t.length <= max) return t
  return `${t.slice(0, max - 1)}…`
}

function textBlob(tension: QuestionTension): string {
  return [
    tension.rawQuestion,
    tension.premiseA,
    tension.premiseB,
    tension.implication,
    ...tension.anchorTexts,
    ...tension.themes,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function matchesAnyPattern(text: string, patterns: string[]): boolean {
  const lower = text.toLowerCase()
  return patterns.some(p => {
    const needle = p.trim().toLowerCase()
    return needle.length > 2 && lower.includes(needle)
  })
}

function scoreCandidate(
  tension: QuestionTension,
  cognitiveMap: CognitiveMap | null
): number {
  let score = BASE_SCORES[tension.source] ?? 45
  const modelConfidence = cognitiveMap?.model_confidence ?? 0
  if (modelConfidence < MODEL_CONFIDENCE_GATE) return score

  const blob = textBlob(tension)

  const deadZones = cognitiveMap?.dead_zones
  if (deadZones && deadZones.confidence > FIELD_GATE && deadZones.patterns.length) {
    if (matchesAnyPattern(blob, deadZones.patterns)) return 0
  }

  const frontier = cognitiveMap?.active_frontier
  if (frontier?.themes?.length) {
    const overlap = tension.themes.filter(t =>
      frontier.themes.some(f => f.toLowerCase() === t.toLowerCase())
    ).length
    if (overlap > 0) score += 20
  }

  const resistances = cognitiveMap?.core_resistances
  if (resistances && resistances.confidence > FIELD_GATE && resistances.patterns.length) {
    if (matchesAnyPattern(blob, resistances.patterns)) score += 15
  }

  return score
}

function groundedLabel(source: QuestionSource): string {
  switch (source) {
    case 'contradiction':
      return 'From a contradiction in your graph'
    case 'implication':
      return 'From two of your captures'
    case 'pressure_question':
      return 'From your most developed idea'
    case 'questions_to_explore':
      return 'From an open thread in your thinking'
    case 'connection_insight':
      return 'From a bridge between two ideas'
    case 'position_shift':
      return 'From a recent shift in your position'
    case 'cross_theme':
      return 'From a pattern across your projects'
    default:
      return 'Grounded in your graph'
  }
}

function collectContradictions(
  ideas: IdeaData[],
  edges: DashboardEdgeRow[],
  threshold: Date
): QuestionTension[] {
  const ideasById = new Map(ideas.map(i => [i.id, i]))
  const activeNorms = new Set(ideas.map(i => normIdeaId(i.id)))
  const out: QuestionTension[] = []

  for (const edge of edges) {
    if (!edge.contradiction || edge.archived_at) continue
    const ep = edgeEndpoints(edge)
    if (!ep) continue
    if (!activeNorms.has(normIdeaId(ep.source)) && !activeNorms.has(normIdeaId(ep.target))) continue

    const sourceIdea = ideasById.get(ep.source) ?? ideas.find(i => normIdeaId(i.id) === normIdeaId(ep.source))
    const targetIdea = ideasById.get(ep.target) ?? ideas.find(i => normIdeaId(i.id) === normIdeaId(ep.target))
    const recent =
      isAfterThreshold(sourceIdea?.last_agent_run ?? null, threshold) ||
      isAfterThreshold(targetIdea?.last_agent_run ?? null, threshold)

    out.push({
      id: `q-contra-${edge.id}`,
      source: 'contradiction',
      premiseA: sourceIdea?.raw_content,
      premiseB: targetIdea?.raw_content,
      implication: claimInsightForAgents({
        insight: edge.insight,
        contradiction: true,
        relationship_type: edge.relationship_type,
      }) ?? undefined,
      anchorTexts: [sourceIdea?.raw_content, targetIdea?.raw_content].filter(Boolean) as string[],
      themes: [...(sourceIdea?.themes ?? []), ...(targetIdea?.themes ?? [])],
      ideaIds: [ep.source, ep.target],
      baseScore: recent ? 420 : 360,
      graphConfidence: 0.9,
    })
  }

  return out
}

function collectImplications(implications: DashboardImplication[]): QuestionTension[] {
  return implications
    .filter(item => Boolean(item.implication?.trim()))
    .map((item, index) => ({
      id: `q-impl-${item.premiseAId}-${item.premiseBId}-${index}`,
      source: 'implication' as const,
      implication: item.implication,
      wrongIf: item.wrongIf ?? undefined,
      premiseA: item.premiseA,
      premiseB: item.premiseB,
      anchorTexts: [item.premiseA, item.premiseB, item.implication],
      themes: [],
      ideaIds: [item.premiseAId, item.premiseBId].filter(Boolean),
      baseScore: 300 + item.confidence * 80,
      graphConfidence: item.confidence,
    }))
}

function collectDevelopments(ideas: IdeaData[], threshold: Date): QuestionTension[] {
  const out: QuestionTension[] = []

  for (const idea of ideas) {
    const dev = idea.developments?.[0]
    if (!dev) continue

    const recent =
      isAfterThreshold(dev.generated_at, threshold) ||
      isAfterThreshold(idea.last_agent_run ?? null, threshold)

    const pressure = dev.mode_output?.pressure_question?.trim()
    if (pressure) {
      out.push({
        id: `q-pressure-${idea.id}`,
        source: 'pressure_question',
        rawQuestion: pressure,
        anchorTexts: [idea.raw_content, pressure],
        themes: idea.themes ?? [],
        ideaIds: [idea.id],
        baseScore: recent ? 380 : 320,
        graphConfidence: 0.75,
      })
    }

    const explore = dev.questions_to_explore?.find(q => q?.trim())
    if (explore) {
      out.push({
        id: `q-explore-${idea.id}`,
        source: 'questions_to_explore',
        rawQuestion: explore.trim(),
        anchorTexts: [idea.raw_content, explore],
        themes: idea.themes ?? [],
        ideaIds: [idea.id],
        baseScore: recent ? 260 : 220,
        graphConfidence: 0.65,
      })
    }
  }

  return out
}

function collectConnections(
  ideas: IdeaData[],
  edges: DashboardEdgeRow[],
  threshold: Date
): QuestionTension[] {
  const activeNorms = new Set(ideas.map(i => normIdeaId(i.id)))
  const recentAgentIds = new Set(
    ideas
      .filter(i => isAfterThreshold(i.last_agent_run ?? null, threshold))
      .map(i => normIdeaId(i.id))
  )

  return edges
    .filter(e => {
      if (e.archived_at || e.contradiction) return false
      const ep = edgeEndpoints(e)
      if (!ep) return false
      const touches =
        activeNorms.has(normIdeaId(ep.source)) || activeNorms.has(normIdeaId(ep.target))
      if (!touches) return false
      const recent =
        recentAgentIds.has(normIdeaId(ep.source)) || recentAgentIds.has(normIdeaId(ep.target))
      return recent && Boolean(claimInsightForAgents(e))
    })
    .sort((a, b) => (b.insight_score ?? 0) - (a.insight_score ?? 0))
    .slice(0, 4)
    .map(e => {
      const ep = edgeEndpoints(e)!
      const sourceIdea = ideas.find(i => normIdeaId(i.id) === normIdeaId(ep.source))
      const targetIdea = ideas.find(i => normIdeaId(i.id) === normIdeaId(ep.target))
      const claim = claimInsightForAgents(e)!
      return {
        id: `q-conn-${e.id}`,
        source: 'connection_insight' as const,
        implication: claim,
        premiseA: sourceIdea?.raw_content,
        premiseB: targetIdea?.raw_content,
        anchorTexts: [sourceIdea?.raw_content ?? '', targetIdea?.raw_content ?? ''].filter(Boolean),
        themes: [],
        ideaIds: [ep.source, ep.target],
        baseScore: 240 + (e.insight_score ?? 0) * 100,
        graphConfidence: e.insight_score ?? 0.6,
      }
    })
}

function collectCrossTheme(ideas: IdeaData[]): QuestionTension[] {
  const themeProjects = new Map<string, Set<string>>()
  for (const idea of ideas) {
    const project =
      idea.project_name ?? (idea.is_parent ? idea.id : idea.parent_idea_id) ?? 'none'
    for (const theme of idea.themes ?? []) {
      const set = themeProjects.get(theme) ?? new Set()
      set.add(project)
      themeProjects.set(theme, set)
    }
  }

  const hit = [...themeProjects.entries()].find(([, projects]) => projects.size >= 3)
  if (!hit) return []

  const [theme, projects] = hit
  return [
    {
      id: `q-theme-${theme}`,
      source: 'cross_theme',
      rawQuestion: `Three unrelated projects share "${theme}" — is that intentional?`,
      anchorTexts: [theme],
      themes: [theme],
      ideaIds: ideas.filter(i => (i.themes ?? []).includes(theme)).map(i => i.id).slice(0, 6),
      baseScore: 200 + projects.size * 15,
      graphConfidence: 0.55,
    },
  ]
}

function collectPositionShifts(
  thoughtEvolution: ThoughtEvolution | null,
  ideas: IdeaData[]
): QuestionTension[] {
  const shifts = thoughtEvolution?.position_shifts ?? []
  if (!shifts.length) return []

  const ideasById = new Map(ideas.map(i => [i.id, i]))
  return shifts
    .filter(s => s.confidence >= 0.55 && s.shift_description?.trim())
    .slice(0, 3)
    .map((shift, index) => {
      const idea = ideasById.get(shift.idea_id)
      return {
        id: `q-shift-${shift.session_id}-${index}`,
        source: 'position_shift' as const,
        rawQuestion: shift.shift_description.trim(),
        anchorTexts: [shift.shift_description, idea?.raw_content ?? ''].filter(Boolean),
        themes: idea?.themes ?? [],
        ideaIds: shift.idea_id ? [shift.idea_id] : [],
        baseScore: 230 + shift.confidence * 60,
        graphConfidence: shift.confidence,
      }
    })
}

// ─── Question compression ────────────────────────────────────────────────────

const COMPRESS_WORD_LIMIT = 25
const COMPRESS_PREMISE_WORDS = 10
const COMPRESS_TENSION_WORDS = 8
const COMPRESS_STANCE_GATE = 0.5

function wc(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length
}

/** Pronouns / articles / conjunctions that leave a dangling fragment when last. */
const DANGLING_TAIL =
  /^(it|this|that|they|them|these|those|he|she|we|you|i|a|an|the|and|or|but|of|to|for|with|as|if|when|who|which|whose|than|then|so|yet|its|their|his|her|our|my)$/i

function firstWords(text: string, max: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length <= max) return words.join(' ')
  let truncated = words.slice(0, max)
  while (truncated.length > 3 && DANGLING_TAIL.test(truncated[truncated.length - 1].replace(/[^\w']/g, ''))) {
    truncated = truncated.slice(0, -1)
  }
  return truncated.join(' ')
}

function firstClause(text: string): string {
  const match = text.match(/^(.+?)(?:\s*[;:—]\s+|\s+—\s+)/)
  return match ? match[1].trim() : text.trim()
}

function corePremise(raw: string): string {
  let t = raw.trim()
  const preambles = [
    /^you hold\s+/i,
    /^you haven['']t resolved this yet:\s*/i,
    /^you keep circling this:\s*/i,
    /^you moved toward\s*/i,
    /^last time you shifted toward\s*/i,
    /^if\s+/i,
  ]
  for (const p of preambles) t = t.replace(p, '')
  t = t.replace(/^["“]+/, '').replace(/["”,. ]+$/, '').trim()

  // Prefer a complete first clause over a mid-sentence word cut
  // (e.g. "…willpower alone; it requires X" → "…willpower alone").
  const clause = firstClause(t)
  if (clause && wc(clause) >= 3 && wc(clause) <= COMPRESS_PREMISE_WORDS + 4) {
    t = clause
  }

  t = firstWords(t, COMPRESS_PREMISE_WORDS)
  return t.replace(/[;:,.\-–—\s]+$/g, '').trim()
}

function coreTension(raw: string): string {
  let t = raw.trim().replace(/\?$/, '').trim()
  const shortcuts: [RegExp, string][] = [
    [/^which one wins when both are live/i, 'hold both as true'],
    [/^what would change your answer/i, 'hold this unresolved'],
    [/^is that actually what you believe/i, 'believe it'],
    [/^have you actually followed that through/i, 'follow this through'],
    [/^does that still hold/i, 'hold this'],
    [/^is that still where you stand/i, 'stand here'],
    [/^what should you do differently/i, 'act on this'],
  ]
  for (const [pattern, replacement] of shortcuts) {
    if (pattern.test(t)) return replacement
  }
  return firstWords(t, COMPRESS_TENSION_WORDS)
}

function compressQuestion(question: string, stance: string | null): string {
  if (wc(question) <= COMPRESS_WORD_LIMIT) return question

  // Pattern 1: "premise — tension" (em-dash split)
  const dashIdx = question.indexOf(' — ')
  if (dashIdx !== -1) {
    const premise = corePremise(question.slice(0, dashIdx))
    const tension = coreTension(question.slice(dashIdx + 3))
    if (premise && tension) {
      if (stance === 'declarative') {
        const c = `If ${premise} — why do you still ${tension}?`
        if (wc(c) <= COMPRESS_WORD_LIMIT) return c
      }
      const c = `What if ${premise} is actually true?`
      if (wc(c) <= COMPRESS_WORD_LIMIT) return c
    }
  }

  // Pattern 2: If "A" is true, what does "B" still assume?
  const ifTrueMatch = question.match(/^If ["“](.+?)["”] is true, what does ["“](.+?)["”] still assume\?$/)
  if (ifTrueMatch) {
    const a = firstWords(ifTrueMatch[1], 8)
    const c = stance === 'declarative'
      ? `If ${a} — why does the other belief still hold?`
      : `What if ${a} is actually true?`
    if (wc(c) <= COMPRESS_WORD_LIMIT) return c
  }

  // Pattern 3: What would have to be true for both "A" and "B" to coexist?
  const coexistMatch = question.match(/^What would have to be true for both ["“](.+?)["”] and ["“](.+?)["”] to coexist\?$/)
  if (coexistMatch) {
    const a = firstWords(coexistMatch[1], 5)
    const b = firstWords(coexistMatch[2], 5)
    const c = stance === 'declarative'
      ? `If ${a} — why do you also hold ${b}?`
      : `What if ${a} and ${b} can both be true?`
    if (wc(c) <= COMPRESS_WORD_LIMIT) return c
  }

  return question
}

// ─────────────────────────────────────────────────────────────────────────────

export function pickDashboardQuestion({
  ideas,
  edges,
  thinkerSnapshot,
  lastVisited,
  nowMs = Date.now(),
}: {
  ideas: IdeaData[]
  edges: DashboardEdgeRow[]
  thinkerSnapshot: DashboardThinkerSnapshot
  lastVisited: string | null
  nowMs?: number
}): DashboardQuestion | null {
  const threshold = resolveVisitThreshold(lastVisited, nowMs)

  const candidates: QuestionTension[] = [
    ...collectContradictions(ideas, edges, threshold),
    ...collectImplications(thinkerSnapshot.implications),
    ...collectDevelopments(ideas, threshold),
    ...collectConnections(ideas, edges, threshold),
    ...collectCrossTheme(ideas),
    ...collectPositionShifts(thinkerSnapshot.thoughtEvolution, ideas),
  ]

  if (!candidates.length) return null

  const scored = candidates
    .map(tension => ({
      tension,
      placementScore: scoreCandidate(tension, thinkerSnapshot.cognitiveMap),
    }))
    .filter(s => s.placementScore > 0)
    .sort((a, b) => b.placementScore - a.placementScore)

  const winner = scored[0]
  if (!winner) return null

  const question = phraseDashboardQuestion(
    winner.tension,
    thinkerSnapshot.linguisticProfile,
    thinkerSnapshot.thoughtEvolution
  )

  if (!question.trim()) return null

  const questioned = question.trim()
  const stanceField = thinkerSnapshot.linguisticProfile?.epistemic_stance
  const stance =
    stanceField && stanceField.confidence > COMPRESS_STANCE_GATE ? stanceField.value : null
  const finalQuestion = compressQuestion(questioned, stance)

  const placementConfidence = Math.min(
    1,
    (thinkerSnapshot.cognitiveMap?.model_confidence ?? 0.4) * 0.5 +
      winner.tension.graphConfidence * 0.5
  )

  return {
    question: finalQuestion,
    tension: winner.tension,
    placementConfidence,
    groundedIn: groundedLabel(winner.tension.source),
    explorerEntryAngle: finalQuestion,
    anchorIdeaIds: winner.tension.ideaIds,
  }
}
