'use client'

import { useEffect, useState } from 'react'
import { colors } from '@/lib/design-tokens'
import AevronMark from './AevronMark'
import CtaButton from './CtaButton'
import { FONT } from './constants'

const LINKS = [
  { label: 'Home', href: '#top' },
  { label: 'How it works', href: '#how-it-works' },
  { label: 'Why Aevron', href: '#why-aevron' },
  { label: 'Use cases', href: '#use-cases' },
]

/** Fixed top nav. Transparent over the hero, glass blur once scrolled. */
export default function HomeNav({
  appEntryHref,
  signInHref,
  hasSession,
}: {
  appEntryHref: string
  signInHref: string
  hasSession: boolean
}) {
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <nav
      style={{
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        zIndex: 50,
        height: 64,
        transition: 'background 280ms ease, border-color 280ms ease, backdrop-filter 280ms ease',
        background: scrolled ? 'rgba(10,10,15,0.72)' : 'transparent',
        borderBottom: `1px solid ${scrolled ? 'rgba(255,255,255,0.06)' : 'transparent'}`,
        backdropFilter: scrolled ? 'blur(20px)' : 'none',
        WebkitBackdropFilter: scrolled ? 'blur(20px)' : 'none',
      }}
    >
      <div
        className="page-frame home-nav-inner"
        style={{
          height: 64,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 24,
        }}
      >
      <a
        href="#top"
        style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none' }}
      >
        <AevronMark size={28} />
        <span
          style={{
            fontFamily: FONT.inter,
            fontWeight: 600,
            fontSize: 17,
            letterSpacing: '0.34em',
            textTransform: 'uppercase',
            color: colors.foreground,
            paddingLeft: 2,
          }}
        >
          Aevron
        </span>
      </a>

      <div style={{ display: 'flex', alignItems: 'center', gap: 'clamp(16px, 3vw, 36px)' }}>
        <ul
          className="home-nav-links"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 28,
            listStyle: 'none',
            margin: 0,
            padding: 0,
          }}
        >
          {LINKS.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                style={{
                  fontFamily: FONT.inter,
                  fontSize: 14,
                  fontWeight: 450,
                  color: colors.foregroundMuted,
                  textDecoration: 'none',
                  transition: 'color 160ms ease',
                }}
                onMouseEnter={(e) => { e.currentTarget.style.color = colors.foreground }}
                onMouseLeave={(e) => { e.currentTarget.style.color = colors.foregroundMuted }}
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>
        {!hasSession ? (
          <a
            href={signInHref}
            style={{
              fontFamily: FONT.inter,
              fontSize: 14,
              fontWeight: 500,
              color: colors.foregroundMuted,
              textDecoration: 'none',
              transition: 'color 160ms ease',
            }}
            onMouseEnter={e => {
              e.currentTarget.style.color = colors.foreground
            }}
            onMouseLeave={e => {
              e.currentTarget.style.color = colors.foregroundMuted
            }}
          >
            Sign in
          </a>
        ) : null}
        <CtaButton variant="ghost" href={appEntryHref} />
      </div>
      </div>

      <style>{`
        @media (max-width: 760px) {
          .home-nav-links { display: none !important; }
        }
      `}</style>
    </nav>
  )
}
