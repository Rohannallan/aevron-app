import { createClient } from '@/lib/supabase/server'
import { getUser } from '@/lib/auth/get-user'
import { fetchExplorationTranscriptPage } from '@/lib/data/fetch-exploration-session'
import { redirect } from 'next/navigation'
import TranscriptView from './_components/TranscriptView'

type TranscriptPageProps = {
  params: Promise<{ sessionId: string }>
}

export default async function ExplorationTranscriptPage({ params }: TranscriptPageProps) {
  const { sessionId } = await params

  const user = await getUser()
  if (!user) redirect('/login')

  const supabase = await createClient()
  const pageData = await fetchExplorationTranscriptPage(supabase, sessionId, user.id)
  if (!pageData) redirect('/dashboard')

  const { session, ideaContent, sessionThesis, messages } = pageData
  if (session.status !== 'completed') redirect(`/exploration/${sessionId}`)

  return (
    <div
      style={{
        padding: '48px clamp(20px, 4vw, 48px) 80px',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      <TranscriptView
        sessionId={sessionId}
        ideaId={session.idea_id}
        ideaContent={ideaContent}
        entryAngle={session.entry_angle}
        entryType={session.entry_type}
        turnCount={session.turn_count}
        startedAt={session.started_at}
        sessionThesis={sessionThesis}
        messages={messages.map((m) => ({
          role: m.role,
          content: m.content,
        }))}
      />
    </div>
  )
}
