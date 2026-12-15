'use client'

import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { usePathname, useRouter } from 'next/navigation'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { useShallow } from 'zustand/shallow'
import { createClient } from '@/lib/supabase/client'
import { accentAlpha, colors, glass, radii } from '@/lib/design-tokens'
import { useAppStore } from '@/lib/stores/app-store'
import { markWalkthroughCompleted } from '@/lib/walkthrough/session-completed'
import type {
  RouteWalkthroughDefinition,
  WalkthroughStep,
} from '@/lib/walkthrough/route-configs'

type Props = {
  profileRowId: string | null
  enabled: boolean
  isReplay: boolean
  route: RouteWalkthroughDefinition
  children?: ReactNode
}

type Rect = {
  top: number
  left: number
  width: number
  height: number
  bottom: number
  right: number
  borderRadius: number
}

type TooltipPlacement = 'top' | 'bottom' | 'right'

const AUTO_DISMISS_MS = 6000
const TOOLTIP_WIDTH = 340
const SIDEBAR_WIDTH = 220
const TOP_BAR_HEIGHT = 57

function viewportRect(element: Element, pad = 8): Rect {
  const raw = element.getBoundingClientRect()
  const computedRadius = Number.parseFloat(
    window.getComputedStyle(element).borderRadius
  )
  const top = Math.max(12, raw.top - pad)
  const left = Math.max(12, raw.left - pad)
  const right = Math.min(window.innerWidth - 12, raw.right + pad)
  const bottom = Math.min(window.innerHeight - 12, raw.bottom + pad)
  return {
    top,
    left,
    right,
    bottom,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
    borderRadius:
      Math.max(8, Number.isFinite(computedRadius) ? computedRadius : 0) + pad,
  }
}

function CountUp({
  value,
  delayMs,
}: {
  value: number
  delayMs: number
}) {
  const reduceMotion = useReducedMotion()
  const [display, setDisplay] = useState(0)

  useEffect(() => {
    if (reduceMotion) return
    let frame = 0
    const startTimer = window.setTimeout(() => {
      const duration = 900
      const start = performance.now()
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / duration)
        const eased = 1 - Math.pow(1 - t, 3)
        setDisplay(Math.round(value * eased))
        if (t < 1) frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    }, delayMs)
    return () => {
      window.clearTimeout(startTimer)
      cancelAnimationFrame(frame)
    }
  }, [delayMs, reduceMotion, value])

  const shown = reduceMotion ? value : display

  return (
    <span style={{ fontVariantNumeric: 'tabular-nums' }}>
      {shown.toLocaleString()}
    </span>
  )
}

function ProgressDots({ current, total }: { current: number; total: number }) {
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      {Array.from({ length: total }, (_, i) => (
        <motion.span
          key={i}
          animate={{
            width: i + 1 === current ? 18 : 6,
            opacity: i + 1 <= current ? 1 : 0.28,
          }}
          transition={{ type: 'spring', stiffness: 380, damping: 28 }}
          style={{
            display: 'block',
            height: 6,
            borderRadius: 999,
            background:
              i + 1 === current ? colors.accentLight : 'rgba(167, 139, 250, 0.35)',
          }}
        />
      ))}
    </div>
  )
}

function TooltipCaret({
  placement,
  offsetLeft,
}: {
  placement: TooltipPlacement
  offsetLeft: number | '50%'
}) {
  const shared: CSSProperties = {
    position: 'absolute',
    width: 12,
    height: 12,
    background: 'rgba(22, 20, 34, 0.98)',
    border: `1px solid ${accentAlpha(0.22)}`,
    transform: 'rotate(45deg)',
  }

  if (placement === 'bottom') {
    return (
      <span
        aria-hidden
        style={{
          ...shared,
          top: -7,
          left: offsetLeft,
          marginLeft: offsetLeft === '50%' ? -6 : -6,
          borderRight: 'none',
          borderBottom: 'none',
        }}
      />
    )
  }

  if (placement === 'top') {
    return (
      <span
        aria-hidden
        style={{
          ...shared,
          bottom: -7,
          left: offsetLeft,
          marginLeft: offsetLeft === '50%' ? -6 : -6,
          borderLeft: 'none',
          borderTop: 'none',
        }}
      />
    )
  }

  return (
    <span
      aria-hidden
      style={{
        ...shared,
        left: -7,
        top: typeof offsetLeft === 'number' ? offsetLeft : '50%',
        marginTop: -6,
        borderLeft: 'none',
        borderBottom: 'none',
      }}
    />
  )
}

