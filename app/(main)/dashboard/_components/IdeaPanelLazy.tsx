'use client'

import dynamic from 'next/dynamic'

const IdeaPanel = dynamic(() => import('./IdeaPanel'), {
  ssr: false,
  loading: () => null,
})

export default IdeaPanel
