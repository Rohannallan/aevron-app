'use client'

import { type CSSProperties, type MouseEvent, useState } from 'react'
import { useAuthStore } from '@/lib/stores/auth-store'

type SignOutButtonProps = {
  className?: string
  style?: CSSProperties
  onMouseEnter?: (e: MouseEvent<HTMLButtonElement>) => void
  onMouseLeave?: (e: MouseEvent<HTMLButtonElement>) => void
}

export default function SignOutButton({
  className,
  style,
  onMouseEnter,
  onMouseLeave,
}: SignOutButtonProps) {
  const [pending, setPending] = useState(false)

  const handleSignOut = () => {
    setPending(true)
    useAuthStore.getState().clearSession()
    window.location.assign('/auth/signout')
  }

  return (
    <button
      type="button"
      className={className}
      disabled={pending}
      onClick={handleSignOut}
      style={style}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      {pending ? 'Signing out…' : 'Sign out'}
    </button>
  )
}
