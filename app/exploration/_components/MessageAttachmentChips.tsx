'use client'

import { useState } from 'react'
import { colors, mind } from '@/lib/design-tokens'
import {
  attachmentPreviewSrc,
  isImageAttachment,
  type AttachmentReceipt,
} from '@/lib/exploration/session-attachments'
import AttachmentLightbox from './AttachmentLightbox'

type Props = {
  items: AttachmentReceipt[]
  align?: 'start' | 'end'
  onRemove?: (index: number) => void
}

export default function MessageAttachmentChips({ items, align = 'start', onRemove }: Props) {
  const [openIndex, setOpenIndex] = useState<number | null>(null)
  if (!items.length) return null

  const openItem = openIndex != null ? items[openIndex] : null
  const openSrc = openItem ? attachmentPreviewSrc(openItem) : undefined

  return (
    <>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 8,
          justifyContent: align === 'end' ? 'flex-end' : 'flex-start',
          marginBottom: 8,
        }}
      >
        {items.map((item, index) => {
          const preview = attachmentPreviewSrc(item)
          const image = isImageAttachment(item) && preview
          return (
            <span
              key={`${item.name}-${index}`}
              style={{
                display: 'inline-flex',
                flexDirection: image ? 'column' : 'row',
                alignItems: image ? 'stretch' : 'center',
                gap: 6,
                maxWidth: image ? 168 : '100%',
                padding: image ? 4 : '4px 8px',
                borderRadius: image ? 10 : 999,
                border: '1px solid rgba(255,255,255,0.12)',
                background: 'rgba(255,255,255,0.05)',
                fontFamily: 'Inter, sans-serif',
                fontSize: 11,
                color: colors.foregroundMuted,
              }}
            >
              <button
                type="button"
                onClick={() => setOpenIndex(index)}
                aria-label={`Open ${item.name}`}
                style={{
                  display: 'flex',
                  flexDirection: image ? 'column' : 'row',
                  alignItems: image ? 'stretch' : 'center',
                  gap: 6,
                  minWidth: 0,
                  padding: 0,
                  border: 'none',
                  background: 'transparent',
                  color: 'inherit',
                  cursor: preview ? 'zoom-in' : 'pointer',
                  font: 'inherit',
                  textAlign: 'left',
                }}
              >
                {image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={preview}
                    alt=""
                    style={{
                      width: 160,
                      height: 120,
                      objectFit: 'cover',
                      borderRadius: 8,
                      display: 'block',
                    }}
                  />
                ) : null}
                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    padding: image ? '0 4px 2px' : 0,
                  }}
                >
                  {item.name}
                </span>
              </button>
              {onRemove ? (
                <button
                  type="button"
                  aria-label={`Remove ${item.name}`}
                  onClick={() => onRemove(index)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    color: mind.grey,
                    cursor: 'pointer',
                    padding: image ? '0 4px 4px' : 0,
                    fontSize: 12,
                    flexShrink: 0,
                    alignSelf: image ? 'flex-end' : 'center',
                  }}
                >
                  ×
                </button>
              ) : null}
            </span>
          )
        })}
      </div>
      {openItem ? (
        <AttachmentLightbox src={openSrc} name={openItem.name} onClose={() => setOpenIndex(null)} />
      ) : null}
    </>
  )
}
