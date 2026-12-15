import { redirect } from 'next/navigation'

type SummaryPageProps = {
  params: Promise<{ sessionId: string }>
}

/** Deprecated: extraction review now lives on the session via SessionHeader's panel. */
export default async function ExplorationSummaryPage({ params }: SummaryPageProps) {
  const { sessionId } = await params
  redirect(`/exploration/${sessionId}`)
}
