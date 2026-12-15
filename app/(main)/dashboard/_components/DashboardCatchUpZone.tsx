'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AnimatePresence, motion } from 'framer-motion'
import { accentAlpha, colors, dashboard, radii } from '@/lib/design-tokens'
import type { DashboardBriefing } from '@/lib/dashboard/build-dashboard-briefing'
import type { DashboardQuestion as DashboardQuestionResult } from '@/lib/dashboard/pick-dashboard-question'
import DashboardQuestion from './DashboardQuestion'
import {
  actionLabel,
  briefingHasExpandable,
  BriefingExpandedStack,
  expandAnimation,
  hasBriefingActivity,
  runBriefingAction,
} from './DashboardSinceLastVisit'

type Props = {
  briefing: DashboardBriefing
  developedCount: number
  connectionsFound: number
  displayName?: string | null
  onOpenIdea: (ideaId: string) => void
  question: DashboardQuestionResult | null
  onQuestionResolved?: (keys: string[]) => void
}

/**
 * Collapsed summary: visit-window developed/connections, weekly open tensions
 * (same count as the expanded momentum line), plus a mandatory question signal.
 */
export function catchUpSummary(
  developedCount: number,
  connectionsFound: number,
  weeklyTensions: number,
  hasQuestion: boolean,
  fallbackHeadline: string | undefined,
  leadClaim?: string | null
): string {
  const claim = leadClaim?.trim()
  if (claim) return claim
  const parts: string[] = []
  if (developedCount > 0) {
    parts.push(
      `${developedCount} ${developedCount === 1 ? 'idea' : 'ideas'} developed`
    )
  }
  if (connectionsFound > 0) {
    parts.push(
      `${connectionsFound} ${connectionsFound === 1 ? 'link' : 'links'} on the map`
    )
  }
  if (weeklyTensions > 0) {
    parts.push(
      `${weeklyTensions} ${weeklyTensions === 1 ? 'tension' : 'tensions'} open`
    )
  }
  if (hasQuestion) {
    parts.push('A thought to keep or kill.')
  }
  if (parts.length > 0) return parts.join(' · ')
  return fallbackHeadline ?? ''
}

export default function DashboardCatchUpZone({
  briefing,
  developedCount,
  connectionsFound,
  displayName,
  onOpenIdea,
  question,
  onQuestionResolved,
}: Props) {
  const router = useRouter()
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    if (!expanded) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setExpanded(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [expanded])

  const hasActivity = hasBriefingActivity(briefing, developedCount, connectionsFound)
  const hasQuestion = question != null
  if (!hasActivity && !hasQuestion) return null

  const { items, momentum } = briefing
  const topItem = items[0]
  const leadClaim = items.find(i => i.leadsCatchUp)?.headline ?? null
  const summary = catchUpSummary(
    developedCount,
    connectionsFound,
    momentum.contradictions,
    hasQuestion,
    topItem?.headline,
    leadClaim
  )
  const hasExpandable = briefingHasExpandable(briefing) || hasQuestion

  return (
    <motion.section
      className="brain-banner"
      style={{
        fontFamily: dashboard.fontFamily,
        background: 'rgba(15, 12, 35, 0.55)',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        border: '1px solid rgba(255,255,255,0.06)',
        borderTop: '1px solid rgba(255,255,255,0.10)',
        boxShadow:
          '0 0 0 1px rgba(255,255,255,0.03), inset 0 1px 0 rgba(255,255,255,0.06), 0 8px 32px rgba(0,0,0,0.4), 0 0 80px rgba(110,70,255,0.08)',
        borderRadius: radii.lg,
        padding: '20px 22px',
        display: 'flex',
        flexDirection: 'column',
        gap: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        {hasExpandable && (
          <button
            type="button"
            className="btn-press"
            onClick={() => setExpanded(e => !e)}
            aria-expanded={expanded}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              padding: 0,
              width: 44,
              height: 44,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 14,
              color: 'rgba(232, 232, 242, 0.5)',
              flexShrink: 0,
              marginLeft: -12,
              marginTop: -12,
              marginBottom: -12,
            }}
          >
            {expanded ? '▾' : '▸'}
          </button>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <p
            style={{
              margin: 0,
              fontSize: 10,
              fontWeight: 600,
              letterSpacing: '0.12em',
              textTransform: 'uppercase',
              color: accentAlpha(0.75),
            }}
          >
            {displayName
              ? `Since you were last here, ${displayName}`
              : 'Since you were last here'}
          </p>
          <p
            style={{
              margin: '6px 0 0',
              fontSize: 13,
              color: colors.foregroundMuted,
              lineHeight: 1.5,
            }}
          >
            {summary}
          </p>
        </div>
        {topItem?.action && !expanded && (
          <button
            type="button"
            className="btn-press"
            onClick={() => void runBriefingAction(topItem.action!, onOpenIdea, router)}
            style={{
              flexShrink: 0,
              padding: '5px 12px',
              borderRadius: radii.full,
              border: `1px solid ${accentAlpha(0.28)}`,
              background: accentAlpha(0.1),
              color: colors.accentLight,
              fontSize: 11,
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            {actionLabel(topItem, topItem.action)}
          </button>
        )}
      </div>

      <AnimatePresence>
        {expanded && (
          <motion.div
            key="since-last-expand"
            {...expandAnimation}
            style={{ overflow: 'hidden' }}
          >
            <div
              style={{
                marginTop: 8,
                paddingTop: 8,
                borderTop: '1px solid rgba(255, 255, 255, 0.06)',
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              {hasActivity && (
                <BriefingExpandedStack
                  briefing={briefing}
                  onOpenIdea={onOpenIdea}
                />
              )}
              {hasQuestion && (
                <DashboardQuestion
                  question={question}
                  embedded
                  onResolved={onQuestionResolved}
                />
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  )
}