function computeTooltipPosition(
  rect: Rect,
  placement: TooltipPlacement,
  tooltipHeight = 168
): { top: number; left: number; caretOffset: number | '50%' } {
  const margin = 16
  const width = Math.min(TOOLTIP_WIDTH, window.innerWidth - margin * 2)

  if (placement === 'right') {
    const left = Math.min(
      rect.right + margin,
      window.innerWidth - width - margin
    )
    const top = Math.min(
      Math.max(margin, rect.top + rect.height / 2 - tooltipHeight / 2),
      window.innerHeight - tooltipHeight - margin
    )
    const caretOffset = Math.min(
      tooltipHeight - 20,
      Math.max(20, rect.top + rect.height / 2 - top)
    )
    return { top, left, caretOffset }
  }

  const centerX = rect.left + rect.width / 2
  let left = centerX - width / 2
  left = Math.max(margin, Math.min(left, window.innerWidth - width - margin))
  const caretOffset = Math.max(24, Math.min(width - 24, centerX - left))

  if (placement === 'bottom') {
    const top = Math.min(
      rect.bottom + margin,
      window.innerHeight - tooltipHeight - margin
    )
    return { top, left, caretOffset }
  }

  const top = Math.max(margin, rect.top - tooltipHeight - margin)
  return { top, left, caretOffset }
}

