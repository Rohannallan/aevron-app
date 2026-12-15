import type { CSSProperties } from 'react'

/** Core palette — matches app/globals.css dark theme and inline styles. */
export const colors = {
  background: '#0d0d14',
  backgroundElevated: '#0f0f1a',
  backgroundDeep: '#0a0a0f',
  /** Exploration canvas — chat panels, home cards, capture surfaces */
  explorationInk: '#0e0b1f',
  foreground: '#e8e8f2',
  foregroundMuted: 'rgba(232, 232, 242, 0.6)',
  foregroundSubtle: 'rgba(232, 232, 242, 0.5)',
  border: 'rgba(255, 255, 255, 0.08)',
  borderStrong: 'rgba(255, 255, 255, 0.14)',
  borderFaint: 'rgba(255, 255, 255, 0.05)',
  borderGhost: 'rgba(255, 255, 255, 0.06)',
  accent: '#8b5cf6',
  accentLight: '#a78bfa',
  accentMuted: '#c4b5fd',
  accentDeep: '#6d28d9',
  accentRgb: '139, 92, 246',
  danger: '#ef4444',
  overlay: 'rgba(0, 0, 0, 0.5)',
  slate: '#94a3b8',
  slateMuted: '#64748b',
  slateDim: '#475569',
  slateGhost: '#334155',
  inkMuted: '#1e1e3a',
  inkDim: '#2a2a4a',
  inkFaint: '#3a3a5a',
  inkSoft: '#4a4a6a',
  hero: '#f0f0f8',
  body: '#e8e6f0',
  bodyAlt: '#e2e8f0',
} as const

/** rgba accent / ink helpers for inline styles */
export function accentAlpha(alpha: number) {
  return `rgba(${colors.accentRgb}, ${alpha})`
}

export function explorationSurface(alpha: number) {
  return `rgba(8, 8, 15, ${alpha})`
}

export const radii = {
  sm: 8,
  md: 10,
  lg: 12,
  xl: 14,
  sheet: 16,
  full: 9999,
} as const

/**
 * Mind workspace — premium exploration visual language.
 * Purple + white + grey only. Glass on ~15% of surfaces; depth via lighting and blur tiers.
 */
