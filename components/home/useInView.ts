'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'

type Options = {
  /** Viewport intersection ratio that triggers the reveal. */
  threshold?: number
  rootMargin?: string
}

/** Shared entrance trigger for every marketing section. */
export const SECTION_REVEAL_THRESHOLD = 0.22
export const SECTION_REVEAL_ROOT_MARGIN = '0px 0px -6% 0px'

/**
 * Fires once when an element first scrolls into view. Used to drive the
 * scroll-reveal fade/rise on the marketing sections. Never re-triggers on
 * scroll-back.
 */
export function useInView<T extends HTMLElement>(opts: Options = {}) {
  const ref = useRef<T>(null)
  const [inView, setInView] = useState(false)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const obs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setInView(true)
            obs.disconnect()
          }
        }
      },
      { threshold: opts.threshold ?? SECTION_REVEAL_THRESHOLD, rootMargin: opts.rootMargin ?? SECTION_REVEAL_ROOT_MARGIN }
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [opts.threshold, opts.rootMargin])

  return { ref, inView }
}

/**
 * Shared fade-up reveal. Under reduced motion the element is shown in its
 * final state with no transition.
 */
export function revealStyle(inView: boolean, reduced: boolean, delay = 0): CSSProperties {
  if (reduced) {
    return { opacity: 1, transform: 'none' }
  }
  return {
    opacity: inView ? 1 : 0,
    transform: inView ? 'translateY(0) scale(1)' : 'translateY(22px) scale(0.985)',
    transition: `opacity 880ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms, transform 880ms cubic-bezier(0.22, 1, 0.36, 1) ${delay}ms`,
    willChange: 'opacity, transform',
  }
}
