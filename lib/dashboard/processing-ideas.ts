/** In-flight capture/pipeline work shown in global chrome and the dashboard pulse. */
export type ProcessingIdea = {
  ideaId: string
  ideaContent: string | null
}

export function truncateProcessingContent(
  content: string | null,
  max = 60
): string {
  if (!content) return 'Untitled thought'
  if (content.length <= max) return content
  return `${content.slice(0, max)}...`
}

export function thinkingLabel(count: number): string {
  if (count === 1) return 'AEVRON is thinking on 1 idea'
  return `AEVRON is thinking on ${count} ideas`
}
