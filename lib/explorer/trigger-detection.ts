import type { SupabaseClient } from '@supabase/supabase-js'
import { getResend } from '@/lib/resend/client'
const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.aevron.co'
const FROM_EMAIL = 'explorer@aevron.co'

type TriggerType =
  | 'unresolved_contradiction'
  | 'dense_cluster_no_synthesis'
  | 'returning_idea'
  | 'dormant_thinker'
  | 'new_connection_post_session'

type Trigger = {
  type: TriggerType
  context: Record<string, unknown>
  message: string
  emailSubject: string
  emailBody: string
}

export async function runExplorerTriggerDetection(
  userId: string,
  supabase: SupabaseClient
): Promise<void> {
  try {
    // Get user email
    const { data: userData } = await supabase.auth.admin.getUserById(userId)
    const userEmail = userData?.user?.email
    if (!userEmail) return

    // Check if user already has a pending notification from last 3 days
    const { data: recentNotifs } = await supabase
      .from('explorer_notifications')
      .select('id')
      .eq('user_id', userId)
      .eq('dismissed', false)
      .gt('created_at', new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString())
      .limit(1)

    if (recentNotifs && recentNotifs.length > 0) return

    const triggers: Trigger[] = []

    // Trigger 1 — Unresolved contradiction
    const { data: contradictions } = await supabase
      .from('knowledge_graph_edges')
      .select('source_idea_id, target_idea_id, insight, contradiction_reason')
      .eq('user_id', userId)
      .eq('contradiction', true)
      .is('archived_at', null)
      .limit(1)

    if (contradictions && contradictions.length > 0) {
      const { data: sessionForContradiction } = await supabase
        .from('exploration_sessions')
        .select('id')
        .eq('user_id', userId)
        .or(`idea_id.eq.${contradictions[0].source_idea_id},idea_id.eq.${contradictions[0].target_idea_id}`)
        .limit(1)

      if (!sessionForContradiction || sessionForContradiction.length === 0) {
        const { data: ideaA } = await supabase
          .from('ideas')
          .select('raw_content')
          .eq('id', contradictions[0].source_idea_id)
          .single()

        const { data: ideaB } = await supabase
          .from('ideas')
          .select('raw_content')
          .eq('id', contradictions[0].target_idea_id)
          .single()

        if (ideaA && ideaB) {
          const reason =
            (contradictions[0] as { contradiction_reason?: string | null }).contradiction_reason?.trim() ||
            null
          triggers.push({
            type: 'unresolved_contradiction',
            context: {
              idea_a_id: contradictions[0].source_idea_id,
              idea_b_id: contradictions[0].target_idea_id,
              idea_a: ideaA.raw_content,
              idea_b: ideaB.raw_content,
              contradiction_reason: reason,
            },
            message:
              reason ??
              `Two of your captures contradict each other — a tension to resolve or keep.`,
            emailSubject: `A tension in your thinking`,
            emailBody: reason
              ? `${reason}\n\n"${ideaA.raw_content.slice(0, 120)}"\n\nvs.\n\n"${ideaB.raw_content.slice(0, 120)}"\n\nThis tension might be more generative than it looks.`
              : `Two of your captures contradict each other:\n\n"${ideaA.raw_content.slice(0, 120)}"\n\nvs.\n\n"${ideaB.raw_content.slice(0, 120)}"\n\nThis tension might be more generative than it looks.`,
          })
        }
      }
    }

    // Trigger 2 — Returning idea (developed 3+ versions)
    if (triggers.length === 0) {
      const { data: multiVersionIdeas } = await supabase
        .from('developments')
        .select('idea_id, version_number')
        .eq('user_id', userId)
        .gte('version_number', 3)
        .eq('is_latest', true)
        .limit(1)

      if (multiVersionIdeas && multiVersionIdeas.length > 0) {
        const { data: idea } = await supabase
          .from('ideas')
          .select('raw_content')
          .eq('id', multiVersionIdeas[0].idea_id)
          .single()

        if (idea) {
          triggers.push({
            type: 'returning_idea',
            context: {
              idea_id: multiVersionIdeas[0].idea_id,
              version_count: multiVersionIdeas[0].version_number,
            },
            message: `Aevron has developed this idea ${multiVersionIdeas[0].version_number} times — it might be ready for deep exploration`,
            emailSubject: `One of your ideas keeps coming back`,
            emailBody: `Aevron has now developed "${idea.raw_content.slice(0, 100)}" ${multiVersionIdeas[0].version_number} times. An idea that keeps evolving is usually one worth exploring in depth. Aevron is ready when you are.`,
          })
        }
      }
    }

    // Trigger 3 — Dormant thinker (no capture in 3 days)
    if (triggers.length === 0) {
      const { data: recentIdeas } = await supabase
        .from('ideas')
        .select('id')
        .eq('user_id', userId)
        .gt('created_at', new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString())
        .limit(1)

      if (!recentIdeas || recentIdeas.length === 0) {
        const { data: unresolvedEdges } = await supabase
          .from('knowledge_graph_edges')
          .select('id')
          .eq('user_id', userId)
          .is('archived_at', null)
          .limit(1)

        if (unresolvedEdges && unresolvedEdges.length > 0) {
          triggers.push({
            type: 'dormant_thinker',
            context: {},
            message: `There's a thought that follows from your captures. Keep it or kill it.`,
            emailSubject: `A thought to keep or kill`,
            emailBody: `You haven't captured anything in a few days. Open Aevron — if something follows from what you already wrote, keep it or kill it.`,
          })
        }
      }
    }

    if (triggers.length === 0) return

    const trigger = triggers[0]

    // Write notification to DB
    const { data: notification } = await supabase
      .from('explorer_notifications')
      .insert({
        user_id: userId,
        trigger_type: trigger.type,
        trigger_context: trigger.context,
        dismissed: false,
        email_sent: false,
      })
      .select('id')
      .single()

    if (!notification) return

    // Send email via Resend
    const explorerUrl = `${APP_URL}/exploration`
    const { error: emailError } = await getResend().emails.send({
      from: FROM_EMAIL,
      to: userEmail,
      subject: trigger.emailSubject,
      html: `
        <div style="font-family: Inter, sans-serif; max-width: 560px; margin: 0 auto; padding: 40px 24px; background: #08080f; color: #e2e8f0;">
          <p style="font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: #8b5cf6; margin: 0 0 24px;">AEVRON</p>
          <h1 style="font-size: 24px; font-weight: 300; color: #f0f0f8; line-height: 1.35; margin: 0 0 20px; letter-spacing: -0.02em;">${trigger.emailSubject}</h1>
          <p style="font-size: 15px; color: #94a3b8; line-height: 1.7; margin: 0 0 32px; white-space: pre-line;">${trigger.emailBody}</p>
          <a href="${explorerUrl}" style="display: inline-block; padding: 12px 24px; background: rgba(139,92,246,0.15); border: 1px solid rgba(139,92,246,0.35); border-radius: 10px; color: #a78bfa; text-decoration: none; font-size: 14px; font-weight: 500;">
            Open Explorer →
          </a>
          <p style="font-size: 12px; color: #334155; margin: 32px 0 0; line-height: 1.6;">
            Aevron kept working while you were away.<br>
            <a href="${APP_URL}" style="color: #475569; text-decoration: none;">www.aevron.co</a>
          </p>
        </div>
      `,
    })

    if (emailError) {
      console.error('[trigger-detection] email send failed:', emailError)
      return
    }

    // Mark email as sent
    await supabase
      .from('explorer_notifications')
      .update({ email_sent: true, email_sent_at: new Date().toISOString() })
      .eq('id', notification.id)

    console.log(`[trigger-detection] fired ${trigger.type} for user ${userId}`)
  } catch (error) {
    console.error('[trigger-detection] failed for user:', userId, error)
  }
}