function LiveStateOverlay({
  thoughtsConnected,
  connectionsFound,
  ideasDeveloped,
  onShow,
  onSkip,
}: {
  thoughtsConnected: number
  connectionsFound: number
  ideasDeveloped: number
  onShow: () => void
  onSkip: () => void
}) {
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    const timeout = window.setTimeout(onShow, AUTO_DISMISS_MS)
    return () => window.clearTimeout(timeout)
  }, [onShow])

  const stats = [
    { value: thoughtsConnected, label: 'thoughts connected', delay: 400 },
    { value: connectionsFound, label: 'links on the map', delay: 700 },
    { value: ideasDeveloped, label: 'ideas developed', delay: 1000 },
  ]

  return (
    <motion.div
      role="dialog"
      aria-label="Your Aevron activity"
      initial={reduceMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.35 }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 85,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        padding: `${TOP_BAR_HEIGHT + 28}px 24px 24px`,
        background: 'rgba(4, 3, 10, 0.64)',
        backdropFilter: 'blur(10px)',
      }}
    >
      <motion.div
        initial={reduceMotion ? false : { opacity: 0, y: 24, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.98 }}
        transition={{ type: 'spring', stiffness: 320, damping: 30 }}
        style={{
          position: 'relative',
          width: 'min(640px, 100%)',
          padding: '28px 28px 24px',
          borderRadius: radii.sheet,
          border: `1px solid ${accentAlpha(0.22)}`,
          background:
            'linear-gradient(165deg, rgba(30, 26, 48, 0.55) 0%, rgba(16, 14, 26, 0.55) 100%)',
          backdropFilter: 'blur(32px) saturate(160%)',
          WebkitBackdropFilter: 'blur(32px) saturate(160%)',
          boxShadow: `0 32px 80px rgba(0, 0, 0, 0.5),
            inset 0 1px 0 rgba(255, 255, 255, 0.1),
            inset 0 0 0 1px rgba(255, 255, 255, 0.03),
            0 0 60px ${accentAlpha(0.1)}`,
          overflow: 'hidden',
        }}
      >
        <div
          aria-hidden
          style={{
            position: 'absolute',
            top: -80,
            right: -40,
            width: 220,
            height: 220,
            borderRadius: '50%',
            background: `radial-gradient(circle, ${accentAlpha(0.18)} 0%, transparent 70%)`,
            pointerEvents: 'none',
          }}
        />

        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 16,
            marginBottom: 20,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <motion.span
              animate={
                reduceMotion
                  ? { opacity: 0.9 }
                  : { opacity: [0.4, 1, 0.4], scale: [0.9, 1.15, 0.9] }
              }
              transition={{ duration: 2, repeat: Infinity }}
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: colors.accentLight,
                boxShadow: `0 0 12px ${accentAlpha(0.7)}`,
              }}
            />
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.12em',
                textTransform: 'uppercase',
                color: accentAlpha(0.85),
              }}
            >
              Since you signed up
            </span>
          </div>
          <button type="button" onClick={onSkip} style={ghostButtonStyle}>
            Skip
          </button>
        </div>

        <h2
          style={{
            margin: '0 0 28px',
            color: colors.hero,
            fontSize: 'clamp(22px, 3vw, 28px)',
            fontWeight: 560,
            letterSpacing: '-0.025em',
            lineHeight: 1.25,
          }}
        >
          Aevron has been working
          <br />
          <span style={{ color: colors.accentMuted }}>since you signed up.</span>
        </h2>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 12,
            marginBottom: 28,
          }}
        >
          {stats.map((stat, index) => (
            <motion.div
              key={stat.label}
              initial={reduceMotion ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: reduceMotion ? 0 : 0.15 + index * 0.12 }}
              style={{
                padding: '16px 14px',
                borderRadius: radii.lg,
                background: 'rgba(255, 255, 255, 0.03)',
                border: `1px solid ${accentAlpha(0.12)}`,
              }}
            >
              <div
                style={{
                  fontFamily: 'JetBrains Mono, monospace',
                  fontSize: 'clamp(24px, 4vw, 32px)',
                  fontWeight: 600,
                  color: colors.hero,
                  letterSpacing: '-0.03em',
                  marginBottom: 6,
                }}
              >
                <CountUp value={stat.value} delayMs={stat.delay} />
              </div>
              <div
                style={{
                  fontSize: 12,
                  color: colors.foregroundMuted,
                  lineHeight: 1.4,
                }}
              >
                {stat.label}
              </div>
            </motion.div>
          ))}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
          }}
        >
          <button type="button" onClick={onShow} style={primaryButtonStyle}>
            Show me what you found
          </button>
          <span style={{ fontSize: 11, color: colors.foregroundSubtle }}>
            Auto-continues in a few seconds
          </span>
        </div>

        {!reduceMotion ? (
          <motion.div
            initial={{ scaleX: 0 }}
            animate={{ scaleX: 1 }}
            transition={{ duration: AUTO_DISMISS_MS / 1000, ease: 'linear' }}
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: 2,
              transformOrigin: 'left center',
              background: `linear-gradient(90deg, ${colors.accent}, ${colors.accentLight})`,
            }}
          />
        ) : null}
      </motion.div>
    </motion.div>
  )
}

const ghostButtonStyle: CSSProperties = {
  border: 0,
  padding: '6px 10px',
  borderRadius: 8,
  background: 'transparent',
  color: colors.foregroundSubtle,
  fontSize: 12,
  cursor: 'pointer',
}

const primaryButtonStyle: CSSProperties = {
  border: 0,
  padding: '11px 18px',
  borderRadius: 10,
  background: colors.accent,
  color: '#fff',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
  boxShadow: `0 8px 24px ${accentAlpha(0.35)}`,
}

