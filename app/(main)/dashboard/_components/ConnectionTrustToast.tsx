'use client'

import { useEffect, useState } from 'react'
import { colors } from '@/lib/design-tokens'
import {
  connectionTrustEventName,
  type ConnectionTrustKind,
} from '@/lib/connections/trust-note'

const SHOW_MS = 3200

/**
 * Non-blocking “Noted…” acknowledgment after dismiss / form / pin.
 * Mount once in the main app shell.
 */
export default function ConnectionTrustToast() {
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    let hideTimer: ReturnType<typeof setTimeout> | null = null

    function onTrust(e: Event) {
      const detail = (e as CustomEvent<{ kind: ConnectionTrustKind; message: string }>)
        .detail
      if (!detail?.message) return
      setMessage(detail.message)
      if (hideTimer) clearTimeout(hideTimer)
      hideTimer = setTimeout(() => setMessage(null), SHOW_MS)
    }

    window.addEventListener(connectionTrustEventName(), onTrust)
    return () => {
      window.removeEventListener(connectionTrustEventName(), onTrust)
      if (hideTimer) clearTimeout(hideTimer)
    }
  }, [])

  if (!message) return null

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        bottom: 28,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 90,
        padding: '10px 16px',
        borderRadius: 10,
        background: 'rgba(18, 18, 28, 0.94)',
        border: `1px solid rgba(${colors.accentRgb}, 0.35)`,
        color: 'rgba(232,232,242,0.92)',
        fontFamily: 'Inter, sans-serif',
        fontSize: 13,
        pointerEvents: 'none',
        boxShadow: '0 8px 28px rgba(0,0,0,0.35)',
        maxWidth: 'min(420px, 92vw)',
        textAlign: 'center',
      }}
    >
      {message}
    </div>
  )
}
