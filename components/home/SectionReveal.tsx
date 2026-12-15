'use client'

import { type CSSProperties, type ReactNode } from 'react'
import { useReducedMotion } from './useReducedMotion'
import {
  useInView,
  revealStyle,
  SECTION_REVEAL_THRESHOLD,
  SECTION_REVEAL_ROOT_MARGIN,
} from './useInView'

type Props = {
  children: ReactNode
  delay?: number
  style?: CSSProperties
  className?: string
}

/** Fade-up entrance wrapper — one consistent reveal per section block. */
export default function SectionReveal({ children, delay = 0, style, className }: Props) {
  const reduced = useReducedMotion()
  const { ref, inView } = useInView<HTMLDivElement>({
    threshold: SECTION_REVEAL_THRESHOLD,
    rootMargin: SECTION_REVEAL_ROOT_MARGIN,
  })

  return (
    <div ref={ref} className={className} style={{ ...style, ...revealStyle(inView, reduced, delay) }}>
      {children}
    </div>
  )
}
