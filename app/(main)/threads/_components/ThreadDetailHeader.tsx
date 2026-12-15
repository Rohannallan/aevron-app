'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { accentAlpha, colors } from '@/lib/design-tokens'
import { formatCalendarDaysUntilLabel } from '@/lib/world-clock'
import { labelStyle, relativeTime, ResearchListChips, RiskBadge } from './thread-home-shared'
import ThreadWorkingQuestionEditor from './ThreadWorkingQuestionEditor'
import {
  detailHeroShell,
  MetadataChip,
  overflowMenuPanelStyle,
  PrimaryContinueButton,
} from './thread-detail-shared'

type Props = {
  workingQuestion: string | null
  workingQuestionSourceIdeaId: string | null
  workingQuestionEditedAt: string | null
  capturePositionByIdeaId: Map<string, number>
  chipCounts: {
    pending_entailed_c_count?: number
    open_subproblems_count?: number
    working_conjectures_count?: number
  }
  status: string
  atRisk: boolean
  priority: string
  declared: boolean
  targetDate: string | null
  daysUntilTarget: number | null
  lastActivityAt: string
  continueBusy: boolean
  busyAction: boolean
  canMerge: boolean
  canComplete: boolean
  onContinue: () => void
  onMerge: () => void
  onMarkDelivered: () => void
  onArchive: () => void
  onEdit: () => void
  onPriorityChange: (priority: string) => void
  onSaveWorkingQuestion: (text: string) => Promise<void>
}

function statusLabel(status: string, atRisk: boolean): string {
  if (atRisk) return 'At risk'
  if (status === 'delivered') return 'Delivered'
  if (status === 'archived') return 'Archived'
  if (status === 'quiet') return 'Quiet'
  return 'Active'
}

export default function ThreadDetailHeader({
  workingQuestion,
  workingQuestionSourceIdeaId,
  workingQuestionEditedAt,
  capturePositionByIdeaId,
  chipCounts,
  status,
  atRisk,
  priority,
  declared,
  targetDate,
  daysUntilTarget,
  lastActivityAt,
  continueBusy,
  busyAction,
  canMerge,
  canComplete,
  onContinue,
  onMerge,
  onMarkDelivered,
  onArchive,
  onEdit,
  onPriorityChange,
  onSaveWorkingQuestion,
}: Props) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    function onDocClick(e: MouseEvent) {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [menuOpen])

  const chipCountsStable = useMemo(() => chipCounts, [chipCounts])

  return (
    <header style={{ marginBottom: 0 }}>
      <div style={detailHeroShell}>
        <div
          aria-hidden
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 'inherit',
            overflow: 'hidden',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              position: 'absolute',
              right: -40,
              top: -40,
              width: 200,
              height: 200,
              borderRadius: '50%',
              background: `radial-gradient(circle, ${accentAlpha(0.12)} 0%, transparent 70%)`,
            }}
          />
        </div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            marginBottom: 16,
            position: 'relative',
          }}
        >
          <div style={labelStyle}>Research arc</div>
          <div style={{ position: 'relative', flexShrink: 0, zIndex: 2 }} ref={menuRef}>
            <button
              type="button"
              aria-label="Thread actions"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
              style={{
                width: 34,
                height: 34,
                borderRadius: 8,
                border: `1px solid ${colors.borderStrong}`,
                background: 'rgba(255,255,255,0.04)',
                color: colors.slate,
                fontFamily: 'Inter, sans-serif',
                fontSize: 16,
                lineHeight: 1,
                cursor: 'pointer',
              }}
            >
              ⋯
            </button>
            {menuOpen ? (
              <div style={overflowMenuPanelStyle} role="menu">
                {canMerge ? (
                  <OverflowItem
                    label="Merge threads"
                    onClick={() => {
                      setMenuOpen(false)
                      onMerge()
                    }}
                  />
                ) : null}
                {canComplete ? (
                  <>
                    <OverflowItem
                      label="Mark delivered"
                      onClick={() => {
                        setMenuOpen(false)
                        onMarkDelivered()
                      }}
                    />
                    <OverflowItem
                      label="Archive"
                      onClick={() => {
                        setMenuOpen(false)
                        onArchive()
                      }}
                    />
                  </>
                ) : null}
                <OverflowItem
                  label="Edit thread"
                  onClick={() => {
                    setMenuOpen(false)
                    onEdit()
                  }}
                />
              </div>
            ) : null}
          </div>
        </div>

        <div style={{ position: 'relative', marginBottom: 4 }}>
          <ThreadWorkingQuestionEditor
            variant="hero"
            workingQuestion={workingQuestion}
            sourceIdeaId={workingQuestionSourceIdeaId}
            editedAt={workingQuestionEditedAt}
            capturePositionByIdeaId={capturePositionByIdeaId}
            busy={busyAction}
            onSave={onSaveWorkingQuestion}
          />
        </div>

        <ResearchListChips counts={chipCountsStable} />

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 10,
            position: 'relative',
            marginTop: 20,
            paddingTop: 18,
            borderTop: `1px solid ${colors.borderFaint}`,
          }}
        >
          <PrimaryContinueButton busy={continueBusy} onClick={onContinue} />
          <MetadataChip label="Status">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {!atRisk ? (
                <span
                  aria-hidden
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: '#4ade80',
                    boxShadow: '0 0 6px rgba(74,222,128,0.45)',
                  }}
                />
              ) : null}
              {statusLabel(status, atRisk)}
              {atRisk ? <RiskBadge /> : null}
            </span>
          </MetadataChip>
          <MetadataChip label="Priority">
            <select
              aria-label="Thread priority"
              value={priority}
              disabled={busyAction}
              onChange={(e) => onPriorityChange(e.target.value)}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'inherit',
                font: 'inherit',
                padding: 0,
                cursor: busyAction ? 'not-allowed' : 'pointer',
              }}
            >
              <option value="high">High</option>
              <option value="normal">Normal</option>
              <option value="low">Low</option>
            </select>
          </MetadataChip>
          <MetadataChip label="Project">
            {declared
              ? targetDate
                ? daysUntilTarget != null && Number.isFinite(daysUntilTarget)
                  ? formatCalendarDaysUntilLabel(Math.round(daysUntilTarget))
                  : targetDate
                : 'Declared'
              : 'Not declared'}
          </MetadataChip>
          <MetadataChip label="Updated">{relativeTime(lastActivityAt)}</MetadataChip>
        </div>
      </div>
    </header>
  )
}

function OverflowItem({
  label,
  onClick,
}: {
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      style={{
        display: 'block',
        width: '100%',
        textAlign: 'left',
        padding: '8px 10px',
        border: 'none',
        borderRadius: 6,
        background: 'transparent',
        color: colors.bodyAlt,
        fontFamily: 'Inter, sans-serif',
        fontSize: 13,
        cursor: 'pointer',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.background = 'rgba(255,255,255,0.06)'
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = 'transparent'
      }}
    >
      {label}
    </button>
  )
}
