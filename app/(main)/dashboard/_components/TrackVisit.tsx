'use client'

import { useEffect } from 'react'
import { trackVisit } from '@/app/actions/session'

export default function TrackVisit() {
  useEffect(() => {
    trackVisit()
  }, [])
  return null
}
