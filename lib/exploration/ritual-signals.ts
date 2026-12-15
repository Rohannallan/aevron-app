import type { CognitiveSignal, CognitiveSignalKind } from '@/lib/exploration/cognitive-signals'

const RITUAL_ORDER: Record<CognitiveSignalKind, number> = {
  memory_surfaced: 0,
  connection_found: 1,
  contradiction_detected: 2,
  recurring_belief: 3,
  theme_emerging: 4,
  unfinished_thought: 5,
}

/** Order signals for the session-open context ritual. */
export function sortSignalsForRitual(signals: CognitiveSignal[]): CognitiveSignal[] {
  return [...signals].sort((a, b) => {
    const orderDiff = RITUAL_ORDER[a.kind] - RITUAL_ORDER[b.kind]
    if (orderDiff !== 0) return orderDiff
    return (a.turnNumber ?? 0) - (b.turnNumber ?? 0)
  })
}