function SpotlightRing({ rect }: { rect: Rect }) {
  return (
    <motion.div
      animate={{
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
        borderRadius: rect.borderRadius,
      }}
      transition={{
        top: { duration: 0.35, ease: 'easeOut' },
        left: { duration: 0.35, ease: 'easeOut' },
        width: { duration: 0.35, ease: 'easeOut' },
        height: { duration: 0.35, ease: 'easeOut' },
        borderRadius: { duration: 0.25, ease: 'easeOut' },
      }}
      style={{
        position: 'fixed',
        background: accentAlpha(0.025),
        boxShadow: `0 0 26px ${accentAlpha(0.16)}, inset 0 0 0 1px rgba(255, 255, 255, 0.08)`,
        pointerEvents: 'none',
        zIndex: 1,
      }}
    />
  )
}

function SpotlightBackdrop({ rect }: { rect: Rect }) {
  const blurPanel: CSSProperties = {
    position: 'fixed',
    background: 'rgba(4, 3, 10, 0.06)',
    backdropFilter: 'blur(3px)',
    WebkitBackdropFilter: 'blur(3px)',
    pointerEvents: 'none',
  }

  return (
    <>
      <motion.div
        animate={{
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
          borderRadius: rect.borderRadius,
        }}
        transition={{
          top: { duration: 0.35, ease: 'easeOut' },
          left: { duration: 0.35, ease: 'easeOut' },
          width: { duration: 0.35, ease: 'easeOut' },
          height: { duration: 0.35, ease: 'easeOut' },
          borderRadius: { duration: 0.25, ease: 'easeOut' },
        }}
        style={{
          position: 'fixed',
          boxShadow: '0 0 0 9999px rgba(4, 3, 10, 0.42)',
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          ...blurPanel,
          top: 0,
          right: 0,
          left: 0,
          height: rect.top,
        }}
      />
      <div
        style={{
          ...blurPanel,
          top: rect.top,
          left: 0,
          width: rect.left,
          height: rect.height,
        }}
      />
      <div
        style={{
          ...blurPanel,
          top: rect.top,
          left: rect.right,
          right: 0,
          height: rect.height,
        }}
      />
      <div
        style={{
          ...blurPanel,
          top: rect.bottom,
          right: 0,
          bottom: 0,
          left: 0,
        }}
      />
    </>
  )
}

function WalkthroughTooltip({
  stepIndex,
  stepCount,
  title,
  copy,
  placement,
  rect,
  onNext,
  onSkip,
}: {
  stepIndex: number
  stepCount: number
  title: string
  copy: string
  placement: TooltipPlacement
  rect: Rect
  onNext: () => void
  onSkip: () => void
}) {
  const reduceMotion = useReducedMotion()
  const { top, left, caretOffset } = computeTooltipPosition(rect, placement)
  const width = Math.min(TOOLTIP_WIDTH, window.innerWidth - 32)

  return (
    <motion.div
      role="dialog"
      aria-label={`Walkthrough step ${stepIndex} of ${stepCount}`}
      initial={reduceMotion ? false : { opacity: 0, y: placement === 'right' ? 0 : 8, x: placement === 'right' ? -8 : 0 }}
      animate={{ opacity: 1, y: 0, x: 0, top, left }}
      exit={{ opacity: 0, y: 6 }}
      transition={{
        opacity: { duration: 0.2 },
        x: { duration: 0.35, ease: 'easeOut' },
        y: { duration: 0.35, ease: 'easeOut' },
        top: { type: 'spring', stiffness: 260, damping: 30 },
        left: { type: 'spring', stiffness: 260, damping: 30 },
      }}
      style={{
        position: 'fixed',
        width,
        zIndex: 2,
        padding: '18px 18px 14px',
        borderRadius: radii.xl,
        ...glass.tooltip,
        border: `1px solid ${accentAlpha(0.28)}`,
        background: 'rgba(22, 20, 34, 0.94)',
        backdropFilter: 'blur(24px) saturate(150%)',
        WebkitBackdropFilter: 'blur(24px) saturate(150%)',
        boxShadow: `0 24px 64px rgba(0, 0, 0, 0.5), 0 0 32px ${accentAlpha(0.08)}`,
        pointerEvents: 'auto',
      }}
    >
      <TooltipCaret placement={placement} offsetLeft={caretOffset} />

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 10,
        }}
      >
        <motion.span
          key={`title-${stepIndex}`}
          initial={reduceMotion ? false : { opacity: 0, y: 3 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.08 }}
          style={{
            fontSize: 10,
            fontWeight: 700,
            letterSpacing: '0.1em',
            textTransform: 'uppercase',
            color: accentAlpha(0.8),
          }}
        >
          {title}
        </motion.span>
        <ProgressDots current={stepIndex} total={stepCount} />
      </div>

      <motion.p
        key={`copy-${stepIndex}`}
        initial={reduceMotion ? false : { opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, delay: 0.1 }}
        style={{
          margin: '0 0 16px',
          color: 'rgba(245, 243, 255, 0.92)',
          fontSize: 14,
          lineHeight: 1.65,
        }}
      >
        {copy}
      </motion.p>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <button type="button" onClick={onSkip} style={ghostButtonStyle}>
          Skip tour
        </button>
        <button type="button" onClick={onNext} style={compactPrimaryStyle}>
          Continue
        </button>
      </div>
    </motion.div>
  )
}

