'use client'

import { useEffect, useRef } from 'react'
import { useGraphTopBarStore } from '@/lib/stores/graph-topbar-store'
import type { EvidenceFilter } from '@/lib/claims'

const insightsBtnBase: React.CSSProperties = {
  background: 'rgba(139,92,246,0.12)',
  border: '1px solid rgba(139,92,246,0.25)',
  borderRadius: 6,
  padding: '4px 10px',
  color: 'rgba(167,139,250,0.8)',
  fontFamily: 'Inter, sans-serif',
  fontSize: 11,
  cursor: 'pointer',
}

export function GraphTopBarSearch() {
  const searchValue = useGraphTopBarStore(s => s.searchValue)
  const setSearchValue = useGraphTopBarStore(s => s.setSearchValue)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setSearchValue('')
        inputRef.current?.blur()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setSearchValue])

  return (
    <div data-walkthrough="graph-search" style={{ position: 'relative', width: 280 }}>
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
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="#475569"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.35-4.35" />
        </svg>
      </div>
      <input
        ref={inputRef}
        type="text"
        placeholder="Search nodes..."
        value={searchValue}
        onChange={e => setSearchValue(e.target.value)}
        style={{
          width: '100%',
          height: 32,
          background: 'rgba(255,255,255,0.03)',
          border: '1px solid rgba(255,255,255,0.06)',
          borderRadius: 20,
          padding: searchValue ? '0 34px 0 34px' : '0 14px 0 34px',
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          color: '#f1f5f9',
          outline: 'none',
          boxSizing: 'border-box',
          transition: 'border-color 150ms',
        }}
        onFocus={e => (e.currentTarget.style.borderColor = 'rgba(139,92,246,0.35)')}
        onBlur={e => (e.currentTarget.style.borderColor = 'rgba(255,255,255,0.06)')}
      />
      {searchValue && (
        <button
          onMouseDown={e => {
            e.preventDefault()
            setSearchValue('')
          }}
          style={{
            position: 'absolute',
            right: 10,
            top: '50%',
            transform: 'translateY(-50%)',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            color: '#475569',
            display: 'flex',
            alignItems: 'center',
            padding: 2,
            transition: 'color 150ms',
          }}
          onMouseEnter={e => (e.currentTarget.style.color = '#94a3b8')}
          onMouseLeave={e => (e.currentTarget.style.color = '#475569')}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M18 6 6 18" />
            <path d="m6 6 12 12" />
          </svg>
        </button>
      )}
    </div>
  )
}

export function GraphTopBarEvidenceFilter() {
  const evidenceFilter = useGraphTopBarStore(s => s.evidenceFilter)
  const setEvidenceFilter = useGraphTopBarStore(s => s.setEvidenceFilter)
  const options: { id: EvidenceFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'grounded', label: 'Grounded' },
    { id: 'implied', label: 'Implied' },
  ]

  return (
    <div
      data-walkthrough="graph-evidence"
      style={{
        display: 'flex',
        gap: 2,
        padding: 2,
        borderRadius: 8,
        background: 'rgba(255,255,255,0.03)',
        border: '1px solid rgba(255,255,255,0.08)',
      }}
    >
      {options.map(option => {
        const active = evidenceFilter === option.id
        return (
          <button
            key={option.id}
            type="button"
            onClick={() => setEvidenceFilter(option.id)}
            style={{
              border: 'none',
              borderRadius: 6,
              padding: '4px 10px',
              background: active ? 'rgba(139,92,246,0.22)' : 'transparent',
              color: active ? 'rgba(221,214,254,0.95)' : 'rgba(255,255,255,0.42)',
              fontFamily: 'Inter, sans-serif',
              fontSize: 11,
              cursor: 'pointer',
            }}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

export function GraphTopBarInsightsButton() {
  const showInsights = useGraphTopBarStore(s => s.showInsights)
  const setShowInsights = useGraphTopBarStore(s => s.setShowInsights)

  return (
    <button
      data-walkthrough="graph-insights"
      onClick={() => setShowInsights(!showInsights)}
      style={insightsBtnBase}
      onMouseEnter={e => (e.currentTarget.style.background = 'rgba(139,92,246,0.2)')}
      onMouseLeave={e => (e.currentTarget.style.background = 'rgba(139,92,246,0.12)')}
    >
      Insights
    </button>
  )
}
