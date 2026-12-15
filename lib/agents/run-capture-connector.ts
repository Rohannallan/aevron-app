import { runConnector } from '@/app/agents/connector'

type SimilarTarget = { id: string }

/** Run Connector on each captured idea and on tagger-linked peers (fixes split captures). */
export async function runConnectorForCapturedIdeas(
  userId: string,
  ideaIds: string[],
  similarByIdeaId: Map<string, SimilarTarget[]>
): Promise<Map<string, Awaited<ReturnType<typeof runConnector>>>> {
  const results = new Map<string, Awaited<ReturnType<typeof runConnector>>>()
  const uniqueIds = [...new Set(ideaIds)]

  const resultPairs = await Promise.all(
    uniqueIds.map(async (id) => [id, await runConnector(userId, id)] as const)
  )
  for (const [id, result] of resultPairs) {
    results.set(id, result)
  }

  return results
}