export const mind = {
  ink: '#0c0c16',
  charcoal: '#161622',
  charcoalRaised: '#1c1c2a',
  grey: 'rgba(255, 255, 255, 0.62)',
  greyMuted: 'rgba(255, 255, 255, 0.42)',
  greyFaint: 'rgba(255, 255, 255, 0.14)',
  white: colors.hero,
  purple: colors.accent,
  purpleRgb: colors.accentRgb,
  blueRgb: '99, 102, 241',
  pinkRgb: '236, 72, 153',
  glow: (alpha: number) => accentAlpha(alpha),
  blueGlow: (alpha: number) => `rgba(99, 102, 241, ${alpha})`,
  pinkGlow: (alpha: number) => `rgba(236, 72, 153, ${alpha})`,
  blur: {
    mist: 6,
    memory: 12,
    float: 20,
    input: 28,
  },
  reflection: {
    top: 'inset 0 1px 0 rgba(255, 255, 255, 0.08)',
    bottom: 'inset 0 -1px 0 rgba(0, 0, 0, 0.15)',
  },
  /** Solid response / analysis surface — no glass */
  solidPanel: {
    background: 'rgba(22, 22, 34, 0.96)',
    border: '1px solid rgba(255, 255, 255, 0.1)',
    borderRadius: radii.lg,
    boxShadow: `0 4px 24px rgba(0, 0, 0, 0.4),
      inset 0 1px 0 rgba(255, 255, 255, 0.08),
      inset 0 -1px 0 rgba(0, 0, 0, 0.12)`,
  } as const satisfies CSSProperties,
  /** Floating assistant response — Arc/AVP-style detached glass */
  responseFloat: {
    background: 'rgba(14, 12, 26, 0.38)',
    border: `1px solid ${accentAlpha(0.12)}`,
    borderRadius: radii.sheet,
    backdropFilter: 'blur(44px) saturate(165%) brightness(1.04)',
    WebkitBackdropFilter: 'blur(44px) saturate(165%) brightness(1.04)',
    boxShadow: `0 24px 64px rgba(0, 0, 0, 0.26),
      0 8px 24px rgba(0, 0, 0, 0.14),
      inset 0 1px 0 rgba(255, 255, 255, 0.06)`,
  } as const satisfies CSSProperties,
  /** Shared chat bubble glass — matched blur/opacity; tints differ by role */
  chatBubbleGlass: {
    backdropFilter: 'blur(44px) saturate(165%) brightness(1.04)',
    WebkitBackdropFilter: 'blur(44px) saturate(165%) brightness(1.04)',
    boxShadow: `0 24px 64px rgba(0, 0, 0, 0.26),
      0 8px 24px rgba(0, 0, 0, 0.14),
      inset 0 1px 0 rgba(255, 255, 255, 0.06)`,
  } as const satisfies CSSProperties,
  chatBubbleUser: {
    background: 'rgba(28, 20, 56, 0.82)',
    border: `1px solid ${accentAlpha(0.22)}`,
    borderRadius: radii.sheet,
    boxShadow: `0 12px 40px rgba(0, 0, 0, 0.34),
      inset 0 1px 0 rgba(255, 255, 255, 0.08),
      inset 0 -1px 0 rgba(0, 0, 0, 0.1)`,
  } as const satisfies CSSProperties,
  chatBubbleAssistant: {
    // Solid fill — no backdrop-filter. Chrome clears / fails to paint text
    // selection inside backdrop-filter containing blocks.
    background: 'rgba(18, 16, 32, 0.92)',
    border: `1px solid ${accentAlpha(0.12)}`,
    borderRadius: radii.sheet,
    boxShadow: `0 24px 64px rgba(0, 0, 0, 0.26),
      0 8px 24px rgba(0, 0, 0, 0.14),
      inset 0 1px 0 rgba(255, 255, 255, 0.06)`,
  } as const satisfies CSSProperties,
  /** Compact Explorer top-bar search — same family as capture input */
  explorationSearchGlass: (active: boolean) =>
    ({
      borderRadius: radii.sheet,
      background: active ? 'rgba(16, 12, 32, 0.78)' : 'rgba(14, 10, 28, 0.58)',
      border: `1px solid ${active ? accentAlpha(0.28) : 'rgba(255, 255, 255, 0.08)'}`,
      backdropFilter: 'blur(28px) saturate(160%) brightness(0.96)',
      WebkitBackdropFilter: 'blur(28px) saturate(160%) brightness(0.96)',
      boxShadow: active
        ? `0 0 20px ${accentAlpha(0.08)}, 0 8px 28px rgba(0, 0, 0, 0.34),
           inset 0 1px 0 rgba(255, 255, 255, 0.07),
           inset 0 0 18px ${accentAlpha(0.02)}`
        : `0 4px 20px rgba(0, 0, 0, 0.24),
           inset 0 1px 0 rgba(255, 255, 255, 0.05)`,
      transition: 'box-shadow 0.3s ease, border-color 0.3s ease, background 0.3s ease',
    }) as const satisfies CSSProperties,
  explorationSearchDropdown: {
    background: 'rgba(14, 12, 26, 0.9)',
    border: `1px solid ${accentAlpha(0.12)}`,
    borderRadius: radii.sheet,
    backdropFilter: 'blur(24px) saturate(165%)',
    WebkitBackdropFilter: 'blur(24px) saturate(165%)',
    boxShadow: `0 20px 48px rgba(0, 0, 0, 0.38),
      inset 0 1px 0 rgba(255, 255, 255, 0.06)`,
  } as const satisfies CSSProperties,
  /** Explorer capture — primary light source, heaviest blur */
  inputGlass: (active: boolean) =>
    ({
      borderRadius: radii.sheet,
      background: active ? 'rgba(24, 20, 40, 0.88)' : 'rgba(18, 18, 30, 0.85)',
      border: `1px solid ${active ? accentAlpha(0.4) : 'rgba(255, 255, 255, 0.12)'}`,
      backdropFilter: 'blur(28px) saturate(140%)',
      WebkitBackdropFilter: 'blur(28px) saturate(140%)',
      boxShadow: active
        ? `0 0 48px ${accentAlpha(0.22)}, 0 0 120px ${accentAlpha(0.08)},
           0 16px 48px rgba(0, 0, 0, 0.55),
           inset 0 1px 0 rgba(255, 255, 255, 0.1),
           inset 0 -1px 0 rgba(0, 0, 0, 0.15)`
        : `0 8px 32px rgba(0, 0, 0, 0.5),
           inset 0 1px 0 rgba(255, 255, 255, 0.07),
           inset 0 -1px 0 rgba(0, 0, 0, 0.15)`,
    }) as const satisfies CSSProperties,
  /** Floating graph memory cards */
  floatGlass: {
    background: 'rgba(20, 18, 32, 0.82)',
    border: `1px solid ${accentAlpha(0.22)}`,
    borderRadius: radii.md,
    backdropFilter: 'blur(20px)',
    WebkitBackdropFilter: 'blur(20px)',
    boxShadow: `0 12px 40px rgba(0, 0, 0, 0.5),
      inset 0 1px 0 rgba(255, 255, 255, 0.08),
      inset 0 -1px 0 rgba(0, 0, 0, 0.15)`,
  } as const satisfies CSSProperties,
  /** AI reference tooltips */
  memoryGlass: {
    background: 'rgba(14, 14, 22, 0.82)',
    border: `1px solid ${accentAlpha(0.2)}`,
    borderRadius: radii.md,
    backdropFilter: 'blur(12px)',
    WebkitBackdropFilter: 'blur(12px)',
    boxShadow: `0 8px 28px rgba(0, 0, 0, 0.48),
      inset 0 1px 0 rgba(255, 255, 255, 0.08),
      inset 0 -1px 0 rgba(0, 0, 0, 0.12)`,
  } as const satisfies CSSProperties,
  /** Side panel mist — recedes into canvas; content leads */
  mistPanel: {
    background: `linear-gradient(270deg, rgba(8, 8, 14, 0.48) 0%, rgba(8, 8, 14, 0.08) 66%, transparent 100%)`,
    backdropFilter: 'blur(2px)',
    WebkitBackdropFilter: 'blur(2px)',
  } as const satisfies CSSProperties,
  /** Cognitive feed chrome — panel headers, status copy */
  feedChrome: {
    color: 'rgba(255, 255, 255, 0.34)',
  } as const satisfies CSSProperties,
  label: {
    fontFamily: 'JetBrains Mono, monospace',
    fontSize: 10,
    fontWeight: 500,
    letterSpacing: '0.12em',
    textTransform: 'uppercase' as const,
    color: colors.foregroundSubtle,
  },
  lightWash: (intensity: number, at = '50% 92%') =>
    `radial-gradient(ellipse at ${at}, rgba(139, 92, 246, ${0.05 + intensity * 0.12}) 0%, transparent 52%),
     radial-gradient(ellipse at 12% 40%, rgba(99, 102, 241, ${0.03 + intensity * 0.05}) 0%, transparent 48%),
     radial-gradient(ellipse at 88% 30%, rgba(236, 72, 153, ${0.02 + intensity * 0.04}) 0%, transparent 42%)`,
  vignette: `radial-gradient(ellipse at 50% 50%, transparent 50%, rgba(0, 0, 0, 0.32) 100%)`,
} as const

