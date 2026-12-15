import type { Development } from '@/app/(main)/dashboard/_components/types'
import type { EdgeProp, IdeaProp } from '@/app/(main)/graph/_components/graph-types'

const STORAGE_KEY = 'ob_live_graph'

export type OnboardingThoughtRecord = {
  id: string
  content: string
  index: number
  addedAt: string
}

type LiveGraphState = {
  thoughts: OnboardingThoughtRecord[]
  edges: EdgeProp[]
}

function readState(): LiveGraphState {
  if (typeof window === 'undefined') return { thoughts: [], edges: [] }
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return { thoughts: [], edges: [] }
    const parsed = JSON.parse(raw) as LiveGraphState
    return {
      thoughts: Array.isArray(parsed.thoughts) ? parsed.thoughts : [],
      edges: Array.isArray(parsed.edges) ? parsed.edges : [],
    }
  } catch {
    return { thoughts: [], edges: [] }
  }
}

function writeState(state: LiveGraphState) {
  sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state))
}

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length > 3)
  )
}

function overlapScore(a: string, b: string): number {
  const ta = tokenize(a)
  const tb = tokenize(b)
  if (ta.size === 0 || tb.size === 0) return 0.35
  let shared = 0
  for (const t of ta) {
    if (tb.has(t)) shared += 1
  }
  return shared / Math.max(ta.size, tb.size)
}

function buildInsight(a: string, b: string): string {
  const score = overlapScore(a, b)
  if (score >= 0.45) {
    return 'These thoughts share the same thread — Aevron connected them.'
  }
  if (score >= 0.2) {
    return 'A pattern is forming between ideas you did not write together.'
  }
  return 'Two distant thoughts — connected across your thinking.'
}

function makeIdea(record: OnboardingThoughtRecord, connectionCount: number): IdeaProp {
  return {
    id: record.id,
    raw_content: record.content,
    status: 'connected',
    themes: ['Thinking'],
    contradiction_flag: false,
    created_at: record.addedAt,
    last_agent_run: record.addedAt,
    user_id: 'onboarding',
    connection_count: connectionCount,
    is_parent: false,
    is_child: false,
    parent_idea_id: null,
  }
}

function makeEdge(sourceId: string, targetId: string, a: string, b: string): EdgeProp {
  const strength = 0.55 + overlapScore(a, b) * 0.4
  return {
    id: crypto.randomUUID(),
    source_idea_id: sourceId,
    target_idea_id: targetId,
    strength_score: Math.min(0.95, strength),
    contradiction: false,
    insight: buildInsight(a, b),
    insight_score: 0.85,
    feedback: null,
    relationship_type: 'semantic',
  }
}

export function getOnboardingThoughtCount(): number {
  return readState().thoughts.length
}

export function getLatestOnboardingNodeId(): string | null {
  const thoughts = readState().thoughts
  return thoughts.length > 0 ? thoughts[thoughts.length - 1].id : null
}

export function getOnboardingGraphSnapshot(): {
  ideas: IdeaProp[]
  edges: EdgeProp[]
  developments: Development[]
} {
  const state = readState()
  const connectionCounts = new Map<string, number>()
  for (const edge of state.edges) {
    connectionCounts.set(
      edge.source_idea_id,
      (connectionCounts.get(edge.source_idea_id) ?? 0) + 1
    )
    connectionCounts.set(
      edge.target_idea_id,
      (connectionCounts.get(edge.target_idea_id) ?? 0) + 1
    )
  }

  const ideas = state.thoughts.map(t =>
    makeIdea(t, connectionCounts.get(t.id) ?? 0)
  )

  return { ideas, edges: state.edges, developments: [] }
}

/** Adds a thought and connects it to every prior thought (production-style mesh). */
export async function addOnboardingThought(
  content: string,
  index: number,
  options?: { simulateAgentMs?: number }
): Promise<OnboardingThoughtRecord> {
  const trimmed = content.trim()
  if (!trimmed) throw new Error('empty thought')

  const delay = options?.simulateAgentMs ?? 1400
  if (delay > 0) {
    await new Promise(resolve => window.setTimeout(resolve, delay))
  }

  const state = readState()
  const existing = state.thoughts.find(t => t.index === index)
  if (existing) return existing

  const record: OnboardingThoughtRecord = {
    id: crypto.randomUUID(),
    content: trimmed,
    index,
    addedAt: new Date().toISOString(),
  }

  const newEdges: EdgeProp[] = []
  for (const prior of state.thoughts) {
    newEdges.push(makeEdge(prior.id, record.id, prior.content, record.content))
  }

  writeState({
    thoughts: [...state.thoughts, record].sort((a, b) => a.index - b.index),
    edges: [...state.edges, ...newEdges],
  })

  return record
}

export function clearOnboardingLiveGraph() {
  sessionStorage.removeItem(STORAGE_KEY)
}

export function getOnboardingThoughtsForCapture(): string[] {
  const state = readState()
  return state.thoughts
    .slice()
    .sort((a, b) => a.index - b.index)
    .map(t => t.content.trim())
    .filter(Boolean)
}
