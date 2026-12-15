'use client'

import Link from 'next/link'
import { motion } from 'framer-motion'
import { layoutIds, springs } from '@/lib/animation-config'
import { colors, glass, navActive, navActiveFaded } from '@/lib/design-tokens'
import {
  LayersIcon,
  FolderOpenIcon,
  GitMergeIcon,
  NetworkIcon,
  ArchiveIcon,
  TrashIcon,
  SettingsIcon,
  FlickeringBrainIcon,
} from './Icons'

type Props = {
  collectionsCount: number
  activeNav?: string
  /** Explorer home — sidebar recedes into the canvas */
  fadeChrome?: boolean
}

/** Maps pathname to sidebar activeNav id (used by PersistentSidebar). */
export function resolveActiveNav(pathname: string): string {
  if (pathname.startsWith('/synthesis')) return 'synthesis'
  if (pathname.startsWith('/graph')) return 'graph'
  if (pathname.startsWith('/exploration')) return 'exploration'
  if (pathname.startsWith('/threads')) return 'threads'
  if (pathname.startsWith('/archive')) return 'archive'
  if (pathname.startsWith('/deleted')) return 'deleted'
  if (pathname.startsWith('/settings')) return 'settings'
  return 'all'
}

const SIDEBAR_ROUTES = [
  '/dashboard',
  '/graph',
  '/synthesis',
  '/exploration',
  '/threads',
  '/archive',
  '/deleted',
  '/settings',
] as const

export function shouldShowSidebar(pathname: string): boolean {
  if (pathname === '/exploration') return true
  if (pathname.startsWith('/exploration/')) return false

  return SIDEBAR_ROUTES.some(
    route => route !== '/exploration' && (pathname === route || pathname.startsWith(`${route}/`)),
  )
}

function NavLink({
  href,
  active,
  icon,
  label,
  fadeChrome = false,
}: {
  href: string
  active: boolean
  icon: React.ReactNode
  label: string
  fadeChrome?: boolean
}) {
  const inactiveColor = fadeChrome ? 'rgba(255, 255, 255, 0.36)' : colors.foregroundSubtle
  const activeStyle = fadeChrome ? navActiveFaded : navActive

  return (
    <Link
      href={href}
      data-walkthrough={
        href === '/graph'
          ? 'nav-graph'
          : href === '/synthesis'
            ? 'nav-synthesis'
          : href === '/exploration'
            ? 'nav-explorer'
            : undefined
      }
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        height: 40,
        padding: '0 12px',
        borderRadius: 8,
        cursor: 'pointer',
        textDecoration: 'none',
        color: active ? activeStyle.color : inactiveColor,
        opacity: fadeChrome && !active ? 0.82 : 1,
      }}
      onMouseEnter={e => {
        if (!active) {
          e.currentTarget.style.background = fadeChrome
            ? 'rgba(255, 255, 255, 0.04)'
            : 'rgba(255, 255, 255, 0.05)'
          e.currentTarget.style.color = fadeChrome
            ? 'rgba(232, 232, 242, 0.72)'
            : 'rgba(232, 232, 242, 0.85)'
        }
      }}
      onMouseLeave={e => {
        if (!active) {
          e.currentTarget.style.background = 'transparent'
          e.currentTarget.style.color = inactiveColor
        }
      }}
    >
      {active && (
        <motion.div
          layoutId={layoutIds.sidebarNavPill}
          transition={springs.default}
          style={{
            position: 'absolute',
            inset: 0,
            borderRadius: 8,
            background: activeStyle.background,
            borderLeft: activeStyle.borderLeft,
          }}
        />
      )}
      <span
        style={{
          position: 'relative',
          zIndex: 1,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
        }}
      >
        {icon}
        <span
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 14,
            color: 'inherit',
          }}
        >
          {label}
        </span>
      </span>
    </Link>
  )
}

export default function Sidebar({ collectionsCount, activeNav = 'all', fadeChrome = false }: Props) {
  void collectionsCount
  const mutedIcon = 'rgba(232, 232, 242, 0.38)'
  const iconColor = (active: boolean) => {
    if (active) return fadeChrome ? navActiveFaded.color : colors.accentLight
    return fadeChrome ? mutedIcon : colors.foregroundSubtle
  }

  return (
    <div
      className={`sidebar-root${fadeChrome ? ' sidebar-root--exploration' : ''}`}
      style={{
        position: 'fixed',
        left: 0,
        top: 56,
        width: 220,
        height: 'calc(100vh - 56px)',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        zIndex: 40,
        ...(fadeChrome ? glass.explorationSidebar : glass.sidebar),
      }}
    >
      {/* Top section */}
      <div>
        <nav style={{ padding: '24px 8px 0', display: 'flex', flexDirection: 'column', gap: 4 }}>
          <NavLink
            href="/dashboard"
            active={activeNav === 'all'}
            fadeChrome={fadeChrome}
            icon={<LayersIcon size={16} color={iconColor(activeNav === 'all')} />}
            label="All Thoughts"
          />

          <NavLink
            href="/exploration"
            active={activeNav === 'exploration'}
            fadeChrome={fadeChrome}
            icon={<FlickeringBrainIcon size={16} color={iconColor(activeNav === 'exploration')} />}
            label="Explorer"
          />

          <NavLink
            href="/threads"
            active={activeNav === 'threads'}
            fadeChrome={fadeChrome}
            icon={<FolderOpenIcon size={16} color={iconColor(activeNav === 'threads')} />}
            label="Threads"
          />

          <NavLink
            href="/synthesis"
            active={activeNav === 'synthesis'}
            fadeChrome={fadeChrome}
            icon={<GitMergeIcon size={16} color={iconColor(activeNav === 'synthesis')} />}
            label="Synthesis"
          />

          <NavLink
            href="/graph"
            active={activeNav === 'graph'}
            fadeChrome={fadeChrome}
            icon={<NetworkIcon size={16} color={iconColor(activeNav === 'graph')} />}
            label="Map"
          />
        </nav>
      </div>

      {/* Bottom utility section */}
      <div>
        <div style={{ borderTop: `1px solid rgba(255, 255, 255, ${fadeChrome ? '0.03' : '0.06'})`, margin: '0 8px' }} />
        <nav style={{ padding: '8px 8px 0', display: 'flex', flexDirection: 'column', gap: 4 }}>
          <NavLink
            href="/archive"
            active={activeNav === 'archive'}
            fadeChrome={fadeChrome}
            icon={<ArchiveIcon size={14} color={iconColor(activeNav === 'archive')} />}
            label="Archive"
          />

          <NavLink
            href="/deleted"
            active={activeNav === 'deleted'}
            fadeChrome={fadeChrome}
            icon={<TrashIcon size={14} color={iconColor(activeNav === 'deleted')} />}
            label="Deleted"
          />

          <NavLink
            href="/settings"
            active={activeNav === 'settings'}
            fadeChrome={fadeChrome}
            icon={<SettingsIcon size={14} color={iconColor(activeNav === 'settings')} />}
            label="Settings"
          />
        </nav>
        <div style={{ paddingBottom: 20 }} />
      </div>
    </div>
  )
}
