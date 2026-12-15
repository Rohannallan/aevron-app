'use client'

import { colors, exploration, mind, radii } from '@/lib/design-tokens'
import {
  humanizeThinkerReference,
  type ExplorationProjectCard,
} from '@/lib/exploration/projects'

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

function ProjectCard({
  project,
  loading,
  displayName,
  onContinue,
}: {
  project: ExplorationProjectCard
  loading: boolean
  displayName?: string | null
  onContinue: () => void
}) {
  const statusLabel =
    project.status === 'active'
      ? 'Active'
      : project.status === 'dormant'
        ? 'Dormant'
        : 'Resolved'

  const title = humanizeThinkerReference(project.title, displayName)
  const body = humanizeThinkerReference(
    project.summary?.trim() || project.thesis || '',
    displayName
  )

  return (
    <div
      style={{
        ...mind.floatGlass,
        borderRadius: radii.lg,
        flexShrink: 0,
        width: 300,
        padding: '18px 20px',
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        borderLeft: `2px solid ${mind.glow(project.status === 'active' ? 0.4 : 0.18)}`,
        transition: 'transform 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.transform = 'translateY(-3px)'
        e.currentTarget.style.boxShadow =
          '0 16px 44px rgba(0,0,0,0.52), inset 0 1px 0 rgba(255,255,255,0.09)'
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.transform = 'translateY(0)'
        e.currentTarget.style.boxShadow = mind.floatGlass.boxShadow as string
      }}
    >
      <p
        style={{
          fontSize: 15,
          fontWeight: 500,
          color: colors.foreground,
          margin: 0,
          lineHeight: 1.45,
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        }}
      >
        {title}
      </p>

      {body && (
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
          {body}
        </p>
      )}

      <div
        style={{
          fontSize: 11,
          color: colors.foregroundSubtle,
          display: 'flex',
          gap: 8,
          flexWrap: 'wrap',
          alignItems: 'center',
        }}
      >
        <span>{statusLabel}</span>
        {project.open_questions.length > 0 && (
          <span>
            {project.open_questions.length} open question
            {project.open_questions.length === 1 ? '' : 's'}
          </span>
        )}
        {project.sessionCount > 0 && (
          <span>
            {project.sessionCount} session{project.sessionCount === 1 ? '' : 's'}
          </span>
        )}
        <span>{timeAgo(project.last_activity_at)}</span>
      </div>

      <div style={{ marginTop: 'auto', paddingTop: 4 }}>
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
          {loading ? '· · ·' : project.activeSessionId ? 'Continue' : 'Pick up'}
        </button>
      </div>
    </div>
  )
}

type Props = {
  projects: ExplorationProjectCard[]
  loadingId: string | null
  displayName?: string | null
  onContinue: (project: ExplorationProjectCard) => void
}

export default function ProjectsHome({
  projects,
  loadingId,
  displayName,
  onContinue,
}: Props) {
  if (!projects.length) return null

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
          Your projects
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

      <div
        style={{
          display: 'flex',
          gap: 14,
          overflowX: 'auto',
          paddingBottom: 8,
          scrollbarWidth: 'none',
        }}
      >
        {projects.map((project) => (
          <ProjectCard
            key={project.id}
            project={project}
            loading={loadingId === project.id}
            displayName={displayName}
            onContinue={() => onContinue(project)}
          />
        ))}
      </div>
    </div>
  )
}
