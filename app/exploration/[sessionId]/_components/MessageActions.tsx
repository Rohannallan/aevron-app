'use client'

import { colors } from '@/lib/design-tokens'
import type { MessageFeedback } from '@/lib/exploration/session-chat-types'
import { looksLikeCopyableArtifact } from '@/lib/exploration/copy-artifact'
import type { ReformatPlatform } from '@/lib/exploration/content-platforms'
import PlatformReformatMenu from './PlatformReformatMenu'

type Props = {
  role: 'user' | 'assistant'
  content: string
  pinned?: boolean
  feedback?: MessageFeedback
  isStreaming?: boolean
  isLastUser?: boolean
  isLastAssistant?: boolean
  onPin?: () => void
  onFeedback?: (value: MessageFeedback) => void
  onEdit?: () => void
  onRegenerate?: () => void
  onContinue?: () => void
  onSaveToGraph?: () => void
  onReformat?: (platform: ReformatPlatform) => void
}

function ActionButton({
  label,
  onClick,
  active,
}: {
  label: string
  onClick?: () => void
  active?: boolean
}) {
  if (!onClick) return null
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        padding: '3px 8px',
        borderRadius: 5,
        border: '0.5px solid rgba(255,255,255,0.1)',
        background: active ? `rgba(${colors.accentRgb}, 0.14)` : 'rgba(255,255,255,0.04)',
        color: active ? colors.accentLight : 'rgba(255,255,255,0.45)',
        fontSize: 10,
        fontFamily: 'Inter, sans-serif',
        cursor: 'pointer',
      }}
    >
      {label}
    </button>
  )
}

export default function MessageActions({
  role,
  content,
  pinned,
  feedback,
  isStreaming,
  isLastUser,
  isLastAssistant,
  onPin,
  onFeedback,
  onEdit,
  onRegenerate,
  onContinue,
  onSaveToGraph,
  onReformat,
}: Props) {
  const isDeliverable = role === 'assistant' && looksLikeCopyableArtifact(content)

  if (isStreaming) return null

  return (
    <div
      className="explorer-message-actions"
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        gap: 6,
        marginTop: 8,
        position: 'relative',
        zIndex: 1,
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    >
      <ActionButton label={pinned ? 'Unpin' : 'Pin'} onClick={onPin} active={pinned} />
      {role === 'user' && isLastUser && <ActionButton label="Edit" onClick={onEdit} />}
      {role === 'assistant' && isLastAssistant && (
        <>
          <ActionButton label="Regenerate" onClick={onRegenerate} />
          <ActionButton label="Continue" onClick={onContinue} />
        </>
      )}
      <ActionButton label="Save to graph" onClick={onSaveToGraph} />
      {isDeliverable && onReformat && <PlatformReformatMenu onSelect={onReformat} />}
      <ActionButton
        label="👍"
        onClick={() => onFeedback?.(feedback === 'up' ? null : 'up')}
        active={feedback === 'up'}
      />
      <ActionButton
        label="👎"
        onClick={() => onFeedback?.(feedback === 'down' ? null : 'down')}
        active={feedback === 'down'}
      />
    </div>
  )
}
