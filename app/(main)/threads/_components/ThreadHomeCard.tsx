'use client'

import { motion } from 'framer-motion'
import { accentAlpha, colors, radii } from '@/lib/design-tokens'
import type { ThreadListItem } from '@/lib/threads/types'
import { formatCalendarDaysUntilLabel } from '@/lib/world-clock'
import {
  labelStyle,
  relativeTime,
  ResearchListChips,
  RiskBadge,
  StatusChip,
  truncate,
} from './thread-home-shared'

export type ThreadHomeCardTimelineItem = {
  idea_id: string
  content: string
}

type Props = {
  thread: ThreadListItem
  timeline: ThreadHomeCardTimelineItem[]
  index: number
  onOpen: (id: string) => void
  walkthroughTarget?: boolean
  researchModelEnabled?: boolean
}

export default function ThreadHomeCard({
  thread: t,
  timeline,
  index,
  onOpen,
  walkthroughTarget = false,
  researchModelEnabled = false,
}: Props) {
  const thoughtPreview = [...timeline].reverse().slice(0, 4)

  return (
    <motion.button
      type="button"
      data-walkthrough={walkthroughTarget ? 'developed-idea' : undefined}
      onClick={() => onOpen(t.id)}
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.04, duration: 0.35 }}
      style={{
        textAlign: 'left',
        padding: '28px 30px',
        borderRadius: radii.sheet,
        border: '1px solid rgba(255,255,255,0.08)',
        background: 'rgba(16, 14, 28, 0.55)',
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        boxShadow: '0 12px 40px rgba(0,0,0,0.28)',
        cursor: 'pointer',
        color: colors.foreground,
        position: 'relative',
        overflow: 'hidden',
        width: '100%',
      }}
    >
      <div
        aria-hidden
        style={{
          position: 'absolute',
          right: -40,
          top: -40,
          width: 200,
          height: 200,
          borderRadius: '50%',
          background: `radial-gradient(circle, ${accentAlpha(0.12)} 0%, transparent 70%)`,
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 20,
          fontWeight: 600,
          letterSpacing: '-0.02em',
          marginBottom: 14,
          position: 'relative',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <span>{t.title}</span>
        {t.at_risk && <RiskBadge />}
        {t.priority === 'high' && <StatusChip label="HIGH" tone="accent" />}
        {t.declared && <StatusChip label="PROJECT" tone="muted" />}
        {t.target_date && (
          <StatusChip
            label={
              t.days_until_target != null && Number.isFinite(t.days_until_target)
                ? formatCalendarDaysUntilLabel(Math.round(t.days_until_target)).toUpperCase()
                : t.target_date
            }
            tone={
              t.days_until_target != null && t.days_until_target < 0
                ? 'accent'
                : 'muted'
            }
          />
        )}
      </div>

      <div style={{ ...labelStyle, marginBottom: 8, position: 'relative' }}>
        {researchModelEnabled ? 'Working question' : 'Live claim'}
      </div>
      <p
        style={{
          margin: 0,
          fontFamily: 'Inter, sans-serif',
          fontSize: 15,
          lineHeight: 1.55,
          color: colors.foregroundMuted,
          position: 'relative',
        }}
      >
        {researchModelEnabled
          ? (t.working_question ??
            t.live_question ??
            'Awaiting captures — confirm thoughts to shape your working question.')
          : (t.live_question ??
            'Awaiting first synthesis — confirm captures to shape this arc.')}
      </p>

      {researchModelEnabled ? (
        <ResearchListChips
          counts={{
            pending_entailed_c_count: t.pending_entailed_c_count,
            open_subproblems_count: t.open_subproblems_count,
            working_conjectures_count: t.working_conjectures_count,
          }}
        />
      ) : null}

      <div
        style={{
          ...labelStyle,
          marginTop: 20,
          marginBottom: 10,
          position: 'relative',
        }}
      >
        Thoughts
      </div>
      {thoughtPreview.length === 0 ? (
        <p
          style={{
            margin: 0,
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            color: colors.slateMuted,
            position: 'relative',
          }}
        >
          No captures yet.
        </p>
      ) : (
        <ul
          style={{
            margin: 0,
            padding: 0,
            listStyle: 'none',
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          {thoughtPreview.map((item) => (
            <li
              key={item.idea_id}
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
                lineHeight: 1.45,
                color: colors.bodyAlt,
                paddingLeft: 12,
                borderLeft: `2px solid ${accentAlpha(0.3)}`,
              }}
            >
              {truncate(item.content, 140)}
            </li>
          ))}
          {timeline.length > thoughtPreview.length && (
            <li
              style={{
                fontSize: 12,
                color: colors.slateMuted,
                fontFamily: 'Inter, sans-serif',
              }}
            >
              +{timeline.length - thoughtPreview.length} more
            </li>
          )}
        </ul>
      )}

      <div
        style={{
          marginTop: 18,
          display: 'flex',
          gap: 14,
          fontSize: 12,
          color: colors.slateMuted,
          fontFamily: 'Inter, sans-serif',
          position: 'relative',
        }}
      >
        <span>{t.capture_count} captures</span>
        <span>{relativeTime(t.last_activity_at)}</span>
      </div>
    </motion.button>
  )
}
