import { createClient } from '@/lib/supabase/server'
import { getUser } from '@/lib/auth/get-user'
import { fetchExplorationSessionPage } from '@/lib/data/fetch-exploration-session'
import { redirect } from 'next/navigation'
import ExplorationStageClient from './_components/ExplorationStageClient'

type ExplorationPageProps = {
  params: Promise<{ sessionId: string }>
  searchParams: Promise<{ start?: string }>
}

export default async function ExplorationSessionPage({
  params,
  searchParams,
}: ExplorationPageProps) {
  const { sessionId } = await params
  const query = await searchParams

  const user = await getUser()
  if (!user) redirect('/login')

  const supabase = await createClient()

  const pageData = await fetchExplorationSessionPage(supabase, sessionId, user.id)
  if (!pageData) redirect('/exploration')

  const { session, idea, messages } = pageData
  const autoStartCaptureEntry =
    (query.start === '1' || pageData.preparedCapture) &&
    messages.length === 0 &&
    (session.entry_type === 'angle' || session.entry_type === 'question')

  return (
    <ExplorationStageClient
      session={session}
      idea={idea}
      initialMessages={messages}
      olderCursor={pageData.olderCursor}
      autoStartCaptureEntry={autoStartCaptureEntry}
    />
  )
}
