'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

// Mobile users land on the graph occasionally via direct URLs / shared links;
// the graph isn't optimized for <768px so we bounce them back to /dashboard.
// Pure runtime check — does not affect SSR or desktop.
export default function MobileRedirect() {
  const router = useRouter()

  useEffect(() => {
    if (window.innerWidth < 768) {
      router.replace('/dashboard')
    }
  }, [router])

  return null
}