const compactPrimaryStyle: CSSProperties = {
  border: 0,
  padding: '8px 14px',
  borderRadius: 8,
  background: colors.accent,
  color: '#fff',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
}

function Spotlight({
  step,
  steps,
  onNext,
  onSkip,
}: {
  step: number
  steps: WalkthroughStep[]
  onNext: () => void
  onSkip: () => void
}) {
  const reduceMotion = useReducedMotion()
  const config = steps[step - 1]
  const [rect, setRect] = useState<Rect | null>(null)

  useEffect(() => {
    if (!config) return
    const element = document.querySelector(config.target)
    if (!element) {
      // Give async UI a moment to mount before skipping optional steps.
      const skip = window.setTimeout(() => onNext(), 700)
      return () => window.clearTimeout(skip)
    }

    const scrollBlock =
      config.placement === 'right' ? ('center' as const) : ('nearest' as const)
    element.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: scrollBlock,
      inline: 'nearest',
    })

    const update = () => setRect(viewportRect(element, config.placement === 'right' ? 4 : 8))
    // Measure on the next frame so the ring appears immediately, then again
    // after the smooth scroll settles. Never rely on a single delayed timer —
    // parent re-renders can tear the effect down before it fires.
    const raf = requestAnimationFrame(update)
    const settle = window.setTimeout(update, reduceMotion ? 0 : 500)
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(settle)
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [config, onNext, reduceMotion, step])

  if (!config || !rect) return null

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        pointerEvents: 'none',
        isolation: 'isolate',
      }}
    >
      <SpotlightBackdrop rect={rect} />
      <SpotlightRing rect={rect} />
      <WalkthroughTooltip
        stepIndex={step}
        stepCount={steps.length}
        title={config.title}
        copy={config.copy}
        placement={config.placement}
        rect={rect}
        onNext={onNext}
        onSkip={onSkip}
      />
    </div>
  )
}

