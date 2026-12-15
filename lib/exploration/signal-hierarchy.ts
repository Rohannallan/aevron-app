import { mind } from '@/lib/design-tokens'
import type { CognitiveSignal, CognitiveSignalKind } from '@/lib/exploration/cognitive-signals'
import { SIGNAL_LABELS } from '@/lib/exploration/cognitive-signals'

export type SignalTier = 'primary' | 'pattern' | 'tension'

export type SignalHierarchy = {
  tier: SignalTier
  tierLabel: string
  kindLabel: string
  stars: number | null
  accent: string
  borderColor: string
  background: string
  borderLeftWidth: number
  padding: string
  contentSize: number
}

function tierForKind(kind: CognitiveSignalKind): SignalTier {
  switch (kind) {
    case 'connection_found':
    case 'memory_surfaced':
      return 'primary'
    case 'contradiction_detected':
      return 'tension'
    default:
      return 'pattern'
  }
}

function tierLabelForSignal(signal: CognitiveSignal): string {
  switch (signal.kind) {
    case 'connection_found':
    case 'memory_surfaced':
      return 'Related context'
    case 'contradiction_detected':
      return 'Potential contradiction'
    case 'recurring_belief':
    case 'theme_emerging':
      return 'Retrieval context'
    case 'unfinished_thought':
      return 'Open thread'
    default:
      return 'Surfaced'
  }
}

const TIER_STYLES: Record<
  SignalTier,
  Pick<SignalHierarchy, 'borderColor' | 'background' | 'borderLeftWidth' | 'padding' | 'contentSize'>
> = {
  primary: {
    borderColor: 'rgba(139, 92, 246, 0.32)',
    background: 'rgba(139, 92, 246, 0.07)',
    borderLeftWidth: 2,
    padding: '14px 14px 14px 12px',
    contentSize: 12.5,
  },
  pattern: {
    borderColor: 'rgba(255, 255, 255, 0.1)',
    background: 'rgba(255, 255, 255, 0.025)',
    borderLeftWidth: 2,
    padding: '11px 12px 11px 10px',
    contentSize: 11.5,
  },
  tension: {
    borderColor: 'rgba(251, 113, 133, 0.35)',
    background: 'rgba(251, 113, 133, 0.06)',
    borderLeftWidth: 3,
    padding: '13px 14px 13px 11px',
    contentSize: 12,
  },
}

const KIND_ACCENT: Record<CognitiveSignalKind, string> = {
  memory_surfaced: mind.pinkGlow(0.75),
  connection_found: mind.blueGlow(0.8),
  contradiction_detected: 'rgba(251, 113, 133, 0.9)',
  recurring_belief: 'rgba(250, 204, 21, 0.85)',
  theme_emerging: mind.glow(0.75),
  unfinished_thought: 'rgba(196, 181, 253, 0.8)',
}

export function getSignalHierarchy(signal: CognitiveSignal): SignalHierarchy {
  const tier = tierForKind(signal.kind)
  const styles = TIER_STYLES[tier]

  return {
    tier,
    tierLabel: tierLabelForSignal(signal),
    kindLabel: SIGNAL_LABELS[signal.kind],
    stars: null,
    accent: KIND_ACCENT[signal.kind],
    ...styles,
  }
}

export function hierarchySortWeight(signal: CognitiveSignal): number {
  const tier = tierForKind(signal.kind)
  const tierWeight = tier === 'primary' ? 300 : tier === 'tension' ? 200 : 100
  const surpriseBoost = signal.surprise?.pulse ? 80 : 0
  return tierWeight + surpriseBoost
}