/** Clinical intelligence UI — Aevron palette (purple, blue, pink, white) with layered glass depth. */
export const clinical = {
  ink: '#0a0914',
  purpleRgb: '139, 92, 246',
  blueRgb: '99, 102, 241',
  pinkRgb: '236, 72, 153',
  purpleGlow: (alpha: number) => `rgba(139, 92, 246, ${alpha})`,
  blueGlow: (alpha: number) => `rgba(99, 102, 241, ${alpha})`,
  pinkGlow: (alpha: number) => `rgba(236, 72, 153, ${alpha})`,
  /** Primary signal / active state — maps to accent purple */
  signalGlow: (alpha: number) => `rgba(${colors.accentRgb}, ${alpha})`,
  border: 'rgba(255, 255, 255, 0.09)',
  borderAccent: `rgba(139, 92, 246, 0.22)`,
  /** Depth stack: base → canvas → elevated */
  layer: {
    base: 'rgba(10, 9, 20, 0.94)',
    canvas: 'rgba(12, 10, 26, 0.78)',
    elevated: 'rgba(16, 12, 34, 0.86)',
  },
  label: {
    fontFamily: 'JetBrains Mono, monospace',
    fontSize: 10,
    fontWeight: 500,
    letterSpacing: '0.12em',
    textTransform: 'uppercase' as const,
    color: colors.foregroundSubtle,
  },
  status: {
    fontFamily: 'Inter, sans-serif',
    fontSize: 12,
    color: colors.foregroundMuted,
    lineHeight: 1.5,
  },
  card: {
    background: 'rgba(14, 11, 30, 0.82)',
    border: '1px solid rgba(255, 255, 255, 0.09)',
    borderRadius: radii.lg,
    backdropFilter: 'blur(22px) saturate(140%)',
    WebkitBackdropFilter: 'blur(22px) saturate(140%)',
    boxShadow: `0 8px 32px rgba(0,0,0,0.55),
      inset 0 1px 0 rgba(255,255,255,0.08),
      0 0 36px rgba(139, 92, 246, 0.04),
      inset 0 0 32px rgba(99, 102, 241, 0.03)`,
  } as const satisfies CSSProperties,
  feedCard: {
    background: 'rgba(12, 10, 28, 0.8)',
    border: `1px solid rgba(139, 92, 246, 0.2)`,
    borderRadius: radii.md,
    backdropFilter: 'blur(18px)',
    WebkitBackdropFilter: 'blur(18px)',
    boxShadow: `0 4px 24px rgba(0,0,0,0.4),
      inset 0 1px 0 rgba(255,255,255,0.06),
      inset 0 0 20px rgba(236, 72, 153, 0.025)`,
  } as const satisfies CSSProperties,
} as const

