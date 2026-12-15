import { forwardRef, type CSSProperties, type ReactNode } from 'react'

type Props = {
  children: ReactNode
  className?: string
  style?: CSSProperties
}

/**
 * Shared horizontal grid for all marketing sections. Every headline, eyebrow,
 * body block, and CTA shares this same left edge — the permanent layout rule.
 */
const SectionContainer = forwardRef<HTMLDivElement, Props>(function SectionContainer(
  { children, className = '', style },
  ref
) {
  return (
    <div ref={ref} className={`section-container ${className}`.trim()} style={style}>
      {children}
    </div>
  )
})

export default SectionContainer
