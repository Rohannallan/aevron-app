'use client'

import { useRef, useState } from 'react'
import { mind } from '@/lib/design-tokens'
import type { IdeaData } from './types'
import { SearchIcon } from './Icons'
import SearchDropdown from './SearchDropdown'
import IdeaPanel from './IdeaPanel'
import { useThoughtSearch } from '@/lib/dashboard/use-thought-search'

type Props = {
  ideas: IdeaData[]
  feedbackActive: boolean
  compact?: boolean
}

export default function DashboardSearch({ ideas, feedbackActive, compact }: Props) {
  const searchRef = useRef<HTMLDivElement>(null)
  const [showSearch, setShowSearch] = useState(false)
  const [selectedIdea, setSelectedIdea] = useState<IdeaData | null>(null)
  const [panelOpen, setPanelOpen] = useState(false)
  const { query, setQuery, results, searchLoading, clear } = useThoughtSearch(ideas)

  return (
    <>
      <section ref={searchRef} style={{ position: 'relative', width: compact ? 280 : '100%', flexShrink: compact ? 0 : undefined }}>
        <div
          style={{
            position: 'relative',
            ...mind.explorationSearchGlass(showSearch || Boolean(query)),
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: 14,
              top: '50%',
              transform: 'translateY(-50%)',
              pointerEvents: 'none',
            }}
          >
            <SearchIcon size={14} color="rgba(232, 232, 242, 0.55)" />
          </div>
          <input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            onFocus={() => setShowSearch(true)}
            onBlur={() => setTimeout(() => setShowSearch(false), 150)}
            placeholder="Search your thoughts..."
            style={{
              width: '100%',
              height: compact ? 32 : 40,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              padding: '0 40px',
              fontFamily: 'Inter, sans-serif',
              fontSize: compact ? 13 : 14,
              color: '#e8e8f2',
              boxSizing: 'border-box',
            }}
          />
          {query && (
            <button
              type="button"
              onMouseDown={e => {
                e.preventDefault()
                clear()
                setShowSearch(false)
              }}
              style={{
                position: 'absolute',
                right: 12,
                top: '50%',
                transform: 'translateY(-50%)',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                color: 'rgba(232, 232, 242, 0.45)',
                fontSize: 16,
                lineHeight: 1,
              }}
              aria-label="Clear search"
            >
              ×
            </button>
          )}
        </div>
        <SearchDropdown
          anchorRef={searchRef}
          open={showSearch && query.length > 0}
          query={query}
          results={results}
          loading={searchLoading}
          onSelect={idea => {
            setSelectedIdea(idea)
            setPanelOpen(true)
            setShowSearch(false)
          }}
          onDismiss={() => setShowSearch(false)}
        />
      </section>

      <IdeaPanel
        idea={selectedIdea}
        isOpen={panelOpen}
        onClose={() => setPanelOpen(false)}
        feedbackActive={feedbackActive}
      />
    </>
  )
}
