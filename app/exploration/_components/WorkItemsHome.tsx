'use client'

import { useRouter } from 'next/navigation'
import { colors, exploration, mind, radii } from '@/lib/design-tokens'
import { explorerCopy } from '@/lib/exploration/explorer-vocabulary'
import type {
  ExplorationWorkItem,
  ExplorationWorkSections,
} from '@/lib/exploration/work-items'

function timeAgo(date: string): string {
  const diff = Date.now() - new Date(date).getTime()
  const hours = Math.floor(diff / 3600000)
  const days = Math.floor(diff / 86400000)
  if (days > 0) return `${days}d ago`
  if (hours > 0) return `${hours}h ago`
  return 'Just now'
}

const compactAccentButton: React.CSSProperties = {
  padding: '6px 14px',
  borderRadius: radii.full,
  border: `1px solid rgba(${colors.accentRgb}, 0.3)`,
  background: `rgba(${colors.accentRgb}, 0.1)`,
  color: colors.accentLight,
  fontSize: 12,
  fontFamily: exploration.fontFamily,
  fontWeight: 500,
  cursor: 'pointer',
  transition: 'all 0.2s ease',
  letterSpacing: '0.01em',
}

const ghostButton: React.CSSProperties = {
  padding: '6px 14px',
  borderRadius: radii.full,
  border: '1px solid rgba(255,255,255,0.08)',
  background: 'rgba(255,255,255,0.03)',
  color: 'rgba(255,255,255,0.35)',
  fontSize: 12,
  fontFamily: exploration.fontFamily,
  fontWeight: 400,
  cursor: 'pointer',
  transition: 'all 0.2s ease',
  letterSpacing: '0.01em',
}