/** Shared typography + surfaces for exploration routes */
export const exploration = {
  fontFamily: 'Inter, sans-serif',
  monoFamily: 'JetBrains Mono, monospace',
  content: {
    maxWidth: 1280,
    padding: '80px 60px 80px',
  } as const satisfies CSSProperties,
  sectionLabel: {
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: '0.1em',
    textTransform: 'uppercase',
    color: colors.inkMuted,
    margin: '0 0 20px',
  } as const satisfies CSSProperties,
  heroEyebrow: {
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: '0.12em',
    textTransform: 'uppercase',
    color: colors.accentDeep,
    margin: '0 0 16px',
  } as const satisfies CSSProperties,
  heroTitle: {
    fontSize: 48,
    fontWeight: 300,
    color: colors.hero,
    lineHeight: 1.2,
    margin: '0 0 32px',
    letterSpacing: '-0.02em',
  } as const satisfies CSSProperties,
  card: {
    borderRadius: radii.lg,
    background: explorationSurface(0.75),
    border: `1px solid ${colors.borderFaint}`,
  } as const satisfies CSSProperties,
  captureInput: {
    width: '100%',
    background: explorationSurface(0.85),
    border: `1px solid ${colors.border}`,
    borderRadius: radii.sheet,
    padding: '20px 24px',
    fontFamily: 'Inter, sans-serif',
    fontSize: 17,
    color: colors.body,
    outline: 'none',
    resize: 'none',
    lineHeight: 1.65,
    boxSizing: 'border-box',
    transition: 'border-color 200ms, box-shadow 200ms',
  } as const satisfies CSSProperties,
} as const

