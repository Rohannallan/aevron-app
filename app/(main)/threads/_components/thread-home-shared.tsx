import type { CSSProperties } from 'react'
import { colors } from '@/lib/design-tokens'
import { stripAtMarkersFromContent } from '@/lib/entities/mention-text'
import type { CaptureRole } from '@/lib/threads/types'

export type AvailableIdea = {
  id: string
  raw_content: string
  created_at: string
  is_parent: boolean
  is_child: boolean
  parent_idea_id: string | null
}

export const labelStyle: CSSProperties = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
  fontSize: 11,
  letterSpacing: '0.14em',
  textTransform: 'uppercase',
  color: `rgba(${colors.accentRgb}, 0.45)`,
}

export function relativeTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(ms / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 48) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

export function truncate(text: string, max = 120): string {
  const t = stripAtMarkersFromContent(text).trim()
  if (t.length <= max) return t
  return `${t.slice(0, max)}…`
}

/** Reuses contradiction-chip mono language already on this surface. */
export function RiskBadge() {
  return (
    <span
      style={{
        fontFamily: 'ui-monospace, Menlo, monospace',
        fontSize: 10,
        letterSpacing: '0.08em',
        color: 'rgba(248,113,113,0.85)',
        border: '1px solid rgba(248,113,113,0.28)',
        background: 'rgba(248,113,113,0.06)',
        borderRadius: 4,
        padding: '3px 7px',
        whiteSpace: 'nowrap',
      }}
    >
      AT RISK
    </span>
  )
}

const CAPTURE_ROLE_LABELS: Record<CaptureRole, string> = {
  support: 'Support',
  test: 'Test',
  literature: 'Literature',
  fragment: 'Fragment',
  restates: 'Restates',
}

export function captureRoleLabel(role: CaptureRole): string {
  return CAPTURE_ROLE_LABELS[role]
}

export function CaptureRoleChip({ role }: { role: CaptureRole }) {
  return (
    <span
      style={{
        fontFamily: 'ui-monospace, Menlo, monospace',
        fontSize: 10,
        letterSpacing: '0.08em',
        color: colors.slateMuted,
        border: `1px solid ${colors.border}`,
        background: 'transparent',
        borderRadius: 4,
        padding: '3px 7px',
        whiteSpace: 'nowrap',
        textTransform: 'uppercase',
      }}
    >
      {CAPTURE_ROLE_LABELS[role]}
    </span>
  )
}

export function NoveltyChip({
  novelty,
}: {
  novelty: 'novel' | 'reinforcing' | 'redundant'
}) {
  const label =
    novelty === 'novel'
      ? 'Novel'
      : novelty === 'reinforcing'
        ? 'Reinforcing'
        : 'Redundant'
  return (
    <span
      style={{
        fontFamily: 'ui-monospace, Menlo, monospace',
        fontSize: 10,
        letterSpacing: '0.08em',
        color: colors.slateMuted,
        border: `1px solid ${colors.border}`,
        background: 'transparent',
        borderRadius: 4,
        padding: '3px 7px',
        whiteSpace: 'nowrap',
        textTransform: 'uppercase',
      }}
    >
      {label}
    </span>
  )
}

export function StatusChip({
  label,
  tone,
}: {
  label: string
  tone: 'accent' | 'muted'
}) {
  return (
    <span
      style={{
        fontFamily: 'ui-monospace, Menlo, monospace',
        fontSize: 10,
        letterSpacing: '0.08em',
        color: tone === 'accent' ? colors.accentMuted : colors.slateMuted,
        border:
          tone === 'accent'
            ? `1px solid rgba(${colors.accentRgb}, 0.35)`
            : `1px solid ${colors.border}`,
        background:
          tone === 'accent' ? `rgba(${colors.accentRgb}, 0.1)` : 'transparent',
        borderRadius: 4,
        padding: '3px 7px',
        whiteSpace: 'nowrap',
      }}
    >
      {label}
    </span>
  )
}

type ResearchListChipCounts = {
  pending_entailed_c_count?: number
  open_subproblems_count?: number
  working_conjectures_count?: number
}

export function ResearchListChips({ counts }: { counts: ResearchListChipCounts }) {
  const pending = counts.pending_entailed_c_count ?? 0
  const subproblems = counts.open_subproblems_count ?? 0
  const conjectures = counts.working_conjectures_count ?? 0
  if (pending === 0 && subproblems === 0 && conjectures === 0) return null

  const chips: string[] = []
  if (pending > 0) {
    chips.push(`${pending} proposed`)
  }
  if (subproblems > 0) {
    chips.push(`${subproblems} subproblem${subproblems === 1 ? '' : 's'}`)
  }
  if (conjectures > 0) {
    chips.push(`${conjectures} conjecture${conjectures === 1 ? '' : 's'}`)
  }

  return (
    <div
      style={{
        marginTop: 12,
        display: 'flex',
        flexWrap: 'wrap',
        gap: 8,
        position: 'relative',
      }}
    >
      {chips.map((label) => (
        <StatusChip key={label} label={label.toUpperCase()} tone="accent" />
      ))}
    </div>
  )
}
