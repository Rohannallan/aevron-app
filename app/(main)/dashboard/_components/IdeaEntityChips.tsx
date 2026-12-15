'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'

type EntityChip = {
  id: string
  name: string
  entity_type: string
}

type Props = {
  ideaId: string
  onOpenIdea?: (ideaId: string) => void
}

export function IdeaEntityChips({ ideaId, onOpenIdea }: Props) {
  const [entities, setEntities] = useState<EntityChip[]>([])
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [related, setRelated] = useState<
    Array<{ id: string; raw_content: string }>
  >([])
  const [loadingRelated, setLoadingRelated] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const res = await fetch(`/api/ideas/${ideaId}/entities`)
        if (!res.ok) return
        const data = (await res.json()) as { entities?: EntityChip[] }
        if (!cancelled) setEntities(data.entities ?? [])
      } catch {
        // silent
      }
    })()
    return () => {
      cancelled = true
    }
  }, [ideaId])

  async function toggleEntity(entity: EntityChip) {
    if (expandedId === entity.id) {
      setExpandedId(null)
      setRelated([])
      return
    }
    setExpandedId(entity.id)
    setLoadingRelated(true)
    try {
      const res = await fetch(`/api/entities/${entity.id}/ideas`)
      if (!res.ok) {
        toast.error('Could not load entity ideas')
        return
      }
      const data = (await res.json()) as {
        ideas?: Array<{ id: string; raw_content: string }>
      }
      setRelated((data.ideas ?? []).filter((i) => i.id !== ideaId))
    } catch {
      toast.error('Could not load entity ideas')
    } finally {
      setLoadingRelated(false)
    }
  }

  if (!entities.length) return null

  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {entities.map((entity) => {
          const active = expandedId === entity.id
          return (
            <button
              key={entity.id}
              type="button"
              onClick={() => void toggleEntity(entity)}
              style={{
                height: 24,
                padding: '0 10px',
                borderRadius: 12,
                border: active
                  ? '1px solid rgba(139,92,246,0.45)'
                  : '1px solid rgba(255,255,255,0.1)',
                background: active
                  ? 'rgba(139,92,246,0.18)'
                  : 'rgba(255,255,255,0.05)',
                color: active ? '#c4b5fd' : '#94a3b8',
                fontFamily: 'Inter, sans-serif',
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              @{entity.name}
            </button>
          )
        })}
      </div>

      {expandedId ? (
        <div
          style={{
            marginTop: 10,
            padding: 10,
            borderRadius: 8,
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid rgba(255,255,255,0.06)',
          }}
        >
          {loadingRelated ? (
            <p
              style={{
                margin: 0,
                fontFamily: 'Inter, sans-serif',
                fontSize: 12,
                color: '#64748b',
              }}
            >
              Loading…
            </p>
          ) : related.length === 0 ? (
            <p
              style={{
                margin: 0,
                fontFamily: 'Inter, sans-serif',
                fontSize: 12,
                color: '#64748b',
              }}
            >
              No other captures linked to this entity yet.
            </p>
          ) : (
            <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
              {related.slice(0, 12).map((idea) => (
                <li key={idea.id} style={{ marginBottom: 6 }}>
                  <button
                    type="button"
                    onClick={() => onOpenIdea?.(idea.id)}
                    style={{
                      display: 'block',
                      width: '100%',
                      textAlign: 'left',
                      background: 'transparent',
                      border: 'none',
                      padding: '4px 0',
                      cursor: onOpenIdea ? 'pointer' : 'default',
                      fontFamily: 'Inter, sans-serif',
                      fontSize: 12,
                      color: '#cbd5e1',
                      lineHeight: 1.45,
                    }}
                  >
                    {idea.raw_content.length > 140
                      ? `${idea.raw_content.slice(0, 140)}…`
                      : idea.raw_content}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  )
}
