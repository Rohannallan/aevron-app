import type { CognitiveSignal } from '@/lib/exploration/cognitive-signals'
import { formatRelativeTimeAgo } from '@/lib/exploration/memory-time'

export type SignalSurpriseTone = 'gold' | 'rose' | 'violet'

export type SignalSurprise = {
  headline: string
  detail: string | null
  pulse: boolean
  tone: SignalSurpriseTone
}

const MS_PER_DAY = 86400000

function daysSince(iso: string | null | undefined, now = Date.now()): number | null {
  if (!iso) return null
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return null
  return Math.floor(Math.max(0, now - then) / MS_PER_DAY)
}

function abandonedDetail(
  createdAt: string | null | undefined,
  lastRetrievedAt: string | null | undefined,
  retrievalCount: number | undefined,
  now = Date.now()
): string | null {
  const ageDays = daysSince(createdAt, now)
  if (ageDays == null || ageDays < 120) return null

  const dormantDays = daysSince(lastRetrievedAt, now)
  const returns = retrievalCount ?? 0

  if (dormantDays == null || (returns <= 1 && dormantDays == null)) {
    if (returns <= 1 && ageDays >= 150) {
      const ago = formatRelativeTimeAgo(createdAt, now)
      return ago ? `You abandoned this line of thinking ${ago}` : null
    }
    return null
  }

  if (dormantDays >= 120) {
    const ago = formatRelativeTimeAgo(lastRetrievedAt, now)
    return ago ? `You abandoned this line of thinking ${ago}` : null
  }

  return null
}

export function deriveSignalSurprise(
  signal: CognitiveSignal,
  challengedIdeaIds: Set<string> = new Set(),
  now = Date.now()
): SignalSurprise | null {
  const count = signal.retrievalCount ?? 0

  if (signal.kind === 'recurring_belief' || count >= 5) {
    return {
      headline: 'Recurring belief detected',
      detail: count > 0 ? `Appeared ${count} times` : null,
      pulse: true,
      tone: 'gold',
    }
  }

  const abandoned = abandonedDetail(signal.createdAt, signal.lastRetrievedAt, count, now)
  if (abandoned && signal.ideaId) {
    return {
      headline: 'Dormant thread resurfaced',
      detail: abandoned,
      pulse: true,
      tone: 'violet',
    }
  }

  if (
    signal.ideaId &&
    count >= 3 &&
    !challengedIdeaIds.has(signal.ideaId) &&
    (signal.kind === 'memory_surfaced' || signal.kind === 'connection_found')
  ) {
    return {
      headline: 'Never challenged',
      detail: 'This idea has never been challenged.',
      pulse: true,
      tone: 'rose',
    }
  }

  return null
}

export function enrichSignalsWithSurprises(
  signals: CognitiveSignal[],
  challengedIdeaIds: Set<string> = new Set(),
  now = Date.now()
): CognitiveSignal[] {
  return signals.map((signal) => {
    const surprise = deriveSignalSurprise(signal, challengedIdeaIds, now)
    if (!surprise) return signal
    return { ...signal, surprise }
  })
}

export function surpriseAccent(tone: SignalSurpriseTone): string {
  switch (tone) {
    case 'gold':
      return 'rgba(250, 204, 21, 0.9)'
    case 'rose':
      return 'rgba(251, 113, 133, 0.88)'
    case 'violet':
      return 'rgba(196, 181, 253, 0.88)'
  }
}

export function surpriseGlow(tone: SignalSurpriseTone, alpha: number): string {
  switch (tone) {
    case 'gold':
      return `rgba(250, 204, 21, ${alpha})`
    case 'rose':
      return `rgba(251, 113, 133, ${alpha})`
    case 'violet':
      return `rgba(139, 92, 246, ${alpha})`
  }
}
