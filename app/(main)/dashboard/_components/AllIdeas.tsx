'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { glass } from '@/lib/design-tokens'
import ThreadHomeCard from '@/app/(main)/threads/_components/ThreadHomeCard'
import type { ThreadListItem } from '@/lib/threads/types'
import ConnectionsPopover from './ConnectionsPopover'
import IdeaCard from './IdeaCard'
import IdeaPanel from './IdeaPanel'
import type { IdeaData } from './types'

/**
 * §15.6 library filters.
 * Themes is individual-idea tag matching. Merged/cluster theme rollup is a
 * follow-up — bootstrap does not yet expose rolled-up thread themes.
 */
type FilterType =
  | 'threads'
  | 'unthreaded'
  | 'connections'
  | 'contradictions'
  | 'themes'

type ThreadMembershipRow = {
  idea_id: string
  thread_id: string
  position: number
}

type Props = {
  ideas: IdeaData[]
  threads?: ThreadListItem[]
  threadMemberships?: ThreadMembershipRow[]
  onRequestDelete?: (idea: IdeaData) => void
  feedbackActive: boolean
}

const PAGE_SIZE = 24

const FILTERS: { id: FilterType; label: string }[] = [
  { id: 'threads', label: 'Threads' },
  { id: 'unthreaded', label: 'Not yet threaded' },
  { id: 'connections', label: 'Connections' },
  { id: 'contradictions', label: 'Contradictions' },
  { id: 'themes', label: 'Themes' },
]

