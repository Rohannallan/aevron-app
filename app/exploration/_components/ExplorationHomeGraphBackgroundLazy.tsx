'use client'

import dynamic from 'next/dynamic'

const ExplorationHomeGraphBackground = dynamic(
  () => import('./ExplorationHomeGraphBackground'),
  { ssr: false, loading: () => null }
)

export default ExplorationHomeGraphBackground
