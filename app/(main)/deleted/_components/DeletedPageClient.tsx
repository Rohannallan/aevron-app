'use client'

import RecentlyDeletedSection from '@/app/dashboard/_components/RecentlyDeletedSection'
import type { PendingDeleteIdea } from '@/app/dashboard/_components/types'
import DeletedSessionsSection, {
  type DeletedExplorationSession,
} from './DeletedSessionsSection'

type TrashedIdea = {
  id: string
  raw_content: string
  deletion_scheduled_at: string
}

type Props = {
  ideas: TrashedIdea[]
  sessions: DeletedExplorationSession[]
}

export default function DeletedPageClient({ ideas, sessions }: Props) {
  const sectionIdeas = ideas.map(
    (idea) =>
      ({
        ...idea,
        created_at: '',
      }) satisfies PendingDeleteIdea
  )

  const empty = ideas.length === 0 && sessions.length === 0

  return (
    <main
      style={{
        minHeight: '100vh',
      }}
    >
      <div style={{ padding: '32px 40px' }}>
        <h1
          style={{
            fontFamily: 'Inter, sans-serif',
            fontSize: 20,
            fontWeight: 600,
            color: 'rgba(232,232,242,0.85)',
            marginBottom: 24,
            marginTop: 0,
          }}
        >
          Deleted
        </h1>

        {empty ? (
          <p
            style={{
              textAlign: 'center',
              fontFamily: 'Inter, sans-serif',
              fontSize: 13,
              color: 'rgba(232,232,242,0.35)',
              margin: 0,
            }}
          >
            Nothing in Deleted. Thoughts and Explorer sessions you remove will show up here.
          </p>
        ) : (
          <>
            {ideas.length > 0 && (
              <>
                <h2
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: 14,
                    fontWeight: 600,
                    color: 'rgba(232,232,242,0.7)',
                    margin: '0 0 12px',
                  }}
                >
                  Thoughts
                </h2>
                <RecentlyDeletedSection ideas={sectionIdeas} />
              </>
            )}
            <DeletedSessionsSection sessions={sessions} />
          </>
        )}
      </div>
    </main>
  )
}