function CaptureMoment({
  onComplete,
  onSkip,
}: {
  onComplete: () => void
  onSkip: () => void
}) {
  const reduceMotion = useReducedMotion()
  const [rect, setRect] = useState<Rect | null>(null)

  useEffect(() => {
    const element = document.querySelector('[data-walkthrough="capture-bar"]')
    if (!element) {
      onComplete()
      return
    }
    element.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'center',
    })
    const measure = () => setRect(viewportRect(element, 6))
    const raf = requestAnimationFrame(measure)
    const reveal = window.setTimeout(() => {
      measure()
      const input = element.querySelector('textarea')
      if (input instanceof HTMLTextAreaElement) input.focus({ preventScroll: true })
    }, reduceMotion ? 0 : 500)
    const finish = window.setTimeout(onComplete, 5000)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      cancelAnimationFrame(raf)
      window.clearTimeout(reveal)
      window.clearTimeout(finish)
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [onComplete, reduceMotion])

  if (!rect) return null

  const hintTop = Math.min(rect.bottom + 20, window.innerHeight - 80)
  const hintLeft = Math.max(SIDEBAR_WIDTH + 24, rect.left)

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        pointerEvents: 'none',
        isolation: 'isolate',
      }}
    >
      <SpotlightBackdrop rect={rect} />
      <motion.div
        animate={
          reduceMotion
            ? { opacity: 1 }
            : {
                boxShadow: [
                  `0 0 0 1px ${accentAlpha(0.4)}, 0 0 0 0 ${accentAlpha(0)}`,
                  `0 0 0 3px ${accentAlpha(0.12)}, 0 0 40px ${accentAlpha(0.35)}`,
                  `0 0 0 1px ${accentAlpha(0.4)}, 0 0 0 0 ${accentAlpha(0)}`,
                ],
              }
        }
        transition={{ duration: 2, repeat: Infinity, ease: 'easeInOut' }}
        style={{
          position: 'fixed',
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
          borderRadius: rect.borderRadius,
          border: `1px solid ${accentAlpha(0.5)}`,
          zIndex: 1,
          pointerEvents: 'none',
        }}
      />
      <motion.div
        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        style={{
          position: 'fixed',
          top: hintTop,
          left: hintLeft,
          zIndex: 2,
          maxWidth: 420,
          pointerEvents: 'auto',
        }}
      >
        <p
          style={{
            margin: '0 0 10px',
            fontSize: 15,
            fontWeight: 500,
            color: colors.hero,
            letterSpacing: '-0.01em',
          }}
        >
          Drop another thought.
        </p>
        <p style={{ margin: 0, fontSize: 13, color: colors.foregroundMuted }}>
          Aevron is already listening.
        </p>
        <button
          type="button"
          onClick={onSkip}
          style={{ ...ghostButtonStyle, marginTop: 12, pointerEvents: 'auto' }}
        >
          Finish tour
        </button>
      </motion.div>
    </div>
  )
}

