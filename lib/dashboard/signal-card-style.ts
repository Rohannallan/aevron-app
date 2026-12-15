import type { BriefingAction, BriefingItem } from '@/lib/dashboard/build-dashboard-briefing'

export type SignalVariant =
  | 'critical_contradiction'
  | 'emerging_pattern'
  | 'new_bridge'
  | 'project_forming'
  | 'activity'

export type SignalCardPresentation = {
  variant: SignalVariant
  label: string
  icon: string
  borderColor: string
  borderGradient: string
  background: string
  accent: string
  borderLeftWidth: number
  ctaLabel: (action: BriefingAction) => string
}

export function signalVariantForItem(item: BriefingItem): SignalVariant {
  if (item.signalVariant) return item.signalVariant
  switch (item.kind) {
    case 'contradiction_detected':
      return 'critical_contradiction'
    case 'connection_found':
    case 'memory_surfaced':
      return 'new_bridge'
    case 'theme_emerging':
    case 'recurring_belief':
    case 'unfinished_thought':
      return 'emerging_pattern'
    default:
      return item.tier === 'activity' ? 'activity' : 'emerging_pattern'
  }
}

function defaultCta(action: BriefingAction, variant: SignalVariant): string {
  switch (action.type) {
    case 'challenge':
      return 'Challenge'
    case 'explore':
      return variant === 'new_bridge' ? 'Explore bridge' : 'Explore'
    case 'open_idea':
      if (variant === 'emerging_pattern') return 'Revisit'
      if (variant === 'project_forming') return 'Develop'
      return 'Open'
    case 'view_in_graph':
      return 'Show in map'
  }
}

export function signalCardPresentation(item: BriefingItem): SignalCardPresentation {
  const variant = signalVariantForItem(item)
  const ctaLabel = (action: BriefingAction) => defaultCta(action, variant)
  const labelOverride = item.cardLabel

  switch (variant) {
    case 'critical_contradiction':
      return {
        variant,
        label: labelOverride ?? 'Critical contradiction',
        icon: '⚡',
        borderColor: 'rgba(251, 113, 133, 0.09)',
        borderGradient: 'linear-gradient(to bottom, rgba(251,113,133,0.22) 0%, rgba(251,113,133,0.07) 50%, transparent 100%)',
        background: 'rgba(251, 113, 133, 0.07)',
        accent: 'rgba(251, 113, 133, 0.85)',
        borderLeftWidth: 1,
        ctaLabel,
      }
    case 'emerging_pattern':
      return {
        variant,
        label: labelOverride ?? 'Emerging pattern',
        icon: '💡',
        borderColor: 'rgba(251, 146, 60, 0.18)',
        borderGradient: 'linear-gradient(to bottom, rgba(251,146,60,0.24) 0%, rgba(251,146,60,0.07) 55%, transparent 100%)',
        background: 'rgba(251, 146, 60, 0.06)',
        accent: 'rgba(251, 146, 60, 0.88)',
        borderLeftWidth: 2,
        ctaLabel,
      }
    case 'new_bridge':
      return {
        variant,
        label: labelOverride ?? 'New bridge',
        icon: '🔗',
        borderColor: 'rgba(99, 102, 241, 0.25)',
        borderGradient: 'linear-gradient(to bottom, rgba(99,102,241,0.32) 0%, rgba(99,102,241,0.09) 55%, transparent 100%)',
        background: 'rgba(99, 102, 241, 0.07)',
        accent: 'rgba(165, 180, 252, 0.95)',
        borderLeftWidth: 2,
        ctaLabel,
      }
    case 'project_forming':
      return {
        variant,
        label: 'Project forming',
        icon: '🌱',
        borderColor: 'rgba(52, 211, 153, 0.23)',
        borderGradient: 'linear-gradient(to bottom, rgba(52,211,153,0.28) 0%, rgba(52,211,153,0.07) 55%, transparent 100%)',
        background: 'rgba(52, 211, 153, 0.06)',
        accent: 'rgba(110, 231, 183, 0.9)',
        borderLeftWidth: 2,
        ctaLabel,
      }
    case 'activity':
      return {
        variant,
        label: 'Background activity',
        icon: '↗',
        borderColor: 'rgba(255, 255, 255, 0.07)',
        borderGradient: 'linear-gradient(to bottom, rgba(255,255,255,0.08) 0%, rgba(255,255,255,0.02) 55%, transparent 100%)',
        background: 'rgba(255, 255, 255, 0.025)',
        accent: 'rgba(196, 181, 253, 0.75)',
        borderLeftWidth: 2,
        ctaLabel,
      }
  }
}