function WorkCard({
  item,
  actionLabel,
  loading,
  onContinue,
  onRead,
}: {
  item: ExplorationWorkItem
  actionLabel: string
  loading: boolean
  onContinue: () => void
  onRead: () => void
}) {
  const statusLabel =
    item.status === 'in_progress'
      ? 'In progress'
      : item.status === 'paused'
        ? 'Paused'
        : 'Ready to continue'

  return (
    <div
      style={{
        ...mind.floatGlass,
        borderRadius: radii.lg,
        flexShrink: 0,
        width: 280,
        padding: '16px 18px',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        borderLeft: `2px solid ${mind.glow(item.status === 'in_progress' ? 0.35 : 0.15)}`,
        transition: 'transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.transform = 'translateY(-3px)'
        e.currentTarget.style.boxShadow =
          '0 16px 44px rgba(0,0,0,0.52), inset 0 1px 0 rgba(255,255,255,0.09)'
        e.currentTarget.style.borderColor = mind.glow(0.28)
        e.currentTarget.style.borderLeft = `2px solid ${mind.glow(0.5)}`
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.transform = 'translateY(0)'
        e.currentTarget.style.boxShadow = mind.floatGlass.boxShadow as string
        e.currentTarget.style.borderColor = mind.floatGlass.border as string
        e.currentTarget.style.borderLeft = `2px solid ${mind.glow(
          item.status === 'in_progress' ? 0.35 : 0.15
        )}`
      }}
    >
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {item.platformLabel && (
          <span
            style={{
              fontSize: 9,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: colors.accentLight,
              border: `0.5px solid rgba(${colors.accentRgb}, 0.28)`,
              borderRadius: radii.full,
              padding: '2px 8px',
              background: `rgba(${colors.accentRgb}, 0.08)`,
            }}
          >
            {item.platformLabel}
          </span>
        )}
        {item.kind === 'draft' && (
          <span
            style={{
              fontSize: 9,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: colors.foregroundSubtle,
            }}
          >
            Draft
          </span>
        )}
      </div>

      <p
        style={{
          fontSize: 14,
          fontWeight: 500,
          color: colors.foreground,
          margin: 0,
          lineHeight: 1.5,
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        }}
      >
        {item.title}
      </p>

      {item.preview && (
        <p
          style={{
            fontSize: 12,
            color: colors.foregroundMuted,
            margin: 0,
            lineHeight: 1.55,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {item.preview}
        </p>
      )}

      <div
        style={{
          fontSize: 11,
          color: colors.foregroundSubtle,
          display: 'flex',
          gap: 8,
          alignItems: 'center',
          flexWrap: 'wrap',
          marginTop: 2,
        }}
      >
        {item.status === 'in_progress' ? (
          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <span
              style={{
                width: 5,
                height: 5,
                borderRadius: '50%',
                background: `rgba(${colors.accentRgb}, 0.7)`,
                boxShadow: `0 0 6px rgba(${colors.accentRgb}, 0.4)`,
                display: 'inline-block',
              }}
            />
            {statusLabel}
          </span>
        ) : (
          <span>{statusLabel}</span>
        )}
        {item.exchangeCount > 0 && (
          <span>
            {item.exchangeCount} exchange{item.exchangeCount === 1 ? '' : 's'}
          </span>
        )}
        <span>{timeAgo(item.lastActivityAt)}</span>
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
        <button
          type="button"
          disabled={loading}
          onClick={onContinue}
          style={{
            ...compactAccentButton,
            cursor: loading ? 'default' : 'pointer',
            opacity: loading ? 0.6 : 1,
          }}
        >
          {loading ? '· · ·' : actionLabel}
        </button>
        <button type="button" onClick={onRead} style={ghostButton}>
          {item.kind === 'draft' ? 'Open draft' : explorerCopy.readThread}
        </button>
      </div>
    </div>
  )
}

function WorkSection({
  label,
  items,
  actionLabel,
  loadingId,
  onContinue,
  onRead,
}: {
  label: string
  items: ExplorationWorkItem[]
  actionLabel: string
  loadingId: string | null
  onContinue: (item: ExplorationWorkItem) => void
  onRead: (sessionId: string) => void
}) {
  if (!items.length) return null

  return (
    <div style={{ marginBottom: 40 }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 20 }}>
        <p style={{ ...mind.label, margin: 0 }}>{label}</p>
        <div
          style={{
            height: 0.5,
            background: 'rgba(255,255,255,0.06)',
            flex: 1,
            marginLeft: 16,
          }}
        />
      </div>
      <div
        style={{
          display: 'flex',
          gap: 14,
          overflowX: 'auto',
          paddingBottom: 8,
          scrollbarWidth: 'none',
        }}
      >
        {items.map((item) => (
          <WorkCard
            key={item.id}
            item={item}
            actionLabel={actionLabel}
            loading={loadingId === item.id}
            onContinue={() => onContinue(item)}
            onRead={() => onRead(item.sessionId)}
          />
        ))}
      </div>
    </div>
  )
}

type Props = {
  sections: ExplorationWorkSections
  loadingId: string | null
  onContinue: (item: ExplorationWorkItem) => void
}

export default function WorkItemsHome({ sections, loadingId, onContinue }: Props) {
  const router = useRouter()
  const hasItems =
    sections.inProgress.length > 0 ||
    sections.paused.length > 0 ||
    sections.ready.length > 0

  if (!hasItems) return null

  return (
    <div style={{ marginBottom: 56 }}>
      <div style={{ display: 'flex', alignItems: 'center', marginBottom: 28 }}>
        <p
          style={{
            ...mind.label,
            margin: 0,
            fontSize: 11,
            letterSpacing: '0.12em',
          }}
        >
          Your work
        </p>
        <div
          style={{
            height: 0.5,
            background: 'rgba(255,255,255,0.06)',
            flex: 1,
            marginLeft: 16,
          }}
        />
      </div>

      <WorkSection
        label="In progress"
        items={sections.inProgress}
        actionLabel="Continue"
        loadingId={loadingId}
        onContinue={onContinue}
        onRead={(sessionId) => router.push(`/exploration/${sessionId}`)}
      />
      <WorkSection
        label="Paused"
        items={sections.paused}
        actionLabel="Continue"
        loadingId={loadingId}
        onContinue={onContinue}
        onRead={(sessionId) => router.push(`/exploration/${sessionId}`)}
      />
      <WorkSection
        label="Ready to continue"
        items={sections.ready}
        actionLabel="Continue from here"
        loadingId={loadingId}
        onContinue={onContinue}
        onRead={(sessionId) => router.push(`/exploration/${sessionId}/transcript`)}
      />
    </div>
  )
}
