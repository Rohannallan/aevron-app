'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import {
  dismissDisplayNameChip,
  saveDisplayNameFromChip,
} from '@/app/actions/profile'
import { colors, glass, radii } from '@/lib/design-tokens'

type Props = {
  show: boolean
}

export default function DisplayNameChip({ show }: Props) {
  const router = useRouter()
  const [hidden, setHidden] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filled, setFilled] = useState(false)
  const [isPending, startTransition] = useTransition()

  if (!show || hidden) return null

  return (
    <form
      data-name-chip
      onSubmit={event => {
        event.preventDefault()
        const formData = new FormData(event.currentTarget)
        startTransition(async () => {
          const result = await saveDisplayNameFromChip(formData)
          if ('error' in result) {
            setError(result.error)
            return
          }
          setHidden(true)
          router.refresh()
        })
      }}
      style={{
        ...glass.subtle,
        borderRadius: radii.lg,
        padding: '12px 14px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 10,
      }}
    >
      <label
        htmlFor="dashboard_display_name"
        style={{
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          fontWeight: 600,
          color: colors.foreground,
          margin: 0,
        }}
      >
        What should we call you?
      </label>
      <input
        id="dashboard_display_name"
        name="display_name"
        type="text"
        placeholder="First name or nickname"
        autoComplete="given-name"
        disabled={isPending}
        onChange={event => {
          setFilled(event.target.value.trim().length >= 2)
          if (error) setError(null)
        }}
        style={{
          flex: '1 1 160px',
          minWidth: 140,
          boxSizing: 'border-box',
          background: 'rgba(255,255,255,0.06)',
          border: `1px solid ${colors.borderStrong}`,
          borderRadius: radii.md,
          padding: '8px 12px',
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          color: colors.foreground,
          outline: 'none',
        }}
      />
      <button
        type="submit"
        disabled={isPending || !filled}
        style={{
          height: 34,
          padding: '0 14px',
          background: colors.accent,
          border: 'none',
          borderRadius: radii.md,
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          fontWeight: 600,
          color: '#ffffff',
          cursor: isPending || !filled ? 'not-allowed' : 'pointer',
          opacity: isPending || !filled ? 0.5 : 1,
        }}
      >
        {isPending ? 'Saving…' : 'Save'}
      </button>
      <button
        type="button"
        disabled={isPending}
        onClick={() => {
          startTransition(async () => {
            const result = await dismissDisplayNameChip()
            if (result.error) {
              setError(result.error)
              return
            }
            setHidden(true)
          })
        }}
        style={{
          height: 34,
          padding: '0 10px',
          background: 'none',
          border: 'none',
          fontFamily: 'Inter, sans-serif',
          fontSize: 13,
          color: colors.slateMuted,
          cursor: isPending ? 'not-allowed' : 'pointer',
        }}
      >
        Not now
      </button>
      {error ? (
        <p
          role="alert"
          style={{
            margin: 0,
            flexBasis: '100%',
            fontFamily: 'Inter, sans-serif',
            fontSize: 12,
            color: 'rgba(255,130,130,0.9)',
          }}
        >
          {error}
        </p>
      ) : null}
    </form>
  )
}
