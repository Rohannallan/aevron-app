'use client'

import { useEffect } from 'react'

/**
 * Persist the browser IANA timezone so server-side WORLD CLOCK, deadlines,
 * and risk use the thinker's local calendar — not UTC.
 */
export default function WorldClockSync() {
  useEffect(() => {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
    if (!timezone) return
    try {
      if (window.localStorage.getItem('aevron_tz') === timezone) return
    } catch {
      // private mode — still POST
    }

    void fetch('/api/me/timezone', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timezone }),
    }).then((res) => {
      if (!res.ok) return
      try {
        window.localStorage.setItem('aevron_tz', timezone)
      } catch {
        // ignore
      }
    })
  }, [])

  return null
}
