import type { SupabaseClient } from '@supabase/supabase-js'
import { fileIdeasOnInquiry } from '@/lib/threads/file-on-inquiry'

export type EvidenceStatus = 'candidate' | 'in' | 'out'
export type QuestionStance = 'supports' | 'tests' | 'contradicts' | 'mentions'

const STANCES = new Set<QuestionStance>(['supports', 'tests', 'contradicts', 'mentions'])

function roleForStance(stance: QuestionStance): 'support' | 'test' | 'fragment' {
  if (stance === 'supports') return 'support'
  if (stance === 'tests' || stance === 'contradicts') return 'test'
  return 'fragment'
}

export async function setMembershipEvidence(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  ideaId: string
  status: EvidenceStatus
  reason?: string | null
}): Promise<{ ok: boolean; error?: string }> {
  const { error } = await args.supabase
    .from('thread_memberships')
    .update({
      evidence_status: args.status,
      evidence_reason: args.reason?.trim() || null,
    })
    .eq('thread_id', args.threadId)
    .eq('user_id', args.userId)
    .eq('idea_id', args.ideaId)
  if (error) return { ok: false, error: error.message }
  return { ok: true }
}

export async function setMembershipStance(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  ideaId: string
  stance: QuestionStance
}): Promise<{ ok: boolean; error?: string }> {
  if (!STANCES.has(args.stance)) return { ok: false, error: 'Unknown stance' }
  const { error } = await args.supabase
    .from('thread_memberships')
    .update({
      question_stance: args.stance,
      capture_role: roleForStance(args.stance),
    })
    .eq('thread_id', args.threadId)
    .eq('user_id', args.userId)
    .eq('idea_id', args.ideaId)
  if (error) return { ok: false, error: error.message }
  return { ok: true }
}

/** A highlighted passage becomes its own in-row, linked back to the source document. */
export async function clipPassageOnThread(args: {
  supabase: SupabaseClient
  userId: string
  threadId: string
  sourceIdeaId: string
  quote: string
  stance: QuestionStance
}): Promise<{ ok: boolean; ideaId?: string; error?: string }> {
  const quote = args.quote.trim()
  if (quote.length < 8) return { ok: false, error: 'Select a longer passage' }
  if (!STANCES.has(args.stance)) return { ok: false, error: 'Choose how this passage bears on the question' }

  const { data: source } = await args.supabase
    .from('thread_memberships')
    .select('idea_id, literature_source')
    .eq('thread_id', args.threadId)
    .eq('user_id', args.userId)
    .eq('idea_id', args.sourceIdeaId)
    .maybeSingle()
  if (!source) return { ok: false, error: 'Source is not on this thread' }

  const { data: idea, error: ideaError } = await args.supabase
    .from('ideas')
    .insert({
      user_id: args.userId,
      raw_content: quote,
      status: 'raw',
      persist_decision: 'mint',
      output_agent_gate: { status: 'SILENT' },
    })
    .select('id')
    .single()
  if (ideaError || !idea) return { ok: false, error: ideaError?.message ?? 'Could not save the passage' }

  const filed = await fileIdeasOnInquiry({
    supabase: args.supabase,
    userId: args.userId,
    ideaIds: [idea.id as string],
    threadId: args.threadId,
  })
  if (!filed.ok) return { ok: false, error: filed.error ?? 'Could not add the passage' }

  const { error } = await args.supabase
    .from('thread_memberships')
    .update({
      capture_role: roleForStance(args.stance),
      question_stance: args.stance,
      quote,
      source_idea_id: args.sourceIdeaId,
      evidence_status: 'in',
      literature_source: (source.literature_source as string | null) ?? null,
    })
    .eq('thread_id', args.threadId)
    .eq('user_id', args.userId)
    .eq('idea_id', idea.id)

  if (error) return { ok: false, error: error.message }
  return { ok: true, ideaId: idea.id as string }
}
