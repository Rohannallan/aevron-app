import type { PatternNote, RetrievedIdea } from '@/app/agents/explorer-types'
import type { RetrievedIdeaRef } from '@/lib/exploration/retrieved-ideas'
import type { SignalSurprise } from '@/lib/exploration/signal-surprise'

export type CognitiveSignalKind =
  | 'memory_surfaced'
  | 'connection_found'
  | 'contradiction_detected'
  | 'recurring_belief'
  | 'theme_emerging'
  | 'unfinished_thought'

export type CognitiveSignal = {
  id: string
  kind: CognitiveSignalKind
  ideaId?: string
  content: string
  insight?: string | null
  sublabel?: string
  turnNumber?: number
  createdAt?: string | null
  retrievalCount?: number
  lastRetrievedAt?: string | null
  surprise?: SignalSurprise
}

export const SIGNAL_LABELS: Record<CognitiveSignalKind, string> = {
  memory_surfaced: 'Memory surfaced',
  connection_found: 'Connection found',
  contradiction_detected: 'Contradiction detected',
  recurring_belief: 'Frequently retrieved',
  theme_emerging: 'Theme emerging',
  unfinished_thought: 'Open thread',
}

function recurringBeliefSignal(
  idea: {
    id: string
    content: string
    createdAt?: string | null
    retrievalCount?: number
    lastRetrievedAt?: string | null
  },
  turnNumber?: number
): CognitiveSignal | null {
  if (!idea.retrievalCount || idea.retrievalCount < 3) return null
  return {
    id: `recurring-${idea.id}-${turnNumber ?? 0}`,
    kind: 'recurring_belief',
    ideaId: idea.id,
    content: idea.content,
    turnNumber,
    createdAt: idea.createdAt ?? null,
    retrievalCount: idea.retrievalCount,
    lastRetrievedAt: idea.lastRetrievedAt ?? null,
  }
}

export function ideaRefToSignals(idea: RetrievedIdeaRef, turnNumber?: number): CognitiveSignal[] {
  const recurring = recurringBeliefSignal(idea, turnNumber)
  if (idea.insight) {
    return [
      {
        id: `conn-${idea.id}-${turnNumber ?? 0}`,
        kind: 'connection_found',
        ideaId: idea.id,
        content: idea.content,
        insight: idea.insight,
        turnNumber,
        createdAt: idea.createdAt ?? null,
        retrievalCount: idea.retrievalCount,
        lastRetrievedAt: idea.lastRetrievedAt ?? null,
      },
      ...(recurring ? [recurring] : []),
    ]
  }
  return [
    {
      id: `mem-${idea.id}-${turnNumber ?? 0}`,
      kind: 'memory_surfaced',
      ideaId: idea.id,
      content: idea.content,
      turnNumber,
      createdAt: idea.createdAt ?? null,
      retrievalCount: idea.retrievalCount,
      lastRetrievedAt: idea.lastRetrievedAt ?? null,
    },
    ...(recurring ? [recurring] : []),
  ]
}

export function ideasToSignals(
  ideas: RetrievedIdeaRef[],
  turnNumber?: number
): CognitiveSignal[] {
  return ideas.flatMap((idea) => ideaRefToSignals(idea, turnNumber))
}

export function buildCognitiveSignals(
  retrievedIdeas: RetrievedIdea[],
  patternNotes: PatternNote[],
  turnNumber: number,
  ideaCreatedAt: Map<string, string> = new Map(),
  ideaRetrievalCounts: Map<string, number> = new Map(),
  ideaLastRetrievedAt: Map<string, string> = new Map()
): CognitiveSignal[] {
  const signals: CognitiveSignal[] = []

  for (const idea of retrievedIdeas) {
    const createdAt = ideaCreatedAt.get(idea.id) ?? null
    const retrievalCount = ideaRetrievalCounts.get(idea.id)
    const lastRetrievedAt = ideaLastRetrievedAt.get(idea.id) ?? null
    const recurring = recurringBeliefSignal(
      { id: idea.id, content: idea.content, createdAt, retrievalCount, lastRetrievedAt },
      turnNumber
    )

    if (idea.insight) {
      signals.push({
        id: `conn-${idea.id}-${turnNumber}`,
        kind: 'connection_found',
        ideaId: idea.id,
        content: idea.content,
        insight: idea.insight,
        sublabel: idea.themes[0],
        turnNumber,
        createdAt,
        retrievalCount,
        lastRetrievedAt,
      })
    } else {
      signals.push({
        id: `mem-${idea.id}-${turnNumber}`,
        kind: 'memory_surfaced',
        ideaId: idea.id,
        content: idea.content,
        sublabel: idea.themes[0],
        turnNumber,
        createdAt,
        retrievalCount,
        lastRetrievedAt,
      })
    }

    if (recurring) signals.push(recurring)
  }

  const themeCounts = new Map<string, number>()
  for (const idea of retrievedIdeas) {
    for (const theme of idea.themes) {
      themeCounts.set(theme, (themeCounts.get(theme) ?? 0) + 1)
    }
  }
  for (const [theme, count] of themeCounts) {
    if (count >= 2) {
      signals.push({
        id: `theme-${theme}-${turnNumber}`,
        kind: 'theme_emerging',
        content: `"${theme}" is threading through ${count} ideas in this retrieval.`,
        sublabel: theme,
        turnNumber,
      })
    }
  }

  for (const note of patternNotes) {
    if (note.type === 'contradiction') {
      signals.push({
        id: `contradiction-${turnNumber}`,
        kind: 'contradiction_detected',
        content: note.content.replace(/^Contradiction detected:\s*/i, ''),
        turnNumber,
      })
    } else {
      signals.push({
        id: `unfinished-${turnNumber}`,
        kind: 'unfinished_thought',
        content: note.content,
        turnNumber,
      })
    }
  }

  return signals
}

export function mergeSignals(
  existing: CognitiveSignal[],
  incoming: CognitiveSignal[]
): CognitiveSignal[] {
  const map = new Map(existing.map((signal) => [signal.id, signal]))
  for (const signal of incoming) {
    if (signal.ideaId) {
      for (const [id, existingSignal] of map) {
        if (
          existingSignal.ideaId === signal.ideaId &&
          existingSignal.kind === signal.kind &&
          id !== signal.id
        ) {
          map.delete(id)
        }
      }
    }
    map.set(signal.id, signal)
  }
  return Array.from(map.values())
}

export { formatExchangesAgo } from '@/lib/exploration/memory-time'
