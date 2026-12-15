import type { Transition, Variants } from 'framer-motion'

/** Shared layoutId strings for shared-element transitions (e.g. sidebar pill). */
export const layoutIds = {
  sidebarNavPill: 'sidebar-nav-pill',
} as const

export const springs = {
  default: {
    type: 'spring',
    stiffness: 320,
    damping: 30,
    mass: 0.75,
  },
  snappy: {
    type: 'spring',
    stiffness: 420,
    damping: 32,
    mass: 0.65,
  },
  gentle: {
    type: 'spring',
    stiffness: 260,
    damping: 28,
    mass: 0.85,
  },
  /** Slightly slower — exploration panel / graph signal transitions */
  fluid: {
    type: 'spring',
    stiffness: 190,
    damping: 26,
    mass: 1.05,
  },
  /** iOS-like soft settle for cognitive feed cards */
  ios: {
    type: 'spring',
    stiffness: 108,
    damping: 24,
    mass: 1.15,
  },
  /** Same feel as ios, faster settle — graph signal feed */
  iosQuick: {
    type: 'spring',
    stiffness: 172,
    damping: 26,
    mass: 0.88,
  },
} as const satisfies Record<string, Transition>

/** Aligns with CSS `--dur-enter` / `--dur-exit` in globals.css. */
export const durations = {
  fast: 0.18,
  normal: 0.28,
  slow: 0.45,
  page: 0.5,
} as const

export const easings = {
  enter: [0.34, 1.56, 0.64, 1] as const,
  exit: [0.4, 0, 1, 1] as const,
  standard: [0.25, 0.1, 0.25, 1] as const,
} as const

const spring = springs.default

export const variants = {
  modal: {
    initial: { opacity: 0, scale: 0.96, y: 10 },
    animate: { opacity: 1, scale: 1, y: 0 },
    exit: { opacity: 0, scale: 0.96, y: 6 },
    transition: spring,
  },
  sheet: {
    initial: { opacity: 0, y: '100%' },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: '100%' },
    transition: spring,
  },
  slideOver: {
    initial: { x: '100%', opacity: 0 },
    animate: { x: 0, opacity: 1 },
    exit: { x: '100%', opacity: 0 },
    transition: spring,
  },
  slideLeft: {
    initial: { x: '-100%', opacity: 0 },
    animate: { x: 0, opacity: 1 },
    exit: { x: '-100%', opacity: 0 },
    transition: spring,
  },
  backdrop: {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    exit: { opacity: 0 },
    transition: { duration: durations.fast, ease: 'easeOut' },
  },
  dropdown: {
    initial: { opacity: 0, scale: 0.95, y: -6 },
    animate: { opacity: 1, scale: 1, y: 0 },
    exit: { opacity: 0, scale: 0.95, y: -6 },
    transition: spring,
  },
  inlineExpand: {
    initial: { opacity: 0, scaleY: 0.92, y: -6 },
    animate: { opacity: 1, scaleY: 1, y: 0 },
    exit: { opacity: 0, scaleY: 0.92, y: -6 },
    transition: spring,
  },
  fade: {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    exit: { opacity: 0 },
    transition: { duration: durations.slow, ease: easings.standard },
  },
  fadeUp: {
    initial: { opacity: 0, y: 10 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: 6 },
    transition: { duration: durations.page, ease: easings.standard },
  },
  page: {
    initial: { opacity: 0, y: 6 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: -2 },
    transition: { duration: durations.fast, ease: easings.standard },
  },
  card: {
    initial: { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: 8 },
    transition: { duration: durations.page, ease: easings.standard },
  },
} as const

export function staggerContainer(
  staggerChildren = 0.07,
  delayChildren = 0.04,
): Variants {
  return {
    hidden: {},
    visible: {
      transition: { staggerChildren, delayChildren },
    },
  }
}

export function staggerItem(
  y = 12,
  duration = durations.page,
): Variants {
  return {
    hidden: { opacity: 0, y },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration, ease: easings.standard },
    },
  }
}

/** Use when wiring reduced-motion fallbacks in later sessions. */
export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function motionTransition(
  transition: Transition,
  reduced: Transition = { duration: 0.01 },
): Transition {
  return prefersReducedMotion() ? reduced : transition
}
