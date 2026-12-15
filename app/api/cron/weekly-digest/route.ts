import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { authorizeCronRequest } from '@/lib/agents/cron-auth'
import { extractFirstName } from '@/lib/utils/extract-name'
import { Resend } from 'resend'

export const maxDuration = 300

export async function POST(request: Request) {
  const denied = authorizeCronRequest(request)
  if (denied) return denied

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )

  const resend = new Resend(process.env.RESEND_API_KEY)

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()

  // Get all active users who have had activity in the last 7 days
  const { data: activeUsers } = await supabase
    .from('idea_progressions')
    .select('user_id')
    .gte('created_at', sevenDaysAgo)
    .order('user_id')

  if (!activeUsers?.length) {
    return NextResponse.json({ sent: 0 })
  }

  // Deduplicate user IDs
  const userIds = [...new Set(activeUsers.map(r => r.user_id))]

  let sent = 0

  for (const userId of userIds) {
    try {
      // Get user email
      const { data: userData } = await supabase.auth.admin.getUserById(userId)
      const email = userData?.user?.email
      if (!email) continue

      const firstName = extractFirstName(email)

      // Ideas captured this week
      const { count: ideasCaptured } = await supabase
        .from('ideas')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .gte('created_at', sevenDaysAgo)

      // Agent outputs this week
      const { data: progressions } = await supabase
        .from('idea_progressions')
        .select('agent_type, output, idea_id, created_at')
        .eq('user_id', userId)
        .gte('created_at', sevenDaysAgo)
        .order('created_at', { ascending: false })

      if (!progressions?.length && !ideasCaptured) continue

      const agentOutputCount = progressions?.length ?? 0

      // Most interesting connection this week
      const { data: topEdge } = await supabase
        .from('knowledge_graph_edges')
        .select('insight, insight_score, source_idea_id, target_idea_id')
        .eq('user_id', userId)
        .gte('created_at', sevenDaysAgo)
        .is('archived_at', null)
        .not('insight', 'is', null)
        .order('insight_score', { ascending: false })
        .limit(1)
        .maybeSingle()

      // Best signal pattern this week
      const signalProgression = progressions?.find(p => p.agent_type === 'signal')
      const signalPattern = signalProgression
        ? (signalProgression.output as Record<string, unknown>)?.pattern as string ?? null
        : null

      // Best synthesis this week
      const { data: topSynthesis } = await supabase
        .from('syntheses')
        .select('title')
        .eq('user_id', userId)
        .gte('created_at', sevenDaysAgo)
        .order('confidence_score', { ascending: false })
        .limit(1)
        .maybeSingle()

      // Best development this week
      const developerProgression = progressions?.find(p => p.agent_type === 'developer')
      const { data: topDevelopment } = developerProgression
        ? await supabase
            .from('developments')
            .select('opening_paragraph, idea_id')
            .eq('idea_id', developerProgression.idea_id)
            .eq('is_latest', true)
            .maybeSingle()
        : { data: null }

      // One idea worth revisiting — most connected, not recently explored
      const { data: topIdea } = await supabase
        .from('ideas')
        .select('id, raw_content, connection_count')
        .eq('user_id', userId)
        .eq('status', 'connected')
        .eq('session_count', 0)
        .order('connection_count', { ascending: false })
        .limit(1)
        .maybeSingle()

      // Build email text
      const lines: string[] = []
      lines.push(`${firstName},`)
      lines.push('')
      lines.push(`While you were away this week, Aevron kept working.`)
      lines.push('')
      lines.push(`THIS WEEK`)
      if (ideasCaptured) lines.push(`— ${ideasCaptured} idea${ideasCaptured === 1 ? '' : 's'} captured`)
      if (agentOutputCount) lines.push(`— ${agentOutputCount} idea${agentOutputCount === 1 ? '' : 's'} developed`)

      if (topEdge?.insight) {
        lines.push('')
        lines.push(`MOST INTERESTING CONNECTION`)
        lines.push(topEdge.insight)
      }

      if (signalPattern) {
        lines.push('')
        lines.push(`PATTERN AEVRON FOUND`)
        lines.push(signalPattern)
      }

      if (topSynthesis?.title) {
        lines.push('')
        lines.push(`HIDDEN THESIS`)
        lines.push(topSynthesis.title)
      }

      if (topDevelopment?.opening_paragraph) {
        lines.push('')
        lines.push(`DEVELOPED THIS WEEK`)
        lines.push(topDevelopment.opening_paragraph.slice(0, 200) + '...')
      }

      if (topIdea?.raw_content) {
        lines.push('')
        lines.push(`ONE IDEA WORTH REVISITING`)
        lines.push(`"${topIdea.raw_content.slice(0, 100)}${topIdea.raw_content.length > 100 ? '...' : ''}"`)
        lines.push(``)
        lines.push(`Open it → https://www.aevron.co/dashboard`)
      }

      lines.push('')
      lines.push(`Aevron`)
      lines.push(`aevron.co`)

      const emailText = lines.join('\n')

      await resend.emails.send({
        from: 'Aevron <weekly@aevron.co>',
        to: email,
        subject: `${firstName}, here's what your graph found this week`,
        text: emailText,
      })

      sent++
      console.log(`[weekly-digest] sent to ${email}`)
    } catch (err) {
      console.error(`[weekly-digest] failed for user ${userId}:`, err)
    }
  }

  return NextResponse.json({ sent })
}