/** Full-page backgrounds (canvas layers behind glass UI). */
export const pageGradients = {
  exploration: `
    radial-gradient(ellipse at 50% 85%, rgba(139, 92, 246, 0.09) 0%, transparent 48%),
    radial-gradient(ellipse at 15% 35%, rgba(99, 102, 241, 0.05) 0%, transparent 45%),
    radial-gradient(ellipse at 85% 25%, rgba(236, 72, 153, 0.04) 0%, transparent 42%),
    radial-gradient(ellipse at 50% 15%, rgba(255, 255, 255, 0.03) 0%, transparent 50%),
    #0c0c16
  `,
  synthesis: `
    radial-gradient(ellipse at 20% 50%, rgba(139, 92, 246, 0.04) 0%, transparent 60%),
    radial-gradient(ellipse at 80% 20%, rgba(99, 102, 241, 0.03) 0%, transparent 50%),
    ${colors.background}
  `,
  explorationGlow: (at = '50% 92%', intensity = 0) =>
    `radial-gradient(ellipse 110% 70% at ${at}, rgba(139, 92, 246, ${0.04 + intensity * 0.07}) 0%, transparent 58%),
     radial-gradient(ellipse at 10% 50%, rgba(99, 102, 241, ${0.02 + intensity * 0.03}) 0%, transparent 50%),
     radial-gradient(ellipse at 90% 40%, rgba(236, 72, 153, ${0.015 + intensity * 0.025}) 0%, transparent 45%)`,
  synthesisNeural: `
    radial-gradient(ellipse at 20% 80%, rgba(70, 40, 160, 0.07) 0%, transparent 50%),
    radial-gradient(ellipse at 80% 20%, rgba(90, 50, 180, 0.05) 0%, transparent 50%),
    transparent
  `,
} as const

export const shadows = {
  card: '0 8px 24px rgba(0, 0, 0, 0.3)',
  cardHover: '0 8px 32px rgba(0, 0, 0, 0.4), 0 1px 0 rgba(255, 255, 255, 0.06) inset',
  panel: '0 8px 32px rgba(0, 0, 0, 0.45)',
} as const

/**
 * Glass surfaces — use instead of opaque hex backgrounds so backdrop blur works.
 * Session 5 will migrate components to these tokens uniformly.
 */
