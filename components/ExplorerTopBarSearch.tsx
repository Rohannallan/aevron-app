'use client'

import { useState, useRef, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { AnimatePresence, motion } from 'framer-motion'
import { SearchIcon } from '@/app/(main)/dashboard/_components/Icons'
import { springs } from '@/lib/animation-config'
import { colors, mind, radii } from '@/lib/design-tokens'
import { explorerCopy } from '@/lib/exploration/explorer-vocabulary'

type SessionResult = {
  id: string
  entry_angle: string
  session_summary: string | null
  turn_count: number
  started_at: string
  status: string
}

export default function ExplorerTopBarSearch() {
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SessionResult[]>([])
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [isFocused, setIsFocused] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)

  const typing = Boolean(query.trim())
  const active = isFocused || typing

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)
    if (query.length < 2) {
      setResults([])
      setLoading(false)
      return
    }

    debounceRef.current = setTimeout(async () => {
      setLoading(true)
      try {
        const res = await fetch(`/api/exploration/search?q=${encodeURIComponent(query)}`)
        if (!res.ok) return
        const json = (await res.json()) as { results: SessionResult[] }
        setResults(json.results ?? [])
      } catch {
        // fail silently
      } finally {
        setLoading(false)
      }
    }, 350)

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [query])

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onOutside)
    return () => document.removeEventListener('mousedown', onOutside)
  }, [])

  const showDropdown = open && query.length >= 2

  return (
    <div
      ref={containerRef}
      style={{ position: 'relative', width: 'min(360px, 38vw)' }}
    >
      <motion.div
        aria-hidden
        animate={{ opacity: active ? 0.55 : 0 }}
        transition={{ duration: 0.35, ease: 'easeOut' }}
        style={{
          position: 'absolute',
          left: -4,
          right: -4,
          top: -6,
          bottom: -6,
          borderRadius: radii.sheet,
          background: `radial-gradient(ellipse at 50% 70%, ${mind.glow(0.12)} 0%, transparent 68%)`,
          pointerEvents: 'none',
          zIndex: 0,
        }}
      />

      <div
        style={{
          position: 'relative',
          zIndex: 1,
          overflow: 'hidden',
          ...mind.explorationSearchGlass(active),
        }}
      >
        <div
          aria-hidden
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: radii.sheet,
            background: `radial-gradient(ellipse at 28% 0%, ${mind.glow(active ? 0.05 : 0.025)} 0%, transparent 62%)`,
            pointerEvents: 'none',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: 14,
            top: '50%',
            transform: 'translateY(-50%)',
            pointerEvents: 'none',
            display: 'flex',
            alignItems: 'center',
            zIndex: 1,
          }}
        >
          <SearchIcon
            size={13}
            color={active ? colors.accentMuted : 'rgba(232, 232, 242, 0.45)'}
          />
        </div>
        <input
          type="text"
          placeholder={explorerCopy.searchPlaceholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => {
            setIsFocused(true)
            setOpen(true)
          }}
          onBlur={() => setIsFocused(false)}
          style={{
            width: '100%',
            height: 38,
            borderRadius: radii.sheet,
            padding: '0 16px 0 38px',
            fontFamily: 'Inter, sans-serif',
            fontSize: 13,
            lineHeight: 1.4,
            color: colors.foreground,
            outline: 'none',
            boxSizing: 'border-box',
            background: 'transparent',
            border: 'none',
            position: 'relative',
            zIndex: 1,
          }}
        />
      </div>

      <AnimatePresence>
        {showDropdown && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.995 }}
            transition={springs.iosQuick}
            style={{
              position: 'absolute',
              top: 46,
              left: 0,
              right: 0,
              zIndex: 60,
              overflow: 'hidden',
              ...mind.explorationSearchDropdown,
            }}
          >
            {loading ? (
              <div
                style={{
                  padding: '16px',
                  textAlign: 'center',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  color: mind.greyMuted,
                }}
              >
                {explorerCopy.searchLoading}
              </div>
            ) : results.length === 0 ? (
              <div
                style={{
                  padding: '16px',
                  textAlign: 'center',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 12,
                  color: mind.greyMuted,
                }}
              >
                {explorerCopy.searchEmpty}
              </div>
            ) : (
              results.map((session, i) => (
                <div
                  key={session.id}
                  onClick={() => {
                    router.push(`/exploration/${session.id}/transcript`)
                    setOpen(false)
                    setQuery('')
                  }}
                  style={{
                    padding: '12px 16px',
                    borderBottom:
                      i < results.length - 1 ? '1px solid rgba(255,255,255,0.05)' : 'none',
                    cursor: 'pointer',
                    transition: 'background 0.2s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'rgba(139, 92, 246, 0.06)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent'
                  }}
                >
                  <p
                    style={{
                      fontSize: 13,
                      color: colors.bodyAlt,
                      margin: '0 0 4px',
                      lineHeight: 1.45,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {session.entry_angle}
                  </p>
                  <p style={{ ...mind.label, fontSize: 9, color: mind.greyMuted, margin: 0 }}>
                    {explorerCopy.searchTurns(session.turn_count)}
                  </p>
                </div>
              ))
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
