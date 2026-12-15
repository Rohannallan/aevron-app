'use client'

import { useState, useRef, useEffect, useCallback, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { useRouter } from 'next/navigation'
import SignOutButton from '@/components/SignOutButton'
import { SearchIcon } from './Icons'
import SearchDropdown from './SearchDropdown'
import IdeaPanel from './IdeaPanelLazy'
import { ExtractionReviewInbox } from '@/components/extraction-review/ExtractionReviewPanel'
import { PipelineProcessingInbox } from '@/components/pipeline-processing/PipelineProcessingInbox'
import { RelativeTime } from '@/components/ClientTime'
import type { IdeaData, Notification } from './types'
import { animations } from '@/lib/animations'
import { colors, glass } from '@/lib/design-tokens'
import {
  notificationAccent,
  notificationDestinationHint,
  notificationLabel,
  notificationTag,
  notificationTier,
  notificationTierHeading,
  notificationHref,
  sortNotificationsForInbox,
} from '@/lib/notifications/presentation'
import { useAppStore } from '@/lib/stores/app-store'

type Props = {
  userEmail: string
  ideas: IdeaData[]
  unreadCount?: number
  showNotifications?: boolean
  searchOverride?: ReactNode
  rightAction?: ReactNode
  /** Solid bar (no scroll-through); use on synthesis and similar scroll-heavy pages */
  opaque?: boolean
  /** Explorer home — lighter top chrome */
  fadeChrome?: boolean
  feedbackActive?: boolean
}

export default function TopBar({
  userEmail,
  ideas,
  unreadCount = 0,
  showNotifications = true,
  searchOverride,
  rightAction,
  opaque = false,
  fadeChrome = false,
  feedbackActive = true,
}: Props) {
  const router = useRouter()
  const setUnreadCount = useAppStore((s) => s.setUnreadCount)
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)
  const initial = userEmail?.[0]?.toUpperCase() ?? '?'
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [notifUnread, setNotifUnread] = useState(unreadCount)
  const [notifLoading, setNotifLoading] = useState(false)
  const notifRef = useRef<HTMLDivElement>(null)

  // Search state
  const [query, setQuery] = useState('')
  const [localResults, setLocalResults] = useState<IdeaData[]>([])
  const [semanticResults, setSemanticResults] = useState<IdeaData[]>([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [showSearch, setShowSearch] = useState(false)
  const [selectedIdea, setSelectedIdea] = useState<IdeaData | null>(null)
  const [isPanelOpen, setIsPanelOpen] = useState(false)
  const searchRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Build deduplicated merged results (local first, then semantic)
  const mergedResults = useCallback(() => {
    const seen = new Set<string>()
    const out: IdeaData[] = []
    for (const r of localResults) {
      if (!seen.has(r.id)) { seen.add(r.id); out.push(r) }
    }
    for (const r of semanticResults) {
      if (!seen.has(r.id)) { seen.add(r.id); out.push(r) }
    }
    return out
  }, [localResults, semanticResults])

  // Layer 1: local keyword filter on every keypress
  useEffect(() => {
    if (!query.trim()) {
      setLocalResults([])
      setSemanticResults([])
      return
    }
    const q = query.toLowerCase()
    const filtered = ideas.filter((idea) => {
      if (idea.raw_content.toLowerCase().includes(q)) return true
      return idea.themes.some((t) => t.toLowerCase().includes(q))
    })
    setLocalResults(filtered)
  }, [query, ideas])

  // Layer 2: semantic search after 400ms debounce
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current)

    if (query.length <= 3) {
      setSemanticResults([])
      setSearchLoading(false)
      return
    }

    debounceRef.current = setTimeout(async () => {
      setSearchLoading(true)
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`)
        if (!res.ok) return
        const json = await res.json() as { results: { id: string; raw_content: string }[] }
        const hits = (json.results ?? [])
          .map((r) => ideas.find((i) => i.id === r.id))
          .filter((i): i is IdeaData => Boolean(i))
        setSemanticResults(hits)
      } catch {
        // Fail silently
      } finally {
        setSearchLoading(false)
      }
    }, 400)

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current)
    }
  }, [query, ideas])

  // Close avatar dropdown on outside click
  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false)
      }
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  // Close search dropdown on outside click
  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setShowSearch(false)
      }
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  const showDropdown = showSearch && query.length > 0

  // Escape to close
  useEffect(() => {
    setNotifUnread(unreadCount)
  }, [unreadCount])

  const fetchNotifications = async () => {
    setNotifLoading(true)
    try {
      const res = await fetch('/api/notifications')
      if (!res.ok) return
      const json = await res.json() as { notifications: Notification[] }
      setNotifications(json.notifications ?? [])
    } catch {
      // fail silently
    } finally {
      setNotifLoading(false)
    }
  }

  const markNotificationRead = async (n: Notification) => {
    if (n.is_read) return
    setNotifications((prev) =>
      prev.map((item) => (item.id === n.id ? { ...item, is_read: true } : item))
    )
    setNotifUnread((prev) => Math.max(0, prev - 1))
    setUnreadCount(Math.max(0, (useAppStore.getState().unreadCount ?? 0) - 1))
    try {
      await fetch(`/api/notifications/${n.id}/read`, {
        method: 'PATCH',
        keepalive: true,
      })
    } catch {
      // optimistic; next open refetches
    }
  }

  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((item) => ({ ...item, is_read: true })))
    setNotifUnread(0)
    setUnreadCount(0)
    try {
      await fetch('/api/notifications/read-all', { method: 'POST' })
    } catch {
      // optimistic; next open refetches
    }
  }

  const handleNotificationClick = async (n: Notification) => {
    await markNotificationRead(n)
    setNotifOpen(false)

    if (n.type === 'new_development' || n.type === 'new_version') {
      if (n.idea_id) {
        const idea = ideas.find((i) => i.id === n.idea_id)
        if (idea) {
          setSelectedIdea(idea)
          setIsPanelOpen(true)
          return
        }
      }
    }

    const href = notificationHref(n)
    if (href) router.push(href)
  }

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false)
      }
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (notifOpen) {
          setNotifOpen(false)
          return
        }
        if (isPanelOpen) {
          setIsPanelOpen(false)
          return
        }
        if (showSearch) {
          setShowSearch(false)
          inputRef.current?.blur()
          return
        }
        if (dropdownOpen) {
          setDropdownOpen(false)
          return
        }
        setShowSearch(false)
        inputRef.current?.blur()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [notifOpen, isPanelOpen, showSearch, dropdownOpen])

  const results = mergedResults()

  return (
    <>
      <div
        className="topbar-root"
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          width: '100%',
          height: 56,
          ...(opaque
            ? { background: colors.background, borderBottom: glass.topBar.borderBottom }
            : fadeChrome
              ? glass.explorationTopBar
              : glass.topBar),
          boxShadow: fadeChrome
            ? 'none'
            : '0 1px 0 rgba(255, 255, 255, 0.04) inset',
          zIndex: 50,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 24px',
        }}
      >
        {/* Left — logo lockup. On mobile a tap navigates to /dashboard via
            router.replace so dashboard always sits at the bottom of the
            history stack. Desktop is rendered non-interactive via CSS
            (.topbar-logo-link { pointer-events: none }) so behavior is
            unchanged at >=768px. */}
        <button
          type="button"
          aria-label="Aevron home"
          className="topbar-logo-link"
          onClick={() => router.replace('/dashboard')}
          style={{ display: 'flex', alignItems: 'flex-end', gap: 14, marginBottom: 4, textDecoration: 'none', color: 'inherit', background: 'none', border: 'none', padding: 0, cursor: 'pointer', font: 'inherit' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, flexShrink: 0 }}>
            <svg className="topbar-logo-svg" width="32" height="32" viewBox="20 10 160 170" xmlns="http://www.w3.org/2000/svg" style={{ filter: fadeChrome ? 'none' : 'drop-shadow(0 0 8px rgba(124,92,255,0.35))' }}>
              <defs>
                <linearGradient id="aevronChrome" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="35%" stopColor="#d6cfee" />
                  <stop offset="65%" stopColor="#7e76a3" />
                  <stop offset="100%" stopColor="#cfc7ee" />
                </linearGradient>
                <linearGradient id="aevronSpark" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#b89dff" />
                  <stop offset="100%" stopColor="#5a37d9" />
                </linearGradient>
              </defs>
              <path d="M100 18 L172 178 L150 178 L100 64 L50 178 L28 178 Z" fill="url(#aevronChrome)" />
              <g transform="translate(100 134)">
                <path d="M0 -19 C 1.5 -6, 6 -1.5, 19 0 C 6 1.5, 1.5 6, 0 19 C -1.5 6, -6 1.5, -19 0 C -6 -1.5, -1.5 -6, 0 -19 Z" fill="url(#aevronSpark)" />
              </g>
            </svg>
          </div>
          <span className="topbar-wordmark" style={{
            fontFamily: "'Helvetica Neue', Arial, sans-serif",
            fontWeight: 600,
            fontSize: 20,
            letterSpacing: '6px',
            textTransform: 'uppercase' as const,
            color: '#ffffff',
            lineHeight: 1,
            display: 'flex',
            alignItems: 'center',
          }}>
            AEVRON
          </span>
        </button>

        {/* Center — pill search (hidden on mobile, search arrives via different surface later) */}
        <div ref={searchRef} className="topbar-search" style={{ position: 'relative', width: 360, flexShrink: 0 }}>
          {searchOverride ?? (
            <>
              <div
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  pointerEvents: 'none',
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <SearchIcon size={13} color="rgba(232, 232, 242, 0.6)" />
              </div>
              <input
                ref={inputRef}
                type="text"
                placeholder="Search thoughts..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onFocus={() => setShowSearch(true)}
                onBlur={() => setTimeout(() => setShowSearch(false), 150)}
                style={{
                  width: '100%',
                  height: 32,
                  ...glass.subtle,
                  borderRadius: 999,
                  padding: query ? '0 34px 0 34px' : '0 14px 0 34px',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 13,
                  color: '#e8e8f2',
                  outline: 'none',
                  boxSizing: 'border-box',
                  transition: 'border-color 150ms ease, box-shadow 200ms ease, background 200ms ease',
                }}
                onFocusCapture={(e) => {
                  e.currentTarget.style.borderColor = 'rgba(139, 92, 246, 0.5)'
                  e.currentTarget.style.boxShadow = '0 0 0 3px rgba(139, 92, 246, 0.1)'
                }}
                onBlurCapture={(e) => {
                  e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.1)'
                  e.currentTarget.style.boxShadow = 'none'
                }}
              />
              {/* Clear button */}
              {query && (
                <button
                  onMouseDown={(e) => {
                    e.preventDefault()
                    setQuery('')
                    setLocalResults([])
                    setSemanticResults([])
                    setShowSearch(false)
                  }}
                  style={{
                    position: 'absolute',
                    right: 10,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'rgba(232, 232, 242, 0.6)',
                    display: 'flex',
                    alignItems: 'center',
                    padding: 2,
                    transition: 'color 200ms ease',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.color = 'rgba(232, 232, 242, 0.9)')}
                  onMouseLeave={(e) => (e.currentTarget.style.color = 'rgba(232, 232, 242, 0.6)')}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M18 6 6 18" /><path d="m6 6 12 12" />
                  </svg>
                </button>
              )}

              <SearchDropdown
                anchorRef={searchRef}
                open={showDropdown}
                query={query}
                results={results}
                loading={searchLoading}
                onSelect={(idea) => {
                  setSelectedIdea(idea)
                  setIsPanelOpen(true)
                  setShowSearch(false)
                  setQuery('')
                }}
                onDismiss={() => setShowSearch(false)}
              />
            </>
          )}
        </div>

        {/* Right — optional action + avatar */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10 }}>
          {rightAction}
          <PipelineProcessingInbox />
          <ExtractionReviewInbox />
          {/* Notification bell */}
          {showNotifications && (
            <div ref={notifRef} style={{ position: 'relative' }}>
            <button
              className="btn-icon-press"
              onClick={() => {
                const opening = !notifOpen
                setNotifOpen(opening)
                if (opening && notifications.length === 0) fetchNotifications()
                if (opening && notifUnread > 0) fetchNotifications()
              }}
              style={{
                position: 'relative',
                width: 32,
                height: 32,
                borderRadius: '50%',
                background: notifOpen ? 'rgba(139,92,246,0.15)' : 'none',
                border: '1px solid',
                borderColor: notifOpen ? 'rgba(139,92,246,0.4)' : 'rgba(255,255,255,0.06)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: notifUnread > 0 ? '#a78bfa' : 'rgba(232, 232, 242, 0.6)',
              }}
              onMouseEnter={e => {
                e.currentTarget.style.borderColor = 'rgba(139,92,246,0.4)'
                e.currentTarget.style.color = '#a78bfa'
              }}
              onMouseLeave={e => {
                if (!notifOpen) {
                  e.currentTarget.style.borderColor = 'rgba(255,255,255,0.06)'
                  e.currentTarget.style.color = notifUnread > 0 ? '#a78bfa' : 'rgba(232, 232, 242, 0.6)'
                }
              }}
            >
              {/* Bell SVG */}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
              {/* Unread badge */}
              {notifUnread > 0 && (
                <div style={{
                  position: 'absolute',
                  top: -3,
                  right: -3,
                  width: 16,
                  height: 16,
                  borderRadius: '50%',
                  background: '#8b5cf6',
                  border: '2px solid #0d0d14',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontFamily: 'Inter, sans-serif',
                  fontSize: 9,
                  fontWeight: 700,
                  color: '#fff',
                }}>
                  {notifUnread > 9 ? '9+' : notifUnread}
                </div>
              )}
            </button>

            {/* Notification dropdown */}
            <AnimatePresence>
            {notifOpen && (
              <motion.div
                key="topbar-notifications-dropdown"
                {...animations.dropdown}
                style={{ transformOrigin: 'top right' }}
              >
                <div
                  className="notif-scroll purple-scroll"
                  style={{
                    position: 'absolute',
                    top: 40,
                    right: 0,
                    width: 320,
                    maxHeight: 400,
                    overflowY: 'auto',
                    ...glass.elevated,
                    border: `1px solid rgba(${colors.accentRgb}, 0.15)`,
                    borderRadius: 10,
                    boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
                    zIndex: 60,
                  }}
                >
                {/* Header */}
                <div style={{
                  padding: '12px 16px',
                  borderBottom: '1px solid rgba(255,255,255,0.05)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}>
                  <span style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    color: 'rgba(232, 232, 242, 0.6)',
                  }}>
                    Brain activity
                  </span>
                  {notifUnread > 0 && (
                    <button
                      type="button"
                      onClick={() => void handleMarkAllRead()}
                      style={{
                        background: 'none',
                        border: 'none',
                        padding: 0,
                        cursor: 'pointer',
                        fontFamily: 'Inter, sans-serif',
                        fontSize: 11,
                        color: '#a78bfa',
                      }}
                    >
                      Mark all read
                    </button>
                  )}
                </div>

                {/* Body */}
                {notifLoading ? (
                  <div style={{ padding: '24px 16px', textAlign: 'center' }}>
                    <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: 'rgba(232, 232, 242, 0.6)' }}>
                      Loading...
                    </span>
                  </div>
                ) : notifications.length === 0 ? (
                  <div style={{ padding: '24px 16px', textAlign: 'center' }}>
                    <span style={{ fontFamily: 'Inter, sans-serif', fontSize: 12, color: 'rgba(232, 232, 242, 0.6)' }}>
                      No activity yet
                    </span>
                  </div>
                ) : (
                  <div>
                    {sortNotificationsForInbox(notifications).map((n, i, arr) => {
                      const tier = notificationTier(n)
                      const prevTier = i > 0 ? notificationTier(arr[i - 1]!) : null
                      const accent = notificationAccent(tier)
                      const ideaOnDashboard = Boolean(
                        n.idea_id && ideas.some((idea) => idea.id === n.idea_id)
                      )
                      const idea = n.idea_id
                        ? ideas.find((item) => item.id === n.idea_id)
                        : null
                      return (
                      <div key={n.id}>
                        {tier !== prevTier && (
                          <div style={{
                            padding: i === 0 ? '10px 16px 4px' : '12px 16px 4px',
                            fontFamily: 'Inter, sans-serif',
                            fontSize: 10,
                            fontWeight: 600,
                            letterSpacing: '0.08em',
                            textTransform: 'uppercase',
                            color: accent,
                          }}>
                            {notificationTierHeading(tier)}
                          </div>
                        )}
                        {i > 0 && tier === prevTier && (
                          <div style={{ height: 1, background: 'rgba(255,255,255,0.04)', margin: '0 16px' }} />
                        )}
                        <div
                          className="card-press"
                          onClick={() => handleNotificationClick(n)}
                          style={{
                            padding: '12px 16px',
                            display: 'flex',
                            gap: 10,
                            alignItems: 'flex-start',
                            cursor: 'pointer',
                            opacity: n.is_read ? 0.7 : 1,
                          }}
                          onMouseEnter={e => { e.currentTarget.style.background = 'rgba(255,255,255,0.03)' }}
                          onMouseLeave={e => { e.currentTarget.style.background = 'transparent' }}
                        >
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                            <div style={{
                              width: 6,
                              height: 6,
                              borderRadius: '50%',
                              background: n.is_read ? 'rgba(255,255,255,0.2)' : accent,
                            }} />
                            <span style={{
                              fontFamily: 'JetBrains Mono, monospace',
                              fontSize: 9,
                              color: accent,
                              textTransform: 'uppercase',
                              letterSpacing: '0.05em',
                              writingMode: 'vertical-rl',
                              transform: 'rotate(180deg)',
                            }}>
                              {notificationTag(n)}
                            </span>
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <p style={{
                              fontFamily: 'Inter, sans-serif',
                              fontSize: 11,
                              fontWeight: 600,
                              color: accent,
                              margin: '0 0 4px',
                              letterSpacing: '0.02em',
                            }}>
                              {notificationLabel(n.type)}
                            </p>
                            <p style={{
                              fontFamily: 'Inter, sans-serif',
                              fontSize: 12,
                              color: '#e8e8f2',
                              margin: 0,
                              lineHeight: 1.5,
                            }}>
                              {n.message}
                            </p>
                            {idea ? (
                              <p style={{
                                fontFamily: 'Inter, sans-serif',
                                fontSize: 11,
                                color: 'rgba(232, 232, 242, 0.6)',
                                margin: '4px 0 0',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                                fontStyle: 'italic',
                              }}>
                                {idea.raw_content.length > 60
                                  ? `${idea.raw_content.slice(0, 60)}...`
                                  : idea.raw_content}
                              </p>
                            ) : (
                              <p style={{
                                fontFamily: 'Inter, sans-serif',
                                fontSize: 11,
                                color: 'rgba(232, 232, 242, 0.6)',
                                margin: '4px 0 0',
                                fontStyle: 'italic',
                              }}>
                                {notificationDestinationHint(n, { ideaOnDashboard })}
                              </p>
                            )}
                            <RelativeTime
                              date={n.created_at}
                              style={{
                                fontFamily: 'JetBrains Mono, monospace',
                                fontSize: 10,
                                color: 'rgba(232, 232, 242, 0.5)',
                                marginTop: 4,
                                display: 'block',
                              }}
                            />
                          </div>
                        </div>
                      </div>
                      )
                    })}
                  </div>
                )}
                </div>
              </motion.div>
            )}
            </AnimatePresence>
            </div>
          )}
          <div ref={dropdownRef} style={{ position: 'relative' }}>
            <button
              className="btn-icon-press"
              onClick={() => setDropdownOpen((v) => !v)}
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                background: 'linear-gradient(135deg, #8b5cf6, #6366f1)',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ffffff',
                fontFamily: 'Inter, sans-serif',
                fontSize: 13,
                fontWeight: 600,
              }}
              onMouseEnter={(e) => (e.currentTarget.style.opacity = '0.85')}
              onMouseLeave={(e) => (e.currentTarget.style.opacity = '1')}
            >
              {initial}
            </button>

            <AnimatePresence>
            {dropdownOpen && (
              <motion.div
                key="topbar-avatar-dropdown"
                className="topbar-avatar-dropdown"
                {...animations.dropdown}
                style={{
                  position: 'absolute',
                  top: 40,
                  right: 0,
                  ...glass.elevated,
                  border: `1px solid rgba(${colors.accentRgb}, 0.15)`,
                  borderRadius: 8,
                  padding: '6px 0',
                  minWidth: 140,
                  boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
                  zIndex: 60,
                  transformOrigin: 'top right',
                }}
              >
                <button
                  type="button"
                  className="topbar-avatar-item block md:hidden"
                  onClick={() => {
                    setDropdownOpen(false)
                    router.replace('/settings')
                  }}
                  style={{
                    width: '100%',
                    padding: '8px 16px',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                    color: 'rgba(232, 232, 242, 0.6)',
                    textAlign: 'left',
                    textDecoration: 'none',
                    transition: 'color 200ms ease, background 200ms ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.color = '#e8e8f2'
                    e.currentTarget.style.background = 'rgba(255,255,255,0.04)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.color = 'rgba(232, 232, 242, 0.6)'
                    e.currentTarget.style.background = 'none'
                  }}
                >
                  Settings
                </button>
                <SignOutButton
                  className="topbar-avatar-item topbar-avatar-item--danger"
                  style={{
                    width: '100%',
                    padding: '8px 16px',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 13,
                    color: 'rgba(232, 232, 242, 0.6)',
                    textAlign: 'left',
                    transition: 'color 200ms ease, background 200ms ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.color = '#e8e8f2'
                    e.currentTarget.style.background = 'rgba(255,255,255,0.04)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.color = 'rgba(232, 232, 242, 0.6)'
                    e.currentTarget.style.background = 'none'
                  }}
                />
              </motion.div>
            )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* IdeaPanel for search results */}
      <IdeaPanel
        idea={selectedIdea}
        isOpen={isPanelOpen}
        onClose={() => setIsPanelOpen(false)}
        feedbackActive={feedbackActive}
      />
    </>
  )
}