export const glass = {
  /** Modal / panel dimming layer — pair with slideOver sheet */
  overlay: {
    background: colors.overlay,
    backdropFilter: 'blur(12px)',
    WebkitBackdropFilter: 'blur(12px)',
  },
  /** Toasts, compact chips */
  subtle: {
    background: 'rgba(255, 255, 255, 0.04)',
    border: `1px solid ${colors.border}`,
    backdropFilter: 'blur(8px)',
    WebkitBackdropFilter: 'blur(8px)',
  },
  /** Cards, banners, capture bar */
  panel: {
    background: 'rgba(255, 255, 255, 0.045)',
    border: `1px solid rgba(255, 255, 255, 0.06)`,
    backdropFilter: 'blur(16px)',
    WebkitBackdropFilter: 'blur(16px)',
  },
  /** Dropdowns, popovers */
  elevated: {
    background: 'rgba(20, 20, 32, 0.85)',
    border: `1px solid ${colors.border}`,
    backdropFilter: 'blur(16px)',
    WebkitBackdropFilter: 'blur(16px)',
  },
  /** Modals, idea panel, top bar when translucent */
  modal: {
    background: 'rgba(20, 20, 32, 0.92)',
    border: `1px solid ${colors.border}`,
    backdropFilter: 'blur(20px)',
    WebkitBackdropFilter: 'blur(20px)',
    boxShadow: shadows.panel,
  },
  /** Toaster — matches root layout Sonner options */
  toast: {
    background: 'rgba(20, 20, 32, 0.95)',
    border: `1px solid ${colors.border}`,
    backdropFilter: 'blur(12px)',
    WebkitBackdropFilter: 'blur(12px)',
    borderRadius: radii.md,
    color: colors.foreground,
    fontSize: 13,
  },
  /** Auth / onboarding full-screen cards */
  auth: {
    background: 'rgba(15, 15, 26, 0.72)',
    border: `1px solid rgba(255, 255, 255, 0.1)`,
    backdropFilter: 'blur(28px) saturate(160%)',
    WebkitBackdropFilter: 'blur(28px) saturate(160%)',
  },
  /** Sidebar track — opaque base so nav stays readable regardless of page behind it */
  sidebar: {
    background: `linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.03) 0%,
      rgba(255, 255, 255, 0.01) 100%
    ), ${colors.background}`,
    borderRight: `1px solid rgba(255, 255, 255, 0.06)`,
  },
  /** Explorer home — sidebar fades into the graph canvas */
  explorationSidebar: {
    background: 'linear-gradient(180deg, rgba(12, 10, 22, 0.22) 0%, transparent 72%)',
    borderRight: '1px solid rgba(255, 255, 255, 0.03)',
    backdropFilter: 'blur(10px)',
    WebkitBackdropFilter: 'blur(10px)',
  },
  /** Mobile bottom nav — opaque base so tabs stay readable on any page behind */
  mobileNav: {
    background: `linear-gradient(
      180deg,
      rgba(255, 255, 255, 0.03) 0%,
      rgba(255, 255, 255, 0.01) 100%
    ), ${colors.background}`,
    borderTop: `1px solid rgba(255, 255, 255, 0.08)`,
    backdropFilter: 'blur(16px)',
    WebkitBackdropFilter: 'blur(16px)',
  },
  /** Fixed top bar when scrolled content is beneath */
  topBar: {
    background: 'rgba(13, 13, 20, 0.72)',
    borderBottom: `1px solid rgba(255, 255, 255, 0.06)`,
    backdropFilter: 'blur(20px)',
    WebkitBackdropFilter: 'blur(20px)',
  },
  /** Explorer routes — lighter chrome so canvas content leads */
  explorationTopBar: {
    background: 'rgba(10, 9, 18, 0.32)',
    borderBottom: '1px solid rgba(255, 255, 255, 0.03)',
    backdropFilter: 'blur(12px)',
    WebkitBackdropFilter: 'blur(12px)',
  },
  explorationSessionBar: {
    background: 'rgba(10, 9, 18, 0.26)',
    borderBottom: '1px solid rgba(255, 255, 255, 0.03)',
    backdropFilter: 'blur(12px)',
    WebkitBackdropFilter: 'blur(12px)',
  },
  /** Brain activity / accent banners */
  banner: {
    background: 'rgba(139, 92, 246, 0.06)',
    border: `1px solid rgba(${colors.accentRgb}, 0.15)`,
    backdropFilter: 'blur(8px)',
    WebkitBackdropFilter: 'blur(8px)',
  },
  /** Compact floating tooltips */
  tooltip: {
    background: 'rgba(20, 20, 32, 0.88)',
    border: `1px solid rgba(${colors.accentRgb}, 0.15)`,
    backdropFilter: 'blur(12px)',
    WebkitBackdropFilter: 'blur(12px)',
  },
  /** Mobile bottom sheets */
  sheet: {
    background: 'rgba(20, 20, 32, 0.92)',
    backdropFilter: 'blur(20px)',
    WebkitBackdropFilter: 'blur(20px)',
  },
  /** Floating dashboard surfaces — CaptureBar, DashboardQuestion, since-last-visit banner */
  dashboardFloat: {
    background: 'rgba(15, 12, 35, 0.55)',
    backdropFilter: 'blur(12px)',
    WebkitBackdropFilter: 'blur(12px)',
    border: '1px solid rgba(255,255,255,0.06)',
    borderTop: '1px solid rgba(255,255,255,0.10)',
    boxShadow: '0 0 0 1px rgba(255,255,255,0.03), inset 0 1px 0 rgba(255,255,255,0.06), 0 8px 32px rgba(0,0,0,0.4), 0 0 80px rgba(110,70,255,0.08)',
  },
} as const satisfies Record<string, CSSProperties>