function RouteWalkthrough({
  profileRowId,
  enabled,
  isReplay,
  route,
  children,
}: Props) {
  const router = useRouter()
  const pathname = usePathname()
  const supabase = useMemo(() => createClient(), [])
  const [steps, setSteps] = useState(route.steps)
  const captureStep = route.showCaptureStep ? steps.length + 1 : null
  const [step, setStep] = useState<number | null>(null)
  const [finished, setFinished] = useState(false)

  const { activeIdeas, edges, developments, latestProgressions, loadState, syntheses } =
    useAppStore(
      useShallow(state => ({
        activeIdeas: state.activeIdeas,
        edges: state.edges,
        developments: state.developments,
        latestProgressions: state.latestProgressions,
        loadState: state.loadState,
        syntheses: state.syntheses,
      }))
    )

  const developedIdeaCount = useMemo(() => {
    const ids = new Set(developments.map(development => development.idea_id))
    Object.keys(latestProgressions ?? {}).forEach(id => ids.add(id))
    return ids.size
  }, [developments, latestProgressions])

  const connectedThoughtCount = useMemo(() => {
    const connected = new Set<string>()
    for (const edge of edges) {
      const source = edge.source_idea_id
      const target = edge.target_idea_id
      if (source) connected.add(String(source))
      if (target) connected.add(String(target))
    }
    return connected.size
  }, [edges])

  const finish = useCallback(async () => {
    if (finished) return
    setFinished(true)
    setStep(null)
    markWalkthroughCompleted(route.id)
    // Always persist — Settings replay clears flags first, then this run marks them seen.
    if (profileRowId) {
      const { error } = await supabase
        .from('user_profiles')
        .update({ [route.persistField]: true })
        .eq('id', profileRowId)
      if (error) {
        console.error('[walkthrough] failed to persist seen flag', error)
      }
    }
    // Refresh RSC props so root/route flags stop re-enabling the tour.
    router.refresh()
    if (isReplay) router.replace(pathname)
  }, [
    finished,
    isReplay,
    pathname,
    profileRowId,
    route.id,
    route.persistField,
    router,
    supabase,
  ])

  const advance = useCallback(() => {
    setStep(current => {
      if (current === null) return null
      if (current === 0) return 1
      if (current < steps.length) return current + 1
      if (current === steps.length && captureStep !== null) return captureStep
      void finish()
      return null
    })
  }, [captureStep, finish, steps.length])

  useLayoutEffect(() => {
    if (!enabled || finished || step !== null) return

    if (route.requiresSyntheses && syntheses.length === 0) {
      void useAppStore.getState().ensureSlice('synthesis')
      return
    }

    if (loadState !== 'ready' && (route.showLiveOverlay || route.requiresStoreReady)) {
      return
    }

    if (route.showLiveOverlay && activeIdeas.length === 0) return
    if (route.requiresIdeas && activeIdeas.length === 0) return
    if (route.requiresSyntheses && syntheses.length === 0) return

    const startWhenReady = () => {
      const allFound = route.requiredTargets.every(selector =>
        document.querySelector(selector)
      )
      if (!allFound) return false

      // Only guide through targets that actually exist (empty synthesis/explorer
      // sections, missing developed cards, etc.).
      const availableSteps = route.steps.filter(item =>
        document.querySelector(item.target)
      )
      const nextSteps = availableSteps.length > 0 ? availableSteps : route.steps
      setSteps(nextSteps)

      const canShowLive =
        route.showLiveOverlay &&
        Boolean(document.querySelector('[data-walkthrough="developed-idea"]'))
      setStep(canShowLive ? 0 : 1)
      return true
    }

    // Child DOM is committed before a parent's layout effect. Start immediately
    // when possible; otherwise observe async route content (Sigma/store hydration).
    if (startWhenReady()) return

    const observer = new MutationObserver(() => {
      if (startWhenReady()) observer.disconnect()
    })
    observer.observe(document.body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [
    activeIdeas.length,
    developedIdeaCount,
    enabled,
    finished,
    loadState,
    route.requiredTargets,
    route.requiresIdeas,
    route.requiresStoreReady,
    route.requiresSyntheses,
    route.showLiveOverlay,
    route.steps,
    step,
    syntheses.length,
  ])

  if (!enabled || finished) {
    return <>{children}</>
  }

  return (
    <>
      {children}
      {typeof document !== 'undefined'
        ? createPortal(
            <AnimatePresence>
              {step === 0 && route.showLiveOverlay ? (
                <LiveStateOverlay
                  key="live-state"
                  thoughtsConnected={connectedThoughtCount}
                  connectionsFound={edges.length}
                  ideasDeveloped={developedIdeaCount}
                  onShow={advance}
                  onSkip={finish}
                />
              ) : null}
              {step !== null && step >= 1 && step <= steps.length ? (
                <Spotlight
                  key={`spotlight-${step}`}
                  step={step}
                  steps={steps}
                  onNext={advance}
                  onSkip={finish}
                />
              ) : null}
              {step === captureStep ? (
                <CaptureMoment
                  key="capture"
                  onComplete={finish}
                  onSkip={finish}
                />
              ) : null}
            </AnimatePresence>,
            document.body
          )
        : null}
    </>
  )
}

export default RouteWalkthrough
export { RouteWalkthrough as DashboardWalkthrough }
