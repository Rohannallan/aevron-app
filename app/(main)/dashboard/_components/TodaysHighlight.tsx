'use client'

import { dashboard } from '@/lib/design-tokens'
import DevelopedIdeaCard from './DevelopedIdeaCard'
import type { IdeaData } from './types'

type Props = {
  idea: IdeaData | null
  allIdeas: IdeaData[]
  feedbackActive: boolean
}

export default function TodaysHighlight({ idea, allIdeas, feedbackActive }: Props) {
  if (!idea) return null

  return (
    <section>
      <p
        style={{
          ...dashboard.momentumLabel,
          marginBottom: 14,
          color: 'rgba(139, 92, 246, 0.65)',
        }}
      >
        Today&apos;s recommendation
      </p>
      <div style={{ maxWidth: 420 }}>
        <DevelopedIdeaCard
          idea={idea}
          allIdeas={allIdeas}
          feedbackActive={feedbackActive}
          isConnectionsOpen={false}
          onToggleConnections={() => {}}
          onCloseConnections={() => {}}
        />
      </div>
    </section>
  )
}