/** Active nav pill — pairs with layoutIds.sidebarNavPill in animation-config. */
export const navActive = {
  background: 'rgba(139, 92, 246, 0.12)',
  borderLeft: `2px solid ${colors.accent}`,
  color: colors.accentLight,
} as const satisfies CSSProperties

/** Softer active pill when Explorer chrome is faded */
export const navActiveFaded = {
  background: 'rgba(139, 92, 246, 0.07)',
  borderLeft: `2px solid rgba(${colors.accentRgb}, 0.45)`,
  color: 'rgba(196, 181, 253, 0.82)',
} as const satisfies CSSProperties

/**
 * Dashboard control room — zoomed-out landscape vs Explorer's zoomed-in immersion.
 * 60% atmosphere / 40% management. Shares mind lighting language at lower intensity.
 */
export const dashboard = {
  fontFamily: 'Inter, sans-serif',
  monoFamily: 'JetBrains Mono, monospace',
  /** Wide, subtle wash — camera pulled back */
  ambientWash: (intensity = 0.28) =>
    `${mind.lightWash(intensity, '50% 6%')},
     radial-gradient(ellipse at 8% 72%, rgba(99, 102, 241, 0.04) 0%, transparent 55%),
     radial-gradient(ellipse at 92% 38%, rgba(236, 72, 153, 0.03) 0%, transparent 50%)`,
  heroEyebrow: {
    ...mind.label,
    color: accentAlpha(0.75),
    margin: '0 0 12px',
  } as const satisfies CSSProperties,
  heroTitle: {
    fontFamily: 'Inter, sans-serif',
    fontSize: 30,
    fontWeight: 300,
    color: colors.hero,
    lineHeight: 1.25,
    margin: '0 0 12px',
    letterSpacing: '-0.02em',
  } as const satisfies CSSProperties,
  heroDetail: {
    fontFamily: 'Inter, sans-serif',
    fontSize: 15,
    fontWeight: 400,
    color: colors.bodyAlt,
    lineHeight: 1.7,
    maxWidth: 640,
    margin: '0 0 28px',
  } as const satisfies CSSProperties,
  briefingCard: {
    ...clinical.feedCard,
    borderLeft: `2px solid ${accentAlpha(0.28)}`,
  } as const satisfies CSSProperties,
  /** Secondary capture — not cinematic */
  compactCaptureGlass: (active: boolean) =>
    ({
      borderRadius: radii.lg,
      background: active ? 'rgba(16, 14, 28, 0.72)' : 'rgba(14, 12, 24, 0.55)',
      border: `1px solid ${active ? accentAlpha(0.22) : colors.borderFaint}`,
      backdropFilter: 'blur(16px) saturate(140%)',
      WebkitBackdropFilter: 'blur(16px) saturate(140%)',
      boxShadow: active
        ? `0 8px 28px rgba(0, 0, 0, 0.32), 0 0 24px ${accentAlpha(0.06)}`
        : `0 4px 20px rgba(0, 0, 0, 0.24)`,
      transition: 'box-shadow 0.25s ease, border-color 0.25s ease',
    }) as const satisfies CSSProperties,
  momentumLabel: {
    fontFamily: 'JetBrains Mono, monospace',
    fontSize: 10,
    fontWeight: 500,
    letterSpacing: '0.1em',
    textTransform: 'uppercase' as const,
    color: 'rgba(255, 255, 255, 0.32)',
  } as const satisfies CSSProperties,
} as const
