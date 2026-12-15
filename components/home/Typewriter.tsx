'use client'

import { useEffect, useRef, useState } from 'react'

type Props = {
  text: string
  /** Milliseconds per character. */
  speed?: number
  /** Delay before typing starts, in ms. */
  startDelay?: number
  /** When false, typing is paused (used to chain sequences). */
  active?: boolean
  /** Skip animation entirely and show full text (reduced motion). */
  instant?: boolean
  onDone?: () => void
  showCaret?: boolean
  style?: React.CSSProperties
  className?: string
}

/** Types a string out one character at a time, then fires onDone. */
export default function Typewriter({
  text,
  speed = 26,
  startDelay = 0,
  active = true,
  instant = false,
  onDone,
  showCaret = false,
  style,
  className,
}: Props) {
  const [count, setCount] = useState(instant ? text.length : 0)
  const doneRef = useRef(false)

  useEffect(() => {
    if (instant) {
      // Defer to a frame so we never call setState synchronously in the effect.
      const id = requestAnimationFrame(() => {
        setCount(text.length)
        if (!doneRef.current) {
          doneRef.current = true
          onDone?.()
        }
      })
      return () => cancelAnimationFrame(id)
    }
    if (!active) return

    let raf = 0
    let started = false
    let i = 0
    const startAt = performance.now() + startDelay
    let lastTick = startAt

    const tick = (now: number) => {
      if (now < startAt) {
        raf = requestAnimationFrame(tick)
        return
      }
      if (!started) {
        started = true
        lastTick = now
      }
      if (now - lastTick >= speed) {
        const steps = Math.floor((now - lastTick) / speed)
        i = Math.min(text.length, i + steps)
        lastTick = now
        setCount(i)
      }
      if (i < text.length) {
        raf = requestAnimationFrame(tick)
      } else if (!doneRef.current) {
        doneRef.current = true
        onDone?.()
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, instant, text, speed, startDelay])

  const isTyping = count < text.length

  return (
    <span className={className} style={style}>
      {text.slice(0, count)}
      {showCaret && (isTyping || !instant) && (
        <span
          aria-hidden
          style={{
            display: 'inline-block',
            width: '0.5ch',
            marginLeft: 1,
            opacity: isTyping ? 1 : 0,
            borderRight: '2px solid currentColor',
            animation: isTyping ? 'none' : 'homeCaretBlink 1s step-end infinite',
          }}
        />
      )}
    </span>
  )
}
