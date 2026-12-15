import type { CognitiveSignal, CognitiveSignalKind } from '@/lib/exploration/cognitive-signals'

const SIGNAL_WEIGHTS: Record<CognitiveSignalKind, number> = {
  memory_surfaced: 12,
  connection_found: 24,
  contradiction_detected: 20,
  recurring_belief: 16,
  theme_emerging: 18,
  unfinished_thought: 10,
}

export function totalSignalWeight(signals: CognitiveSignal[]): number {
  return signals.reduce((sum, signal) => sum + SIGNAL_WEIGHTS[signal.kind], 0)
}

export function confidenceFromRevealedSignals(
  signals: CognitiveSignal[],
  revealedCount: number
): number {
  if (!signals.length || revealedCount <= 0) return 0

  const total = totalSignalWeight(signals)
  if (total === 0) return 0

  const revealed = signals
    .slice(0, revealedCount)
    .reduce((sum, signal) => sum + SIGNAL_WEIGHTS[signal.kind], 0)

  return Math.min(100, Math.round((revealed / total) * 100))
}
