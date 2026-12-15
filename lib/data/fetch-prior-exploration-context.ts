import type { SupabaseClient } from '@supabase/supabase-js'
import type { ExtractionOutput } from '@/app/agents/explorer-types'

/** Build cross-session context when continuing a prior exploration. */
export async function buildPriorExplorationContext(
  supabase: SupabaseClient,
  previousSessionId: string,
  userId: string
): Promise<string | null> {
  const { data: prevSession } = await supabase
    .from('exploration_sessions')
    .select('session_summary, entry_angle, extraction_output, turn_count, status')
    .eq('id', previousSessionId)
    .eq('user_id', userId)
    .single()

  if (!prevSession) return null

  const summary = (prevSession.session_summary as string | null)?.trim() ?? null
  const entryAngle = (prevSession.entry_angle as string)?.trim() ?? 'Exploration'
  const extraction = (prevSession.extraction_output as ExtractionOutput | null) ?? null
  const thesis = extraction?.session_thesis?.trim() ?? null

  let transcriptBlock: string | null = summary

  if (!transcriptBlock && (prevSession.turn_count as number) > 0) {
    const { data: messages } = await supabase
      .from('session_messages')
      .select('role, content, turn_number')
      .eq('session_id', previousSessionId)
      .order('turn_number', { ascending: true })
      .order('created_at', { ascending: true })
      .limit(14)

    if (messages?.length) {
      transcriptBlock = messages
        .map((row) => {
          const label = row.role === 'user' ? 'Thinker' : 'AEVRON'
          return `[${label}]: ${(row.content as string).trim()}`
        })
        .join('\n\n')
    }
  }

  if (!transcriptBlock && !thesis) return null

  const parts = [
    'PRIOR EXPLORATION IN THIS THREAD (cross-session — you have this):',
    `Entry angle: "${entryAngle}"`,
  ]

  if (thesis) {
    parts.push(`Session thesis: ${thesis}`)
  }

  if (transcriptBlock) {
    parts.push('', transcriptBlock)
  }

  parts.push(
    '',
    'The thinker is continuing this thread. Use this history — never claim you have no memory across sessions or that each session starts clean. Acknowledge what was in progress and advance it.'
  )

  return parts.join('\n')
}
