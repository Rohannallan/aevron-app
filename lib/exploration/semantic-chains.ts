import type { CognitiveSignal } from '@/lib/exploration/cognitive-signals'

export type TopicChainStep = {
  label: string
  nodeId?: string
}

export type SemanticTopicChain = {
  id: string
  steps: TopicChainStep[]
  startedAt: number
  expiresAt: number
}

const CHAIN_TTL_MS = 4200

function truncateLabel(text: string, max = 28): string {
  const trimmed = text.trim()
  if (trimmed.length <= max) return trimmed
  return `${trimmed.slice(0, max - 1)}…`
}

export function buildTopicChainFromSignals(signals: CognitiveSignal[]): SemanticTopicChain | null {
  const steps: TopicChainStep[] = []

  for (const signal of signals) {
    if (signal.kind === 'theme_emerging' && signal.sublabel) {
      steps.push({ label: truncateLabel(signal.sublabel) })
      continue
    }

    if (signal.sublabel && signal.ideaId) {
      steps.push({ label: truncateLabel(signal.sublabel), nodeId: signal.ideaId })
      continue
    }

    if (signal.ideaId && (signal.kind === 'memory_surfaced' || signal.kind === 'connection_found')) {
      const theme = signal.sublabel ?? truncateLabel(signal.content.replace(/^["']|["']$/g, ''))
      steps.push({ label: theme, nodeId: signal.ideaId })
    }
  }

  const uniqueSteps = steps.filter((step, index) => {
    const prev = steps[index - 1]
    return !prev || prev.label !== step.label || prev.nodeId !== step.nodeId
  })

  if (uniqueSteps.length < 2) return null

  const now = Date.now()
  return {
    id: `chain-${now}`,
    steps: uniqueSteps.slice(-5),
    startedAt: now,
    expiresAt: now + CHAIN_TTL_MS,
  }
}
