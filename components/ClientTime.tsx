'use client'

import { useEffect, useState, type ComponentProps } from 'react'
import { relativeTime } from '@/app/dashboard/_components/utils'

type RelativeTimeProps = ComponentProps<'span'> & {
  date: string
}

/** Renders relative time after mount so server and client HTML match. */
export function RelativeTime({ date, ...rest }: RelativeTimeProps) {
  const [text, setText] = useState('')

  useEffect(() => {
    const update = () => setText(relativeTime(date))
    update()
    const id = window.setInterval(update, 60_000)
    return () => window.clearInterval(id)
  }, [date])

  return (
    <span {...rest} suppressHydrationWarning>
      {text}
    </span>
  )
}

export type DateFormatPreset = 'short' | 'session' | 'purge'

function formatWithPreset(date: string, preset: DateFormatPreset): string {
  const d = new Date(date)
  switch (preset) {
    case 'session':
      return d.toLocaleDateString('en-US', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    case 'purge':
      return d.toLocaleString('en-US', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    case 'short':
    default:
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }
}

type FormattedDateProps = ComponentProps<'span'> & {
  date: string
  preset?: DateFormatPreset
}

/** Renders a formatted date after mount (fixed en-US) to avoid hydration drift. */
export function FormattedDate({ date, preset = 'short', ...rest }: FormattedDateProps) {
  const [text, setText] = useState('')

  useEffect(() => {
    setText(formatWithPreset(date, preset))
  }, [date, preset])

  return (
    <span {...rest} suppressHydrationWarning>
      {text}
    </span>
  )
}
