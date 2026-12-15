import type { SupabaseClient } from '@supabase/supabase-js'
import { looksLikeCopyableArtifact } from '@/lib/exploration/copy-artifact'
import { detectContentPlatform } from '@/lib/exploration/content-platforms'
import { insertExplorerArtifact } from '@/lib/exploration/universal-context/artifacts'

function extractTitle(content: string): string | null {
  const titleLine = content.match(/^title:\s*(.+)$/im)?.[1]
  if (titleLine) return titleLine.trim().slice(0, 120)
  const firstLine = content.split('\n').find((line) => line.trim().length > 8)
  return firstLine ? firstLine.trim().slice(0, 120) : null
}

/** Persist long-form deliverables as soon as the turn completes — not only on session end. */
export async function extractArtifactsFromDeliverable(
  supabase: SupabaseClient,
  sessionId: string,
  userId: string,
  ideaId: string | null,
  content: string,
  entryAngle: string
): Promise<void> {
  if (!looksLikeCopyableArtifact(content)) return

  const platform = detectContentPlatform(entryAngle) ?? detectContentPlatform(content)
  const title = extractTitle(content)

  await insertExplorerArtifact(supabase, {
    user_id: userId,
    session_id: sessionId,
    idea_id: ideaId,
    artifact_type: 'post',
    platform: platform && platform !== 'generic' ? platform : null,
    title,
    content,
    tags: platform ? [platform] : [],
  })
}
