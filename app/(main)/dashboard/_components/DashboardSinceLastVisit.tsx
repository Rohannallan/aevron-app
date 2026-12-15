'use client'

import { useRouter } from 'next/navigation'
import { colors, radii } from '@/lib/design-tokens'
import type {
  BriefingAction,
  BriefingItem,
  CuriosityHook,
  DashboardBriefing,
} from '@/lib/dashboard/build-dashboard-briefing'
import { signalCardPresentation } from '@/lib/dashboard/signal-card-style'

export const expandAnimation = {
  initial: { height: 0, opacity: 0 },
  animate: { height: 'auto', opacity: 1 },
  exit: { height: 0, opacity: 0 },
  transition: {
    height: { type: 'spring' as const, stiffness: 320, damping: 30, mass: 0.75 },
    opacity: { duration: 0.15, ease: 'easeOut' as const },
  },
}

export function actionLabel(item: BriefingItem, action: BriefingAction): string {
  return signalCardPresentation(item).ctaLabel(action)
}

export function hasBriefingActivity(
  briefing: DashboardBriefing,
  developedCount: number,
  connectionsFound: number
): boolean {
  return (
    developedCount > 0 ||
    connectionsFound > 0 ||
    briefing.items.length > 0 ||
    briefing.curiosity.length > 0
  )
}

/** Original expand-arrow condition — question presence is added by the catch-up wrapper. */
export function briefingHasExpandable(briefing: DashboardBriefing): boolean {
  const { items, curiosity, momentum } = briefing
  return (
    items.length > 1 ||
    curiosity.length > 0 ||
    momentum.newIdeas > 0 ||
    momentum.newConnections > 0
  )
}

export async function runBriefingAction(
  action: BriefingAction,
  onOpenIdea: (ideaId: string) => void,
  router: { push: (href: string) => void }
): Promise<void> {
  if (action.type === 'open_idea') {
    onOpenIdea(action.ideaId)
    return
  }
  if (action.type === 'challenge') {
    const res = await fetch('/api/exploration/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entry_angle: 'Explore the tension between these two ideas',
        entry_type: 'angle',
        idea_id: action.ideaIds[0],
      }),
    })
    if (res.ok) {
      const data = await res.json()
      router.push(`/exploration/${data.session_id}`)
    }
    return
  }
  if (action.type === 'explore') {
    const res = await fetch('/api/exploration/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entry_angle: action.angle,
        entry_type: 'free',
        idea_id: action.ideaId ?? null,
      }),
    })
    if (res.ok) {
      const data = await res.json()
      router.push(`/exploration/${data.session_id}`)
    }
    return
  }
  if (action.type === 'view_in_graph') {
    const highlight = action.ideaIds.join(',')
    const url = `/graph?highlight=${highlight}`
    console.log('[view-in-graph] navigating to:', url, 'ideaIds:', action.ideaIds)
    router.push(url)
  }
}

type StackProps = {
  briefing: DashboardBriefing
  onOpenIdea: (ideaId: string) => void
}

/** Existing three-stack: weekly momentum, signal cards, curiosity hooks. */
export function BriefingExpandedStack({ briefing, onOpenIdea }: StackProps) {
  const router = useRouter()
  const { items, curiosity, momentum } = briefing

  const handleAction = (action: BriefingAction) => {
    void runBriefingAction(action, onOpenIdea, router)
  }

  return (
    <>
      {(momentum.newIdeas > 0 || momentum.newConnections > 0 || momentum.contradictions > 0) && (
        <p style={{ margin: 0, fontSize: 11, color: colors.foregroundSubtle }}>
          {[
            momentum.newIdeas > 0 &&
              `${momentum.newIdeas} ${momentum.newIdeas === 1 ? 'idea' : 'ideas'} this week`,
            momentum.newConnections > 0 &&
              `${momentum.newConnections} new ${momentum.newConnections === 1 ? 'connection' : 'connections'}`,
            momentum.contradictions > 0 &&
              `${momentum.contradictions} open ${momentum.contradictions === 1 ? 'tension' : 'tensions'}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}

      {items.map((item, idx) => {
        const card = signalCardPresentation(item)
        const isLastContradiction =
          item.kind === 'contradiction_detected' &&
          items[idx + 1]?.kind !== 'contradiction_detected' &&
          briefing.extraContradictions > 0
        return (
          <div key={item.id}>
            <div
              style={{
                padding: 20,
                borderRadius: radii.md,
                background: card.background,
                boxShadow: '0 4px 16px rgba(0,0,0,0.3)',
              }}
            >
              <div style={{ minWidth: 0 }}>
                <p
                  style={{
                    margin: 0,
                    fontSize: 9,
                    fontWeight: 600,
                    letterSpacing: '0.1em',
                    textTransform: 'uppercase',
                    color: card.accent,
                  }}
                >
                  {card.label}
                </p>
                <p
                  style={{
                    margin: '4px 0 0',
                    fontSize: 15,
                    fontWeight: 600,
                    lineHeight: 1.5,
                    color: colors.foreground,
                  }}
                >
                  {item.headline}
                </p>
                <p style={{ margin: '2px 0 0', fontSize: 11, lineHeight: 1.4, color: colors.foregroundMuted }}>
                  {item.detail}
                </p>
                {(item.action || item.secondaryAction) && (
                  <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                    {item.action && (
                      <button
                        type="button"
                        className="btn-press"
                        onClick={() => handleAction(item.action!)}
                        style={{
                          padding: '4px 10px',
                          borderRadius: radii.full,
                          border: `1px solid ${card.borderColor}`,
                          background: 'rgba(0,0,0,0.15)',
                          color: card.accent,
                          fontSize: 11,
                          fontWeight: 500,
                          cursor: 'pointer',
                        }}
                      >
                        {actionLabel(item, item.action)}
                      </button>
                    )}
                    {item.secondaryAction && (
                      <button
                        type="button"
                        className="btn-press"
                        onClick={() => handleAction(item.secondaryAction!)}
                        style={{
                          padding: '4px 10px',
                          borderRadius: radii.full,
                          border: `1px solid rgba(255,255,255,0.1)`,
                          background: 'rgba(0,0,0,0.15)',
                          color: 'rgba(232,232,242,0.5)',
                          fontSize: 11,
                          fontWeight: 500,
                          cursor: 'pointer',
                        }}
                      >
                        View in graph
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
            {isLastContradiction && (
              <p
                style={{
                  margin: '4px 0 0',
                  fontSize: 11,
                  color: colors.foregroundSubtle,
                }}
              >
                {briefing.extraContradictions} more{' '}
                {briefing.extraContradictions === 1 ? 'contradiction' : 'contradictions'}
              </p>
            )}
          </div>
        )
      })}

      {curiosity.map((hook: CuriosityHook) => (
        <button
          key={hook.id}
          type="button"
          className="btn-press"
          onClick={() => hook.ideaIds?.[0] && onOpenIdea(hook.ideaIds[0])}
          style={{
            background: 'none',
            border: 'none',
            padding: 0,
            textAlign: 'left',
            cursor: hook.ideaIds?.[0] ? 'pointer' : 'default',
            fontSize: 11,
            color: colors.accentMuted,
            lineHeight: 1.55,
          }}
        >
          {hook.text}
        </button>
      ))}
    </>
  )
}
