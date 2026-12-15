'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { motion } from 'framer-motion'
import type {
  CaptureRouteIntent,
  DecomposerCaseType,
  FileCaptureConfirmInput,
  PotentialBucket,
} from '@/lib/capture/file-capture-types'
import { ThinkingProgressIndicator } from './ThinkingProgressIndicator'
import { RouteIntentToggle } from './RouteIntentToggle'
import { colors } from '@/lib/design-tokens'

const BUCKET_ORDER: PotentialBucket[] = ['high', 'worth_developing', 'low']

const BUCKET_LABELS: Record<PotentialBucket, string> = {
  high: 'High potential',
  worth_developing: 'Worth developing',
  low: 'Low',
}

const BUCKET_STYLES: Record<PotentialBucket, { bg: string; border: string; color: string }> = {
  high: { bg: 'rgba(16,185,129,0.12)', border: 'rgba(16,185,129,0.35)', color: '#34d399' },
  worth_developing: {
    bg: 'rgba(245,158,11,0.12)',
    border: 'rgba(245,158,11,0.35)',
    color: '#fbbf24',
  },
  low: { bg: 'rgba(148,163,184,0.12)', border: 'rgba(148,163,184,0.25)', color: '#94a3b8' },
}

type ReviewItem = {
  key: string
  content: string
  decomposition_order: number
  dimension_label?: string
  potential_bucket: PotentialBucket
  routeIntent: CaptureRouteIntent
}

export type CaptureReviewPreview = {
  caseType: DecomposerCaseType
  idea_domain: string
  domain_field: string
  parentSummary?: string
  project_name?: string
  fileSections?: Array<{ fileName: string; content: string }>
  items: ReviewItem[]
  truncationNote?: string
}

export type CaptureReviewPanelProps = {
  loading?: boolean
  error?: string | null
  empty?: boolean
  preview?: CaptureReviewPreview | null
  sourceText: string
  isConfirming?: boolean
  onConfirm: (input: FileCaptureConfirmInput) => void | Promise<void>
  onCaptureSingleFallback: () => void | Promise<void>
  onCancel: () => void
}

function ScoreBadge({ bucket }: { bucket: PotentialBucket }) {
  const style = BUCKET_STYLES[bucket]
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '2px 8px',
        borderRadius: 999,
        fontFamily: 'Inter, sans-serif',
        fontSize: 10,
        fontWeight: 600,
        letterSpacing: '0.02em',
        background: style.bg,
        border: `1px solid ${style.border}`,
        color: style.color,
        whiteSpace: 'nowrap',
        flexShrink: 0,
      }}
    >
      {BUCKET_LABELS[bucket]}
    </span>
  )
}

function panelShell(children: React.ReactNode) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      style={{
        marginTop: 12,
        borderRadius: 12,
        border: '1px solid rgba(255,255,255,0.08)',
        background: 'rgba(255,255,255,0.02)',
        overflow: 'hidden',
      }}
    >
      {children}
    </motion.div>
  )
}

function IdeaCard({
  item,
  draggable,
  onDragStart,
  onDragOver,
  onDrop,
  onRemove,
  onRouteChange,
  showDragHandle,
}: {
  item: ReviewItem
  draggable?: boolean
  onDragStart?: () => void
  onDragOver?: (e: React.DragEvent) => void
  onDrop?: () => void
  onRemove?: () => void
  onRouteChange?: (intent: CaptureRouteIntent) => void
  showDragHandle?: boolean
}) {
  return (
    <div
      draggable={draggable}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      style={{
        display: 'flex',
        gap: 10,
        alignItems: 'flex-start',
        padding: '12px 14px',
        borderRadius: 10,
        background: 'rgba(255,255,255,0.03)',
        border: '1px solid rgba(255,255,255,0.07)',
      }}
    >
      {showDragHandle && (
        <span
          aria-hidden
          style={{
            color: 'rgba(255,255,255,0.25)',
            fontSize: 14,
            lineHeight: 1.6,
            cursor: draggable ? 'grab' : 'default',
            userSelect: 'none',
            flexShrink: 0,
          }}
        >
          ⋮⋮
        </span>
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            marginBottom: 6,
            flexWrap: 'wrap',
          }}
        >
          <ScoreBadge bucket={item.potential_bucket} />
          {item.dimension_label && (
            <span
              style={{
                fontFamily: 'Inter, sans-serif',
                fontSize: 10,
                color: 'rgba(255,255,255,0.35)',
              }}
            >
              {item.dimension_label}
            </span>
          )}
          {onRouteChange && (
            <div style={{ marginLeft: 'auto' }}>
              <RouteIntentToggle value={item.routeIntent} onChange={onRouteChange} />
            </div>
          )}
        </div>
        <p
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            lineHeight: 1.65,
            color: colors.foreground,
            margin: 0,
            whiteSpace: 'pre-wrap',
          }}
        >
          {item.content}
        </p>
      </div>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remove idea"
          style={{
            background: 'none',
            border: 'none',
            padding: '2px 4px',
            cursor: 'pointer',
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: 'rgba(255,255,255,0.35)',
            flexShrink: 0,
          }}
        >
          ✕
        </button>
      )}
    </div>
  )
}