export default function AllIdeas({
  ideas,
  threads = [],
  threadMemberships = [],
  onRequestDelete,
  feedbackActive,
}: Props) {
  const router = useRouter()
  const [filter, setFilter] = useState<FilterType>('threads')
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [tagDropdownOpen, setTagDropdownOpen] = useState(false)
  const [displayCount, setDisplayCount] = useState(PAGE_SIZE)
  const [selectedIdea, setSelectedIdea] = useState<IdeaData | null>(null)
  const [isPanelOpen, setIsPanelOpen] = useState(false)
  const [connectionsAnchor, setConnectionsAnchor] = useState<{ ideaId: string; el: HTMLElement } | null>(null)
  const sentinelRef = useRef<HTMLDivElement>(null)
  const tagDropdownRef = useRef<HTMLDivElement>(null)

  const allTags = useMemo(() => {
    const tagSet = new Set<string>()
    for (const idea of ideas) {
      for (const tag of idea.themes ?? []) tagSet.add(tag)
    }
    return [...tagSet].sort()
  }, [ideas])

  const positionByIdeaId = useMemo(() => {
    const map = new Map<string, number>()
    for (const row of threadMemberships) {
      if (!map.has(row.idea_id)) map.set(row.idea_id, row.position)
    }
    return map
  }, [threadMemberships])

  const timelinesByThreadId = useMemo(() => {
    const map = new Map<string, { idea_id: string; content: string; position: number }[]>()
    for (const idea of ideas) {
      if (!idea.thread_id) continue
      const list = map.get(idea.thread_id) ?? []
      list.push({
        idea_id: idea.id,
        content: idea.raw_content,
        position: positionByIdeaId.get(idea.id) ?? 0,
      })
      map.set(idea.thread_id, list)
    }
    for (const [threadId, list] of map) {
      map.set(
        threadId,
        [...list].sort((a, b) => a.position - b.position)
      )
    }
    return map
  }, [ideas, positionByIdeaId])

  const filteredIdeas = useMemo(() => {
    if (filter === 'threads') return []
    if (filter === 'unthreaded') {
      return ideas.filter((idea) => idea.thread_id == null)
    }
    if (filter === 'connections') {
      return ideas.filter((idea) => idea.connectionCount > 0)
    }
    if (filter === 'contradictions') {
      return ideas.filter((idea) => Boolean(idea.contradiction_flag))
    }
    // themes — individual-idea tags only (no thread-theme rollup yet)
    let result = ideas.filter((idea) => (idea.themes ?? []).length > 0)
    if (selectedTags.length > 0) {
      result = result.filter((idea) =>
        selectedTags.every((tag) => (idea.themes ?? []).includes(tag))
      )
    }
    return result
  }, [ideas, filter, selectedTags])

  const isThreadFilter = filter === 'threads'
  const filteredCount = isThreadFilter ? threads.length : filteredIdeas.length
  const displayedThreads = threads.slice(0, displayCount)
  const displayedIdeas = filteredIdeas.slice(0, displayCount)
  const hasMore = displayCount < filteredCount

  useEffect(() => {
    setDisplayCount(PAGE_SIZE)
  }, [filter, selectedTags])

  useEffect(() => {
    if (filter !== 'themes') {
      setSelectedTags([])
      setTagDropdownOpen(false)
    }
  }, [filter])

  useEffect(() => {
    if (!hasMore) return
    const sentinel = sentinelRef.current
    if (!sentinel) return

    const observer = new IntersectionObserver(
      entries => {
        if (entries[0]?.isIntersecting) {
          setDisplayCount(c => c + PAGE_SIZE)
        }
      },
      { rootMargin: '300px' }
    )
    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasMore, filteredCount, filter])

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (tagDropdownRef.current && !tagDropdownRef.current.contains(e.target as Node)) {
        setTagDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  useEffect(() => {
    if (!tagDropdownOpen) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setTagDropdownOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tagDropdownOpen])

  const openPanel = useCallback((idea: IdeaData) => {
    setSelectedIdea(idea)
    setIsPanelOpen(true)
  }, [])
  const closePanel = useCallback(() => setIsPanelOpen(false), [])
  const openThread = useCallback(
    (id: string) => {
      router.push(`/threads?thread=${id}`)
    },
    [router]
  )

  const pillStyle = (active: boolean): React.CSSProperties => ({
    height: 28,
    padding: '0 12px',
    borderRadius: 999,
    fontFamily: 'Inter, sans-serif',
    fontSize: 12,
    fontWeight: 500,
    cursor: 'pointer',
    border: active ? '1px solid transparent' : '1px solid rgba(255, 255, 255, 0.1)',
    background: active ? '#8b5cf6' : 'rgba(255, 255, 255, 0.05)',
    color: active ? '#ffffff' : 'rgba(232, 232, 242, 0.6)',
    transition: 'border-color 150ms, color 150ms, background 150ms',
    display: 'inline-flex',
    alignItems: 'center',
    whiteSpace: 'nowrap',
  })

  if (ideas.length === 0 && threads.length === 0) {
    return (
      <section>
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '60px 24px',
          textAlign: 'center',
          gridColumn: '1 / -1',
        }}>
          <p style={{
            fontSize: '14px',
            fontWeight: '500',
            color: 'rgba(232,232,242,0.5)',
            marginBottom: '8px',
          }}>
            No thoughts yet
          </p>
          <p style={{
            fontSize: '12px',
            color: 'rgba(232,232,242,0.25)',
            maxWidth: '240px',
            lineHeight: '1.6',
          }}>
            Type a thought in the bar above. Aevron takes it from there.
          </p>
        </div>
      </section>
    )
  }

  return (
    <>
      <section>
        <div
          data-walkthrough="all-thoughts"
          style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 20,
        }}>
          <span style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            color: 'rgba(232, 232, 242, 0.6)',
          }}>
            Thought Library{' '}
            <span style={{
              fontFamily: 'JetBrains Mono, monospace',
              color: 'rgba(232, 232, 242, 0.5)',
              fontWeight: 400,
              letterSpacing: 0,
              textTransform: 'none',
            }}>
              {filteredCount}
            </span>
          </span>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 16 }}>
          {FILTERS.map((item) => (
            <button
              key={item.id}
              style={pillStyle(filter === item.id)}
              onClick={() => setFilter(item.id)}
              onMouseEnter={e => {
                if (filter !== item.id) {
                  e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)'
                  e.currentTarget.style.color = 'rgba(232, 232, 242, 0.9)'
                }
              }}
              onMouseLeave={e => {
                if (filter !== item.id) {
                  e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)'
                  e.currentTarget.style.color = 'rgba(232, 232, 242, 0.6)'
                }
              }}
            >
              {item.label}
            </button>
          ))}

          {filter === 'themes' && allTags.length > 0 && (
            <div ref={tagDropdownRef} style={{ position: 'relative' }}>
              <button
                style={pillStyle(selectedTags.length > 0)}
                onClick={() => setTagDropdownOpen(v => !v)}
              >
                {selectedTags.length > 0 ? `Tags (${selectedTags.length})` : 'Tags ▾'}
              </button>

              {tagDropdownOpen && (
                <div
                  className="tags-dropdown"
                  onScroll={e => e.stopPropagation()}
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 6px)',
                    left: 0,
                    ...glass.elevated,
                    borderRadius: 8,
                    padding: '6px 0',
                    minWidth: 180,
                    maxHeight: 240,
                    overflowY: 'auto',
                    boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
                    zIndex: 30,
                  }}
                >
                  {(() => {
                    const allActive = selectedTags.length === 0
                    return (
                      <button
                        key="all-tags"
                        onClick={() => setSelectedTags([])}
                        style={{
                          width: '100%',
                          padding: '6px 14px',
                          background: allActive ? 'rgba(139,92,246,0.1)' : 'none',
                          border: 'none',
                          cursor: 'pointer',
                          fontFamily: 'Inter, sans-serif',
                          fontSize: 13,
                          color: allActive ? '#a78bfa' : 'rgba(232, 232, 242, 0.6)',
                          textAlign: 'left',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          transition: 'background 150ms',
                        }}
                        onMouseEnter={e => { if (!allActive) e.currentTarget.style.background = 'rgba(255,255,255,0.04)' }}
                        onMouseLeave={e => { if (!allActive) e.currentTarget.style.background = 'none' }}
                      >
                        {allActive && <span style={{ color: '#8b5cf6', fontSize: 10 }}>✓</span>}
                        All tags
                      </button>
                    )
                  })()}
                  {allTags.map(tag => {
                    const active = selectedTags.includes(tag)
                    return (
                      <button
                        key={tag}
                        onClick={() => {
                          setSelectedTags(prev =>
                            active ? prev.filter(t => t !== tag) : [...prev, tag]
                          )
                        }}
                        style={{
                          width: '100%',
                          padding: '6px 14px',
                          background: active ? 'rgba(139,92,246,0.1)' : 'none',
                          border: 'none',
                          cursor: 'pointer',
                          fontFamily: 'Inter, sans-serif',
                          fontSize: 13,
                          color: active ? '#a78bfa' : 'rgba(232, 232, 242, 0.6)',
                          textAlign: 'left',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          transition: 'background 150ms',
                        }}
                        onMouseEnter={e => { if (!active) e.currentTarget.style.background = 'rgba(255,255,255,0.04)' }}
                        onMouseLeave={e => { if (!active) e.currentTarget.style.background = 'none' }}
                      >
                        {active && <span style={{ color: '#8b5cf6', fontSize: 10 }}>✓</span>}
                        {tag}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {filteredCount === 0 ? (
          <p style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 14,
            color: 'rgba(232, 232, 242, 0.6)',
            textAlign: 'center',
            padding: '48px 0',
          }}>
            No thoughts match this filter.
          </p>
        ) : isThreadFilter ? (
          <div
            className="threads-library-list"
            style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
          >
            {displayedThreads.map((thread, index) => (
              <ThreadHomeCard
                key={thread.id}
                thread={thread}
                timeline={timelinesByThreadId.get(thread.id) ?? []}
                index={index}
                onOpen={openThread}
                walkthroughTarget={index === 0}
              />
            ))}
          </div>
        ) : (
          <div className="ideas-grid" style={{ display: 'grid', gap: 16 }}>
            {displayedIdeas.map((idea, index) => (
              <IdeaCard
                key={idea.id}
                idea={idea}
                index={index}
                onClick={openPanel}
                onConnectionClick={(clickedIdea, el) =>
                  setConnectionsAnchor(prev =>
                    prev?.ideaId === clickedIdea.id ? null : { ideaId: clickedIdea.id, el }
                  )
                }
                onRequestDelete={onRequestDelete}
              />
            ))}
          </div>
        )}

        {hasMore && <div ref={sentinelRef} style={{ height: 1 }} />}
      </section>

      <IdeaPanel
        idea={selectedIdea}
        isOpen={isPanelOpen}
        onClose={closePanel}
        feedbackActive={feedbackActive}
      />
      {connectionsAnchor && (
        <ConnectionsPopover
          isOpen
          ideaId={connectionsAnchor.ideaId}
          connections={ideas.find(i => i.id === connectionsAnchor.ideaId)?.connections ?? []}
          anchorRef={{ current: connectionsAnchor.el as HTMLButtonElement }}
          onOpenPanel={(ideaId) => {
            const nextIdea = ideas.find(idea => idea.id === ideaId)
            if (nextIdea) {
              setSelectedIdea(nextIdea)
              setIsPanelOpen(true)
            }
            setConnectionsAnchor(null)
          }}
          onClose={() => setConnectionsAnchor(null)}
        />
      )}

      <style>{`
        .ideas-grid { grid-template-columns: repeat(3, 1fr); }
        @media (max-width: 1200px) {
          .ideas-grid { grid-template-columns: repeat(2, 1fr); }
        }
        @media (max-width: 767px) {
          .ideas-grid { grid-template-columns: 1fr; }
        }
        .hide-scrollbar::-webkit-scrollbar { display: none; }
      `}</style>
    </>
  )
}