function reorderWithinBucket(
  items: ReviewItem[],
  bucket: PotentialBucket,
  fromKey: string,
  toKey: string
): ReviewItem[] {
  const bucketItems = items.filter((i) => i.potential_bucket === bucket)
  const otherItems = items.filter((i) => i.potential_bucket !== bucket)
  const fromIdx = bucketItems.findIndex((i) => i.key === fromKey)
  const toIdx = bucketItems.findIndex((i) => i.key === toKey)
  if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return items

  const reordered = [...bucketItems]
  const [moved] = reordered.splice(fromIdx, 1)
  reordered.splice(toIdx, 0, moved)

  const withOrders = reordered.map((item, index) => ({
    ...item,
    decomposition_order: index + 1,
  }))

  return [...otherItems, ...withOrders].sort((a, b) => a.decomposition_order - b.decomposition_order)
}

function reindexItems(items: ReviewItem[]): ReviewItem[] {
  return items.map((item, index) => ({
    ...item,
    decomposition_order: index + 1,
  }))
}

export function CaptureReviewPanel({
  loading,
  error,
  empty,
  preview,
  sourceText,
  isConfirming,
  onConfirm,
  onCaptureSingleFallback,
  onCancel,
}: CaptureReviewPanelProps) {
  const [items, setItems] = useState<ReviewItem[]>([])
  const [parentSummary, setParentSummary] = useState('')
  const [projectName, setProjectName] = useState('')
  const [editingParent, setEditingParent] = useState(false)
  const [treatAsIndependent, setTreatAsIndependent] = useState(false)
  const [dragKey, setDragKey] = useState<string | null>(null)
  const [parentRouteIntent, setParentRouteIntent] = useState<CaptureRouteIntent>('capture')

  useEffect(() => {
    if (!preview) return
    setItems(
      preview.items.map((item, index) => ({
        key: `item-${index}-${item.decomposition_order}`,
        content: item.content,
        decomposition_order: item.decomposition_order,
        dimension_label: item.dimension_label,
        potential_bucket: item.potential_bucket,
        routeIntent: 'capture' as CaptureRouteIntent,
      }))
    )
    setParentSummary(preview.parentSummary ?? '')
    setProjectName(preview.project_name ?? '')
    setEditingParent(false)
    setTreatAsIndependent(false)
    setParentRouteIntent('capture')
  }, [preview])

  const effectiveCaseType: DecomposerCaseType = useMemo(() => {
    if (!preview) return 'single'
    if (preview.caseType === 'parent-child' && treatAsIndependent) return 'independent'
    return preview.caseType
  }, [preview, treatAsIndependent])

  const groupedItems = useMemo(() => {
    const groups: Record<PotentialBucket, ReviewItem[]> = {
      high: [],
      worth_developing: [],
      low: [],
    }
    for (const item of items) {
      groups[item.potential_bucket].push(item)
    }
    for (const bucket of BUCKET_ORDER) {
      groups[bucket].sort((a, b) => a.decomposition_order - b.decomposition_order)
    }
    return groups
  }, [items])

  const handleDropOn = useCallback(
    (targetKey: string, bucket: PotentialBucket) => {
      if (!dragKey || dragKey === targetKey) return
      setItems((prev) => reorderWithinBucket(prev, bucket, dragKey, targetKey))
      setDragKey(null)
    },
    [dragKey]
  )

  const handleConfirm = useCallback(() => {
    if (!preview || items.length === 0) return

    const payload: FileCaptureConfirmInput = {
      sourceText,
      caseType: effectiveCaseType,
      idea_domain: preview.idea_domain,
      domain_field: preview.domain_field,
      items: reindexItems(items).map((item) => ({
        content: item.content,
        decomposition_order: item.decomposition_order,
        dimension_label: item.dimension_label,
        potential_bucket: item.potential_bucket,
        routeIntent: item.routeIntent,
      })),
    }

    if (effectiveCaseType === 'parent-child') {
      payload.parentSummary = parentSummary.trim()
      payload.parentRouteIntent = parentRouteIntent
      const trimmedProjectName = projectName.trim()
      payload.projectName =
        trimmedProjectName || parentSummary.trim().slice(0, 80)
    }

    void onConfirm(payload)
  }, [
    preview,
    items,
    sourceText,
    effectiveCaseType,
    parentSummary,
    projectName,
    parentRouteIntent,
    onConfirm,
  ])

  if (loading) {
    return <ThinkingProgressIndicator label="AEVRON is analysing your file" />
  }

  if (empty) {
    return panelShell(
      <div style={{ padding: '16px 18px' }}>
        <p
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            lineHeight: 1.6,
            color: 'rgba(255,255,255,0.55)',
            margin: '0 0 12px',
          }}
        >
          Nothing worth capturing was found in this file. You can paste the content directly if
          you&apos;d like.
        </p>
        <button
          type="button"
          onClick={onCancel}
          style={{
            background: 'none',
            border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: 8,
            padding: '6px 12px',
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: 'rgba(255,255,255,0.5)',
            cursor: 'pointer',
          }}
        >
          Dismiss
        </button>
      </div>
    )
  }

  if (error) {
    return panelShell(
      <div style={{ padding: '16px 18px' }}>
        <p
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            color: 'rgba(255,100,100,0.9)',
            margin: '0 0 12px',
          }}
        >
          {error}
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => void onCaptureSingleFallback()}
            style={{
              background: colors.accent,
              border: 'none',
              borderRadius: 8,
              padding: '8px 14px',
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
              fontWeight: 600,
              color: '#fff',
              cursor: 'pointer',
            }}
          >
            Capture as single idea
          </button>
          <button
            type="button"
            onClick={onCancel}
            style={{
              background: 'none',
              border: '1px solid rgba(255,255,255,0.1)',
              borderRadius: 8,
              padding: '8px 14px',
              fontFamily: 'Inter, sans-serif',
              fontSize: 12,
              color: 'rgba(255,255,255,0.5)',
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
        </div>
      </div>
    )
  }

  if (!preview) return null

  const showParentCard =
    preview.caseType === 'parent-child' && effectiveCaseType === 'parent-child'
  const showIndependentControls = effectiveCaseType === 'independent'
  const exploreCount = items.filter((i) => i.routeIntent === 'explore').length
  const confirmLabel =
    effectiveCaseType === 'parent-child'
      ? parentRouteIntent === 'explore'
        ? 'Explore parent'
        : 'Capture ideas'
      : exploreCount > 0 && exploreCount === items.length
        ? items.length === 1
          ? 'Explore idea'
          : `Explore ${items.length} ideas`
        : exploreCount > 0
          ? `Confirm ${items.length} ideas`
          : items.length === 1
            ? 'Capture idea'
            : `Capture ${items.length} idea${items.length !== 1 ? 's' : ''}`

  return panelShell(
    <>
      {preview.truncationNote && (
        <p
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            lineHeight: 1.5,
            color: 'rgba(255,255,255,0.45)',
            margin: 0,
            padding: '12px 18px 0',
          }}
        >
          {preview.truncationNote}
        </p>
      )}
      <div
        style={{
          padding: '14px 18px 10px',
          borderBottom: '1px solid rgba(255,255,255,0.06)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <span
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 11,
            fontWeight: 600,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
            color: 'rgba(255,255,255,0.35)',
          }}
        >
          Review capture
        </span>
        <button
          type="button"
          onClick={onCancel}
          style={{
            background: 'none',
            border: 'none',
            padding: 0,
            cursor: 'pointer',
            fontFamily: 'Inter, sans-serif',
            fontSize: 11,
            color: 'rgba(255,255,255,0.35)',
          }}
        >
          Cancel
        </button>
      </div>

      <div style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {preview.fileSections && preview.fileSections.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 4 }}>
            {preview.fileSections.map((section) => (
              <div
                key={section.fileName}
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: 'rgba(255,255,255,0.02)',
                  border: '1px solid rgba(255,255,255,0.06)',
                }}
              >
                <div
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 10,
                    fontWeight: 600,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: 'rgba(255,255,255,0.35)',
                    marginBottom: 6,
                  }}
                >
                  {section.fileName}
                </div>
                <p
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 12,
                    lineHeight: 1.55,
                    color: 'rgba(255,255,255,0.45)',
                    margin: 0,
                    whiteSpace: 'pre-wrap',
                    maxHeight: 120,
                    overflow: 'hidden',
                  }}
                >
                  {section.content.length > 400
                    ? `${section.content.slice(0, 400)}…`
                    : section.content}
                </p>
              </div>
            ))}
          </div>
        )}
        {showParentCard && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <span
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 10,
                  fontWeight: 600,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  color: 'rgba(255,255,255,0.35)',
                  flexShrink: 0,
                }}
              >
                Project name
              </span>
              <input
                type="text"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="Name this project"
                style={{
                  flex: 1,
                  minWidth: 0,
                  background: 'rgba(255,255,255,0.04)',
                  border: '1px solid rgba(255,255,255,0.1)',
                  borderRadius: 8,
                  padding: '8px 10px',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 13,
                  color: colors.foreground,
                  outline: 'none',
                }}
              />
            </div>
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 10,
                background: `rgba(${colors.accentRgb}, 0.08)`,
                border: `1px solid rgba(${colors.accentRgb}, 0.22)`,
              }}
            >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                marginBottom: 8,
              }}
            >
              <span
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 10,
                  fontWeight: 600,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  color: colors.accentLight,
                }}
              >
                Parent summary
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <RouteIntentToggle value={parentRouteIntent} onChange={setParentRouteIntent} />
                <button
                  type="button"
                  onClick={() => setEditingParent((v) => !v)}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    cursor: 'pointer',
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 11,
                    color: 'rgba(255,255,255,0.4)',
                  }}
                >
                  {editingParent ? 'Done' : 'Edit'}
                </button>
              </div>
            </div>
            {editingParent ? (
              <textarea
                value={parentSummary}
                onChange={(e) => setParentSummary(e.target.value)}
                rows={3}
                style={{
                  width: '100%',
                  background: 'rgba(0,0,0,0.2)',
                  border: '1px solid rgba(255,255,255,0.1)',
                  borderRadius: 8,
                  padding: '8px 10px',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 13,
                  lineHeight: 1.6,
                  color: colors.foreground,
                  resize: 'vertical',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
            ) : (
              <p
                onClick={() => setEditingParent(true)}
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 13,
                  lineHeight: 1.65,
                  color: colors.foreground,
                  margin: 0,
                  cursor: 'text',
                }}
              >
                {parentSummary || 'Click to add a parent summary'}
              </p>
            )}
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                marginTop: 10,
                cursor: 'pointer',
                fontFamily: 'Inter, sans-serif',
                fontSize: 11,
                color: 'rgba(255,255,255,0.45)',
              }}
            >
              <input
                type="checkbox"
                checked={treatAsIndependent}
                onChange={(e) => setTreatAsIndependent(e.target.checked)}
              />
              Treat as independent ideas
            </label>
            </div>
          </div>
        )}

        {effectiveCaseType === 'single' && items[0] && (
          <IdeaCard
            item={items[0]}
            onRouteChange={(intent) =>
              setItems((prev) =>
                prev.map((row) =>
                  row.key === items[0].key ? { ...row, routeIntent: intent } : row
                )
              )
            }
          />
        )}

        {(effectiveCaseType === 'parent-child' || effectiveCaseType === 'independent') &&
          BUCKET_ORDER.map((bucket) => {
            const bucketItems = groupedItems[bucket]
            if (bucketItems.length === 0) return null
            return (
              <div key={bucket} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {bucketItems.map((item) => (
                  <IdeaCard
                    key={item.key}
                    item={item}
                    draggable
                    showDragHandle
                    onDragStart={() => setDragKey(item.key)}
                    onDragOver={(e) => {
                      e.preventDefault()
                    }}
                    onDrop={() => handleDropOn(item.key, bucket)}
                    onRouteChange={
                      effectiveCaseType === 'independent'
                        ? (intent) =>
                            setItems((prev) =>
                              prev.map((row) =>
                                row.key === item.key ? { ...row, routeIntent: intent } : row
                              )
                            )
                        : undefined
                    }
                    onRemove={
                      showIndependentControls
                        ? () =>
                            setItems((prev) =>
                              reindexItems(prev.filter((row) => row.key !== item.key))
                            )
                        : undefined
                    }
                  />
                ))}
              </div>
            )
          })}

        <button
          type="button"
          onClick={handleConfirm}
          disabled={isConfirming || items.length === 0}
          style={{
            marginTop: 4,
            alignSelf: 'flex-end',
            background: colors.accent,
            border: 'none',
            borderRadius: 10,
            padding: '10px 18px',
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            fontWeight: 600,
            color: '#fff',
            cursor: isConfirming || items.length === 0 ? 'not-allowed' : 'pointer',
            opacity: isConfirming || items.length === 0 ? 0.5 : 1,
            boxShadow: !isConfirming ? `0 0 16px rgba(${colors.accentRgb}, 0.35)` : 'none',
          }}
        >
          {isConfirming ? 'Capturing…' : confirmLabel}
        </button>
      </div>
    </>
  )
}

export default CaptureReviewPanel
